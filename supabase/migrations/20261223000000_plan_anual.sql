-- Plan anual por conjunto. Nace apagado: mientras `cobro_plan_anual` sea false, el cobro por tokens sigue igual.
-- Repetible: se puede ejecutar más de una vez.
BEGIN;

-- 1. Interruptor y precio (se cambian en Super Admin > Ajustes)
ALTER TABLE public.configuracion_global ADD COLUMN IF NOT EXISTS cobro_plan_anual boolean NOT NULL DEFAULT false;
ALTER TABLE public.configuracion_global ADD COLUMN IF NOT EXISTS precio_plan_anual_cop bigint NOT NULL DEFAULT 600000;
ALTER TABLE public.configuracion_global DROP CONSTRAINT IF EXISTS configuracion_global_precio_plan_check;
ALTER TABLE public.configuracion_global ADD CONSTRAINT configuracion_global_precio_plan_check
  CHECK (precio_plan_anual_cop BETWEEN 1000 AND 20000000);

-- 2. Suscripciones: solo las escribe el servidor. No van en `organizations` porque el gestor puede editar esa tabla.
CREATE TABLE IF NOT EXISTS public.suscripciones (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  inicio timestamptz NOT NULL,
  vence timestamptz NOT NULL,
  origen text NOT NULL CHECK (origen IN ('wompi', 'cortesia')),
  wompi_transaction_id text UNIQUE,
  monto bigint NOT NULL DEFAULT 0,
  creado_por uuid,
  anulada_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (vence > inicio),
  CHECK (origen <> 'wompi' OR wompi_transaction_id IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS idx_suscripciones_org_vence ON public.suscripciones (organization_id, vence DESC);
ALTER TABLE public.suscripciones ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.suscripciones FROM anon, authenticated;
GRANT SELECT ON public.suscripciones TO authenticated;
GRANT ALL ON public.suscripciones TO service_role;
DROP POLICY IF EXISTS suscripciones_org ON public.suscripciones;
CREATE POLICY suscripciones_org ON public.suscripciones FOR SELECT TO authenticated
  USING (es_miembro_org(organization_id));

-- Cada enlace de pago recuerda qué se está comprando y para qué conjunto.
ALTER TABLE public.pagos_checkout_ref ADD COLUMN IF NOT EXISTS tipo text NOT NULL DEFAULT 'tokens';
ALTER TABLE public.pagos_checkout_ref ADD COLUMN IF NOT EXISTS organization_id uuid
  REFERENCES public.organizations(id) ON DELETE SET NULL;
ALTER TABLE public.pagos_checkout_ref DROP CONSTRAINT IF EXISTS pagos_checkout_ref_tipo_check;
ALTER TABLE public.pagos_checkout_ref ADD CONSTRAINT pagos_checkout_ref_tipo_check CHECK (tipo IN ('tokens', 'plan_anual'));
CREATE INDEX IF NOT EXISTS idx_pagos_checkout_ref_org ON public.pagos_checkout_ref (organization_id);

-- 3. Consultas
CREATE OR REPLACE FUNCTION public.cobro_plan_anual_activo()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$ SELECT COALESCE((SELECT cobro_plan_anual FROM configuracion_global WHERE key = 'landing'), false) $function$;

CREATE OR REPLACE FUNCTION public.plan_anual_vigente(p_organization_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT EXISTS (
    SELECT 1 FROM suscripciones s
    WHERE s.organization_id = p_organization_id AND s.anulada_at IS NULL AND now() >= s.inicio AND now() < s.vence
  )
$function$;

-- 4. Alta de un año. Si el plan sigue vigente, el año nuevo empieza cuando termina el actual.
CREATE OR REPLACE FUNCTION public.agregar_plan_anual(p_organization_id uuid, p_origen text, p_user_id uuid DEFAULT NULL, p_transaction_id text DEFAULT NULL, p_monto bigint DEFAULT 0)
 RETURNS timestamptz
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_inicio timestamptz;
  v_vence timestamptz;
BEGIN
  PERFORM 1 FROM organizations WHERE id = p_organization_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'El conjunto % no existe', p_organization_id;
  END IF;
  SELECT GREATEST(now(), COALESCE(MAX(vence), now())) INTO v_inicio
  FROM suscripciones WHERE organization_id = p_organization_id AND anulada_at IS NULL;
  INSERT INTO suscripciones (organization_id, inicio, vence, origen, wompi_transaction_id, monto, creado_por)
  VALUES (p_organization_id, v_inicio, v_inicio + interval '1 year', p_origen, p_transaction_id, p_monto, p_user_id)
  RETURNING vence INTO v_vence;
  RETURN v_vence;
END;
$function$;

-- Registra el pago y activa el año en una sola transacción. Repetir el mismo pago no suma otro año.
CREATE OR REPLACE FUNCTION public.acreditar_plan_anual(p_transaction_id text, p_user_id uuid, p_monto bigint, p_organization_id uuid)
 RETURNS TABLE(acreditado boolean, vence timestamptz)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_vence timestamptz;
BEGIN
  IF COALESCE(TRIM(p_transaction_id), '') = '' THEN
    RAISE EXCEPTION 'Datos de pago inválidos';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('wompi:' || p_transaction_id, 0));
  IF EXISTS (SELECT 1 FROM pagos_log l WHERE l.wompi_transaction_id = p_transaction_id AND l.estado = 'APPROVED') THEN
    RETURN QUERY SELECT false, (SELECT MAX(s.vence) FROM suscripciones s WHERE s.organization_id = p_organization_id AND s.anulada_at IS NULL);
    RETURN;
  END IF;
  v_vence := agregar_plan_anual(p_organization_id, 'wompi', p_user_id, p_transaction_id, p_monto);
  INSERT INTO pagos_log (organization_id, monto, wompi_transaction_id, estado, user_id)
  VALUES (p_organization_id, p_monto, p_transaction_id, 'APPROVED', p_user_id);
  RETURN QUERY SELECT true, v_vence;
END;
$function$;

-- 5. Con el plan anual encendido, activar una asamblea exige plan vigente. Las que ya estaban en curso terminan
--    normalmente y las de prueba son gratis. Va en la base porque el panel edita `asambleas` directamente.
CREATE OR REPLACE FUNCTION public.exigir_plan_anual()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_en_uso boolean := NEW.estado = 'activa' OR COALESCE(NEW.acceso_publico, false);
  v_ya_estaba boolean := false;
BEGIN
  IF NOT v_en_uso OR COALESCE(NEW.is_demo, false) OR NOT cobro_plan_anual_activo() THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE' THEN
    v_ya_estaba := NOT COALESCE(OLD.is_demo, false)
      AND NEW.organization_id IS NOT DISTINCT FROM OLD.organization_id
      AND (OLD.estado = 'activa' OR (NEW.estado <> 'activa' AND COALESCE(OLD.acceso_publico, false)));
  END IF;
  IF NOT v_ya_estaba AND NOT plan_anual_vigente(NEW.organization_id) THEN
    RAISE EXCEPTION 'Este conjunto no tiene un plan anual vigente. Actívalo en el panel principal para continuar.'
      USING ERRCODE = 'PT402';
  END IF;
  RETURN NEW;
END;
$function$;
DROP TRIGGER IF EXISTS trg_exigir_plan_anual ON public.asambleas;
CREATE TRIGGER trg_exigir_plan_anual
  BEFORE INSERT OR UPDATE OF estado, acceso_publico, is_demo, organization_id ON public.asambleas
  FOR EACH ROW EXECUTE FUNCTION public.exigir_plan_anual();

-- 6. Con el plan anual encendido, aceptar el tratamiento de datos no descuenta tokens.
--    Las dos funciones ya tienen una rama sin cobro (la de prueba): aquí solo se amplía su condición.
DO $$
DECLARE
  f text;
  v_def text;
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'public.registrar_consentimiento_y_consumo_sesion(text,text,text)',
    'public.registrar_consentimiento_registro_poderes(text,text,text,boolean)'
  ] LOOP
    v_def := pg_get_functiondef(f::regprocedure);
    CONTINUE WHEN position('cobro_plan_anual_activo()' IN v_def) > 0;
    IF position('v_demo := v_asamblea.is_demo;' IN v_def) = 0 THEN
      RAISE EXCEPTION 'No se encontró la línea esperada en %', f;
    END IF;
    EXECUTE replace(v_def, 'v_demo := v_asamblea.is_demo;',
      'v_demo := v_asamblea.is_demo OR public.cobro_plan_anual_activo(); -- sin cobro por unidad');
  END LOOP;
END $$;

REVOKE ALL ON FUNCTION public.cobro_plan_anual_activo(), public.plan_anual_vigente(uuid),
  public.agregar_plan_anual(uuid, text, uuid, text, bigint), public.acreditar_plan_anual(text, uuid, bigint, uuid),
  public.exigir_plan_anual() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.cobro_plan_anual_activo(), public.plan_anual_vigente(uuid),
  public.agregar_plan_anual(uuid, text, uuid, text, bigint), public.acreditar_plan_anual(text, uuid, bigint, uuid)
  TO service_role;

COMMIT;
