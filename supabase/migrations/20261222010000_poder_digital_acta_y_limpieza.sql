-- =============================================================================
-- Poder firmado en el celular, datos legales del acta, documentos privados y limpieza de reglas e índices.
-- Orden: ejecutar ANTES de publicar el código de la misma versión. Compatible con el código anterior, salvo
-- los enlaces a documentos de poderes, que dejan de abrirse sin sesión hasta publicar el código nuevo.
-- Transaccional y repetible.
-- =============================================================================

BEGIN;

-- 1. Poder firmado digitalmente ------------------------------------------------

ALTER TABLE public.poderes ADD COLUMN IF NOT EXISTS origen text NOT NULL DEFAULT 'documento';
ALTER TABLE public.poderes ADD COLUMN IF NOT EXISTS firma jsonb;
ALTER TABLE public.poderes DROP CONSTRAINT IF EXISTS poderes_origen_check;
ALTER TABLE public.poderes ADD CONSTRAINT poderes_origen_check
  CHECK (origen IN ('documento', 'firma_digital') AND (origen <> 'firma_digital' OR firma IS NOT NULL));
COMMENT ON COLUMN public.poderes.firma IS 'Evidencia de la firma: texto firmado, trazo, SHA-256, fecha, IP, navegador e identidad verificada.';

-- Quien administra el conjunto aprueba o revoca un poder firmado, pero no puede crearlo ni alterar lo firmado.
CREATE OR REPLACE FUNCTION public.proteger_poder_firmado()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  IF current_user NOT IN ('anon', 'authenticated') THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.origen = 'firma_digital' OR NEW.firma IS NOT NULL THEN
      RAISE EXCEPTION 'Un poder firmado solo lo crea quien lo otorga' USING ERRCODE = '42501';
    END IF;
  ELSIF NEW.origen IS DISTINCT FROM OLD.origen
     OR NEW.firma IS DISTINCT FROM OLD.firma
     OR (OLD.origen = 'firma_digital' AND (
       NEW.asamblea_id IS DISTINCT FROM OLD.asamblea_id
       OR NEW.unidad_otorgante_id IS DISTINCT FROM OLD.unidad_otorgante_id
       OR NEW.email_receptor IS DISTINCT FROM OLD.email_receptor
       OR NEW.nombre_receptor IS DISTINCT FROM OLD.nombre_receptor
       OR NEW.nombre_otorgante IS DISTINCT FROM OLD.nombre_otorgante
     )) THEN
    RAISE EXCEPTION 'No se puede cambiar un poder ya firmado; revócalo y pide uno nuevo' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$function$;
DROP TRIGGER IF EXISTS trg_proteger_poder_firmado ON public.poderes;
CREATE TRIGGER trg_proteger_poder_firmado BEFORE INSERT OR UPDATE ON public.poderes
  FOR EACH ROW EXECUTE FUNCTION public.proteger_poder_firmado();

CREATE OR REPLACE VIEW public.vista_poderes_completa WITH (security_invoker = true) AS
 SELECT p.id, p.asamblea_id, p.unidad_otorgante_id, p.unidad_receptor_id, p.email_otorgante, p.nombre_otorgante,
    p.email_receptor, p.nombre_receptor, p.estado, p.archivo_poder, p.observaciones, p.created_at, p.revocado_at,
    uo.numero AS unidad_otorgante_numero, uo.torre AS unidad_otorgante_torre, uo.coeficiente AS coeficiente_delegado,
    uo.tipo AS tipo_unidad_otorgante, ur.numero AS unidad_receptor_numero, ur.torre AS unidad_receptor_torre,
    ur.coeficiente AS coeficiente_receptor, a.nombre AS asamblea_nombre, a.fecha AS asamblea_fecha,
    a.estado AS asamblea_estado, p.origen, (p.firma ->> 'identidad_verificada')::boolean AS firma_verificada
   FROM poderes p
     JOIN unidades uo ON p.unidad_otorgante_id = uo.id
     LEFT JOIN unidades ur ON p.unidad_receptor_id = ur.id
     JOIN asambleas a ON p.asamblea_id = a.id;

-- Códigos de un solo uso enviados al correo registrado de la unidad. Solo los usa el servidor.
CREATE TABLE IF NOT EXISTS public.codigos_verificacion (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  asamblea_id uuid NOT NULL REFERENCES public.asambleas(id) ON DELETE CASCADE,
  identificador text NOT NULL,
  codigo_hash text NOT NULL,
  intentos integer NOT NULL DEFAULT 0,
  expira_at timestamptz NOT NULL DEFAULT now() + interval '10 minutes',
  usado_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_codigos_verificacion_asamblea ON public.codigos_verificacion (asamblea_id, identificador, created_at DESC);
ALTER TABLE public.codigos_verificacion ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.codigos_verificacion FROM anon, authenticated;

-- Máximo 5 intentos y un solo uso; cuenta el intento aunque falle.
CREATE OR REPLACE FUNCTION public.usar_codigo_verificacion(p_id uuid, p_asamblea_id uuid, p_identificador text, p_codigo_hash text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_ok boolean;
BEGIN
  UPDATE codigos_verificacion c
  SET intentos = c.intentos + 1,
      usado_at = CASE WHEN c.codigo_hash = p_codigo_hash THEN now() END
  WHERE c.id = p_id AND c.asamblea_id = p_asamblea_id AND c.identificador = p_identificador
    AND c.usado_at IS NULL AND c.expira_at > now() AND c.intentos < 5
  RETURNING c.usado_at IS NOT NULL INTO v_ok;
  RETURN COALESCE(v_ok, false);
END;
$function$;
REVOKE ALL ON FUNCTION public.usar_codigo_verificacion(uuid, uuid, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.proteger_poder_firmado() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.usar_codigo_verificacion(uuid, uuid, text, text) TO service_role;

-- 2. Datos que el acta debe indicar (Ley 675, art. 47) ---------------------------

ALTER TABLE public.asambleas ADD COLUMN IF NOT EXISTS acta_datos jsonb NOT NULL DEFAULT '{}'::jsonb;
COMMENT ON COLUMN public.asambleas.acta_datos IS 'Tipo de reunión, convocatoria, modalidad, lugar, horas, presidente, secretario y desarrollo.';

-- 3. Documentos de poderes: privados; la aplicación entrega enlaces temporales --------

DO $$
BEGIN
  IF to_regclass('storage.buckets') IS NOT NULL THEN
    UPDATE storage.buckets SET public = false WHERE id = 'poderes-docs';
  END IF;
END $$;

-- 4. Reglas por conjunto: una sola regla clara por tabla ------------------------------

DROP POLICY IF EXISTS asambleas_auth_select_org ON public.asambleas;
DROP POLICY IF EXISTS asambleas_auth_insert_org ON public.asambleas;
DROP POLICY IF EXISTS asambleas_auth_update_org ON public.asambleas;
DROP POLICY IF EXISTS asambleas_auth_delete_org ON public.asambleas;
DROP POLICY IF EXISTS asambleas_org ON public.asambleas;
CREATE POLICY asambleas_org ON public.asambleas FOR ALL TO authenticated
  USING (es_miembro_org(organization_id)) WITH CHECK (es_miembro_org(organization_id));

DROP POLICY IF EXISTS unidades_auth_all_org ON public.unidades;
DROP POLICY IF EXISTS unidades_org ON public.unidades;
CREATE POLICY unidades_org ON public.unidades FOR ALL TO authenticated
  USING (es_miembro_org(organization_id)) WITH CHECK (es_miembro_org(organization_id));

DROP POLICY IF EXISTS preguntas_auth_all_org ON public.preguntas;
DROP POLICY IF EXISTS preguntas_org ON public.preguntas;
CREATE POLICY preguntas_org ON public.preguntas FOR ALL TO authenticated
  USING (es_miembro_asamblea(asamblea_id)) WITH CHECK (es_miembro_asamblea(asamblea_id));

DROP POLICY IF EXISTS poderes_auth_all_org ON public.poderes;
DROP POLICY IF EXISTS poderes_org ON public.poderes;
CREATE POLICY poderes_org ON public.poderes FOR ALL TO authenticated
  USING (es_miembro_asamblea(asamblea_id)) WITH CHECK (es_miembro_asamblea(asamblea_id));

DROP POLICY IF EXISTS puntos_orden_dia_auth_all_org ON public.puntos_orden_dia;
DROP POLICY IF EXISTS puntos_orden_dia_org ON public.puntos_orden_dia;
CREATE POLICY puntos_orden_dia_org ON public.puntos_orden_dia FOR ALL TO authenticated
  USING (es_miembro_asamblea(asamblea_id)) WITH CHECK (es_miembro_asamblea(asamblea_id));

DROP POLICY IF EXISTS quorum_auth_all_org ON public.quorum_asamblea;
DROP POLICY IF EXISTS quorum_org ON public.quorum_asamblea;
CREATE POLICY quorum_org ON public.quorum_asamblea FOR ALL TO authenticated
  USING (es_miembro_asamblea(asamblea_id)) WITH CHECK (es_miembro_asamblea(asamblea_id));

DROP POLICY IF EXISTS opciones_auth_all_org ON public.opciones_pregunta;
DROP POLICY IF EXISTS opciones_org ON public.opciones_pregunta;
CREATE POLICY opciones_org ON public.opciones_pregunta FOR ALL TO authenticated
  USING (EXISTS (SELECT 1 FROM preguntas p WHERE p.id = opciones_pregunta.pregunta_id AND es_miembro_asamblea(p.asamblea_id)))
  WITH CHECK (EXISTS (SELECT 1 FROM preguntas p WHERE p.id = opciones_pregunta.pregunta_id AND es_miembro_asamblea(p.asamblea_id)));

DROP POLICY IF EXISTS super_admin_accounts_select_propia ON public.super_admin_accounts;
CREATE POLICY super_admin_accounts_select_propia ON public.super_admin_accounts FOR SELECT TO authenticated
  USING (LOWER(email) = (SELECT LOWER(auth.jwt() ->> 'email')));

-- 5. Funciones con ruta de búsqueda fija ----------------------------------------------

DO $$
DECLARE
  f RECORD;
BEGIN
  FOR f IN
    SELECT p.oid::regprocedure AS firma FROM pg_proc p
    WHERE p.pronamespace = 'public'::regnamespace AND p.prokind = 'f' AND p.proconfig IS NULL
      AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.objid = p.oid AND d.deptype = 'e')
  LOOP
    EXECUTE format('ALTER FUNCTION %s SET search_path TO ''public'', ''pg_temp''', f.firma);
  END LOOP;
END $$;

-- 6. Índices: faltantes en llaves foráneas y repetidos ---------------------------------

CREATE INDEX IF NOT EXISTS idx_asambleas_punto_actual ON public.asambleas (punto_orden_dia_actual_id);
CREATE INDEX IF NOT EXISTS idx_quorum_event_log_pregunta ON public.quorum_event_log (pregunta_id);
CREATE INDEX IF NOT EXISTS idx_quorum_event_log_presence ON public.quorum_event_log (presence_id);
CREATE INDEX IF NOT EXISTS idx_quorum_presence_units_poder ON public.quorum_presence_units (poder_id);
CREATE INDEX IF NOT EXISTS idx_quorum_snapshot_evento ON public.quorum_snapshot (generated_by_event_id);
CREATE INDEX IF NOT EXISTS idx_quorum_snapshot_pregunta ON public.quorum_snapshot (pregunta_id);

-- Cada uno está cubierto por otro índice o por una restricción única que empieza por las mismas columnas.
DROP INDEX IF EXISTS
  public.idx_configuracion_asamblea_user_org, public.idx_consentimiento_asamblea_identificador,
  public.idx_opciones_pregunta_pregunta_id, public.idx_organizations_slug, public.idx_planes_key,
  public.idx_poderes_asamblea, public.idx_poderes_asamblea_estado_unidad_otorgante, public.idx_poderes_estado,
  public.idx_preguntas_asamblea, public.idx_profiles_user_id, public.idx_quorum_asamblea_asamblea_id,
  public.idx_quorum_asamblea_asamblea_unidad, public.idx_quorum_presence_units_presence,
  public.idx_sesion_token_consumos_asamblea_seq, public.idx_super_admin_accounts_email,
  public.idx_unidades_organization_id, public.idx_verif_sesiones_asamblea, public.idx_verif_reg_quorum_pregunta,
  public.idx_verif_registro_asamblea_pregunta, public.idx_votos_email, public.idx_votos_pregunta,
  public.idx_votos_pregunta_unidad;

COMMIT;
