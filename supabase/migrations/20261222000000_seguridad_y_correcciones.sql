-- =============================================================================
-- Seguridad y correcciones de cálculo (revisión diciembre 2026)
--
-- ORDEN DE DESPLIEGUE: ejecutar este archivo ANTES de publicar el código de la misma
-- rama (el código nuevo usa resolver_votante, acreditar_pago_wompi y ajustar_tokens_gestor).
-- Entre un paso y otro la versión anterior de la app no puede votar: hacerlo sin asambleas en curso.
-- Es transaccional: si algo falla no queda nada a medias. Se puede volver a ejecutar.
-- Pruebas: supabase/tests/README.md
-- =============================================================================

BEGIN;

-- -----------------------------------------------------------------------------
-- 1. Identificación del votante: una sola regla para login, consentimiento, voto y asistencia
-- -----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.resolver_votante(p_asamblea_id uuid, p_identificador text)
 RETURNS TABLE(unidad_id uuid, es_poder boolean, poder_id uuid)
 LANGUAGE sql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
  WITH ctx AS (
    SELECT a.id, a.organization_id,
           COALESCE(a.is_demo, false) AND NOT COALESCE(a.sandbox_usar_unidades_reales, false) AS usa_demo,
           LOWER(TRIM(p_identificador)) AS ident,
           p_identificador LIKE '%@%' AS es_email,
           normalizar_telefono(p_identificador) AS tel,
           regexp_replace(LOWER(p_identificador), '[^a-z0-9]', '', 'g') AS doc
    FROM asambleas a
    WHERE a.id = p_asamblea_id AND TRIM(COALESCE(p_identificador, '')) <> ''
  ),
  propias AS (
    SELECT u.id
    FROM ctx JOIN unidades u ON u.organization_id = ctx.organization_id AND u.is_demo = ctx.usa_demo
    WHERE CASE WHEN ctx.es_email
      THEN unidad_email_coincide(COALESCE(NULLIF(TRIM(u.email), ''), u.email_propietario, ''), ctx.ident)
      ELSE LENGTH(ctx.tel) >= 7
        AND normalizar_telefono(COALESCE(NULLIF(TRIM(u.telefono), ''), u.telefono_propietario)) = ctx.tel
    END
  ),
  delegadas AS (
    SELECT DISTINCT ON (p.unidad_otorgante_id) p.unidad_otorgante_id AS id, p.id AS poder
    FROM ctx
    JOIN poderes p ON p.asamblea_id = ctx.id AND p.estado = 'activo'
    JOIN unidades u ON u.id = p.unidad_otorgante_id
      AND u.organization_id = ctx.organization_id AND u.is_demo = ctx.usa_demo
    WHERE LOWER(TRIM(p.email_receptor)) = ctx.ident
      OR (NOT ctx.es_email AND p.email_receptor NOT LIKE '%@%' AND (
        (LENGTH(ctx.tel) >= 7 AND normalizar_telefono(p.email_receptor) = ctx.tel)
        OR (LENGTH(ctx.doc) >= 4 AND regexp_replace(LOWER(p.email_receptor), '[^a-z0-9]', '', 'g') = ctx.doc)
      ))
    ORDER BY p.unidad_otorgante_id, p.created_at DESC
  )
  SELECT propias.id, false, NULL::uuid FROM propias
  UNION ALL
  SELECT d.id, true, d.poder FROM delegadas d WHERE d.id NOT IN (SELECT id FROM propias);
$function$
;

CREATE OR REPLACE FUNCTION public.validar_votante_asamblea(p_codigo_asamblea text, p_email_votante text)
 RETURNS TABLE(puede_votar boolean, unidades_propias uuid[], unidades_poderes uuid[], total_unidades integer, total_coeficiente numeric, mensaje text)
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_asamblea_id UUID;
  v_organization_id UUID;
  v_unidades_propias UUID[];
  v_unidades_poderes UUID[];
  v_total_coef NUMERIC;
BEGIN
  -- Validar código de asamblea
  SELECT asamblea_id, organization_id INTO v_asamblea_id, v_organization_id
  FROM validar_codigo_acceso(p_codigo_asamblea)
  WHERE acceso_valido = true;

  IF v_asamblea_id IS NULL THEN
    RETURN QUERY
    SELECT 
      false AS puede_votar,
      NULL::UUID[],
      NULL::UUID[],
      0 AS total_unidades,
      0::NUMERIC AS total_coeficiente,
      'Código de asamblea inválido' AS mensaje;
    RETURN;
  END IF;

  SELECT ARRAY_AGG(r.unidad_id) FILTER (WHERE NOT r.es_poder), ARRAY_AGG(r.unidad_id) FILTER (WHERE r.es_poder)
  INTO v_unidades_propias, v_unidades_poderes
  FROM resolver_votante(v_asamblea_id, p_email_votante) r;

  -- Si no tiene unidades propias ni poderes
  IF v_unidades_propias IS NULL AND v_unidades_poderes IS NULL THEN
    RETURN QUERY
    SELECT 
      false AS puede_votar,
      NULL::UUID[],
      NULL::UUID[],
      0 AS total_unidades,
      0::NUMERIC AS total_coeficiente,
      'Este email no tiene unidades ni poderes registrados en este conjunto' AS mensaje;
    RETURN;
  END IF;

  -- Calcular coeficiente total
  SELECT COALESCE(SUM(coeficiente), 0)
  INTO v_total_coef
  FROM unidades
  WHERE id = ANY(COALESCE(v_unidades_propias, ARRAY[]::UUID[]) || COALESCE(v_unidades_poderes, ARRAY[]::UUID[]));

  -- Todo OK
  RETURN QUERY
  SELECT 
    true AS puede_votar,
    COALESCE(v_unidades_propias, ARRAY[]::UUID[]) AS unidades_propias,
    COALESCE(v_unidades_poderes, ARRAY[]::UUID[]) AS unidades_poderes,
    COALESCE(array_length(v_unidades_propias, 1), 0) + COALESCE(array_length(v_unidades_poderes, 1), 0) AS total_unidades,
    v_total_coef AS total_coeficiente,
    'Votante válido' AS mensaje;
END;
$function$
;
CREATE OR REPLACE FUNCTION public.validar_votante_registro_poderes(p_codigo_asamblea text, p_email_votante text)
 RETURNS TABLE(puede_votar boolean, unidades_propias uuid[], unidades_poderes uuid[], total_unidades integer, total_coeficiente numeric, mensaje text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_asamblea_id UUID;
  v_organization_id UUID;
  v_is_demo BOOLEAN;
  v_sandbox_reales BOOLEAN;
  v_unidades_propias UUID[];
  v_unidades_poderes UUID[];
  v_total_coef NUMERIC;
  v_identificador TEXT := LOWER(TRIM(p_email_votante));
BEGIN
  SELECT a.id, a.organization_id
  INTO v_asamblea_id, v_organization_id
  FROM public.asambleas a
  WHERE a.codigo_acceso = UPPER(TRIM(p_codigo_asamblea));

  IF v_asamblea_id IS NULL THEN
    RETURN QUERY SELECT false, NULL::UUID[], NULL::UUID[], 0, 0::NUMERIC, 'Código de asamblea inválido'::TEXT;
    RETURN;
  END IF;

  SELECT COALESCE(a.is_demo, false), COALESCE(a.sandbox_usar_unidades_reales, false)
  INTO v_is_demo, v_sandbox_reales
  FROM public.asambleas a
  WHERE a.id = v_asamblea_id;

  IF v_is_demo AND NOT v_sandbox_reales AND v_identificador ~ '^test[0-9]+@asambleas\.online$'
     AND NOT EXISTS (SELECT 1 FROM public.resolver_votante(v_asamblea_id, p_email_votante)) THEN
    PERFORM public.asegurar_unidades_demo_organizacion(v_organization_id);
  END IF;

  SELECT ARRAY_AGG(r.unidad_id) FILTER (WHERE NOT r.es_poder), ARRAY_AGG(r.unidad_id) FILTER (WHERE r.es_poder)
  INTO v_unidades_propias, v_unidades_poderes
  FROM public.resolver_votante(v_asamblea_id, p_email_votante) r;

  IF v_unidades_propias IS NULL AND v_unidades_poderes IS NULL THEN
    RETURN QUERY SELECT
      false,
      NULL::UUID[],
      NULL::UUID[],
      0,
      0::NUMERIC,
      'No hay unidades ni poderes registrados con ese email o teléfono en este conjunto'::TEXT;
    RETURN;
  END IF;

  SELECT COALESCE(SUM(uni.coeficiente), 0) INTO v_total_coef
  FROM public.unidades uni
  WHERE uni.id = ANY(COALESCE(v_unidades_propias, ARRAY[]::UUID[]) || COALESCE(v_unidades_poderes, ARRAY[]::UUID[]));

  RETURN QUERY SELECT
    true,
    COALESCE(v_unidades_propias, ARRAY[]::UUID[]),
    COALESCE(v_unidades_poderes, ARRAY[]::UUID[]),
    COALESCE(array_length(v_unidades_propias, 1), 0) + COALESCE(array_length(v_unidades_poderes, 1), 0),
    v_total_coef,
    'Votante válido'::TEXT;
END;
$function$
;

CREATE OR REPLACE FUNCTION public.asegurar_quorum_para_identificador(p_asamblea_id uuid, p_email text)
 RETURNS void
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  INSERT INTO quorum_asamblea (asamblea_id, unidad_id, email_propietario, presente_virtual)
  SELECT p_asamblea_id, r.unidad_id, TRIM(p_email), true
  FROM resolver_votante(p_asamblea_id, p_email) r
  ON CONFLICT (asamblea_id, unidad_id) DO UPDATE SET presente_virtual = true;
$function$
;

CREATE OR REPLACE FUNCTION public.quorum_ids_para_verificar_asistencia(p_asamblea_id uuid, p_email text)
 RETURNS TABLE(quorum_id uuid)
 LANGUAGE sql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT qa.id
  FROM quorum_asamblea qa
  JOIN resolver_votante(p_asamblea_id, p_email) r ON r.unidad_id = qa.unidad_id
  WHERE qa.asamblea_id = p_asamblea_id;
$function$
;

CREATE OR REPLACE FUNCTION public.ya_verifico_asistencia(p_asamblea_id uuid, p_email text, p_pregunta_id uuid DEFAULT NULL::uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT EXISTS (
    SELECT 1
    FROM quorum_ids_para_verificar_asistencia(p_asamblea_id, p_email) q
    JOIN verificacion_asistencia_registro r ON r.quorum_asamblea_id = q.quorum_id
    WHERE r.pregunta_id IS NOT DISTINCT FROM p_pregunta_id
  );
$function$
;

-- -----------------------------------------------------------------------------
-- 2. Quórum, resultados y registro del voto
-- -----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.calcular_quorum_asamblea(p_asamblea_id uuid)
 RETURNS TABLE(total_unidades integer, unidades_votantes integer, unidades_pendientes integer, coeficiente_total numeric, coeficiente_votante numeric, coeficiente_pendiente numeric, porcentaje_participacion_nominal numeric, porcentaje_participacion_coeficiente numeric, quorum_alcanzado boolean)
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_organization_id UUID;
  v_is_demo BOOLEAN;
  v_sandbox_reales BOOLEAN;
  v_unidades_is_demo BOOLEAN;  -- qué unidades contar: true = demo, false = reales
BEGIN
  SELECT a.organization_id, COALESCE(a.is_demo, false), COALESCE(a.sandbox_usar_unidades_reales, false)
  INTO v_organization_id, v_is_demo, v_sandbox_reales
  FROM asambleas a
  WHERE a.id = p_asamblea_id;

  -- Asambleas reales: solo unidades reales. Sandbox: por defecto demo; si sandbox_usar_unidades_reales entonces reales.
  v_unidades_is_demo := CASE
    WHEN v_is_demo AND v_sandbox_reales THEN false
    ELSE v_is_demo
  END;

  RETURN QUERY
  WITH unidades_conjunto AS (
    SELECT
      COUNT(*)::INTEGER AS total,
      COALESCE(SUM(coeficiente), 0) AS coef_total
    FROM unidades
    WHERE organization_id = v_organization_id
      AND is_demo = v_unidades_is_demo
  ),
  unidades_votantes_data AS (
    -- Una fila por unidad que votó: SUM(DISTINCT coeficiente) contaba una sola vez a todas las de igual coeficiente.
    SELECT
      COUNT(*)::INTEGER AS votantes,
      COALESCE(SUM(u.coeficiente), 0) AS coef_votante
    FROM unidades u
    WHERE u.organization_id = v_organization_id
      AND u.is_demo = v_unidades_is_demo
      AND EXISTS (
        SELECT 1 FROM votos v JOIN preguntas p ON p.id = v.pregunta_id
        WHERE v.unidad_id = u.id AND p.asamblea_id = p_asamblea_id
      )
  )
  SELECT
    uc.total AS total_unidades,
    COALESCE(uv.votantes, 0) AS unidades_votantes,
    (uc.total - COALESCE(uv.votantes, 0)) AS unidades_pendientes,
    uc.coef_total AS coeficiente_total,
    COALESCE(uv.coef_votante, 0) AS coeficiente_votante,
    (uc.coef_total - COALESCE(uv.coef_votante, 0)) AS coeficiente_pendiente,
    CASE
      WHEN uc.total > 0 THEN
        ROUND((COALESCE(uv.votantes, 0)::NUMERIC / uc.total::NUMERIC * 100), 2)
      ELSE 0
    END AS porcentaje_participacion_nominal,
    CASE
      WHEN uc.coef_total > 0 THEN
        ROUND((COALESCE(uv.coef_votante, 0) / uc.coef_total * 100)::NUMERIC, 2)
      ELSE 0
    END AS porcentaje_participacion_coeficiente,
    CASE
      WHEN uc.coef_total > 0 THEN
        (COALESCE(uv.coef_votante, 0) / uc.coef_total * 100) > 50
      ELSE false
    END AS quorum_alcanzado
  FROM unidades_conjunto uc
  LEFT JOIN unidades_votantes_data uv ON true;
END;
$function$
;
CREATE OR REPLACE FUNCTION public.calcular_quorum_presencia(p_asamblea_id uuid, p_pregunta_id uuid DEFAULT NULL::uuid)
 RETURNS TABLE(total_unidades integer, total_participantes integer, participantes_activos integer, participantes_delegados_activos integer, active_coefficient_total numeric, delegated_coefficient_total numeric, total_represented_coefficient numeric, total_assembly_coefficient numeric, quorum_percentage numeric, quorum_met boolean)
 LANGUAGE plpgsql
 STABLE
AS $function$
DECLARE
  v_org_id UUID;
  v_is_demo BOOLEAN;
  v_total_coef NUMERIC(12, 6);
  v_rules JSONB;
  v_threshold NUMERIC(6, 2);
BEGIN
  SELECT a.organization_id, COALESCE(a.is_demo, false)
    INTO v_org_id, v_is_demo
  FROM asambleas a
  WHERE a.id = p_asamblea_id;

  IF NOT FOUND THEN
    RETURN;
  END IF;

  SELECT quorum_rules INTO v_rules
  FROM quorum_presence_config
  WHERE asamblea_id = p_asamblea_id;

  IF v_rules IS NULL THEN
    v_rules := '{"thresholdPercent":50}'::jsonb;
  END IF;

  v_threshold := COALESCE(NULLIF((v_rules->>'thresholdPercent')::NUMERIC, NULL), 50);

  SELECT COALESCE(SUM(u.coeficiente), 0)::NUMERIC(12, 6)
    INTO v_total_coef
  FROM unidades u
  WHERE u.organization_id = v_org_id
    AND COALESCE(u.is_demo, false) = v_is_demo;

  RETURN QUERY
  WITH pu AS (
    SELECT
      qp.id AS presence_id,
      qp.status,
      qp.participant_key,
      SUM(qpu.coeficiente_propio)::NUMERIC(12, 6) AS coef_propio,
      SUM(qpu.coeficiente_delegado)::NUMERIC(12, 6) AS coef_delegado,
      SUM(qpu.total_represented_coefficient)::NUMERIC(12, 6) AS coef_total
    FROM quorum_presence qp
    LEFT JOIN quorum_presence_units qpu ON qpu.presence_id = qp.id
    WHERE qp.asamblea_id = p_asamblea_id
    GROUP BY qp.id, qp.status, qp.participant_key
  ),
  active AS (
    SELECT *
    FROM pu
    WHERE status IN ('online', 'idle')
  ),
  s AS (
    SELECT
      (SELECT COUNT(*)::INTEGER FROM unidades u WHERE u.organization_id = v_org_id AND COALESCE(u.is_demo, false) = v_is_demo) AS total_unidades,
      (SELECT COUNT(*)::INTEGER FROM pu) AS total_participantes,
      (SELECT COUNT(*)::INTEGER FROM active) AS participantes_activos,
      (SELECT COUNT(*)::INTEGER FROM active WHERE coef_delegado > 0) AS participantes_delegados_activos,
      COALESCE((SELECT SUM(coef_propio) FROM active), 0)::NUMERIC(12, 6) AS active_coef,
      COALESCE((SELECT SUM(coef_delegado) FROM active), 0)::NUMERIC(12, 6) AS delegated_coef
  )
  SELECT
    s.total_unidades,
    s.total_participantes,
    s.participantes_activos,
    s.participantes_delegados_activos,
    s.active_coef AS active_coefficient_total,
    s.delegated_coef AS delegated_coefficient_total,
    (s.active_coef + s.delegated_coef)::NUMERIC(12, 6) AS total_represented_coefficient,
    v_total_coef AS total_assembly_coefficient,
    CASE
      WHEN v_total_coef > 0 THEN ROUND(((s.active_coef + s.delegated_coef) / v_total_coef) * 100, 2)
      ELSE 0
    END::NUMERIC(6, 2) AS quorum_percentage,
    CASE
      WHEN v_total_coef > 0 THEN (((s.active_coef + s.delegated_coef) / v_total_coef) * 100) > v_threshold
      ELSE false
    END AS quorum_met
  FROM s;
END;
$function$
;
CREATE OR REPLACE FUNCTION public.calcular_verificacion_por_preguntas(p_asamblea_id uuid)
 RETURNS TABLE(pregunta_id uuid, total_verificados integer, coeficiente_verificado numeric, porcentaje_verificado numeric, quorum_alcanzado boolean, corte_timestamp timestamp with time zone)
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_organization_id  UUID;
  v_is_demo          BOOLEAN;
  v_sandbox_reales   BOOLEAN;
  v_unidades_is_demo BOOLEAN;
  v_coef_total       NUMERIC(12, 6);
BEGIN
  SELECT
    a.organization_id,
    COALESCE(a.is_demo, false),
    COALESCE(a.sandbox_usar_unidades_reales, false)
  INTO v_organization_id, v_is_demo, v_sandbox_reales
  FROM asambleas a
  WHERE a.id = p_asamblea_id;

  IF NOT FOUND THEN RETURN; END IF;

  v_unidades_is_demo := CASE
    WHEN v_is_demo AND v_sandbox_reales THEN false
    ELSE v_is_demo
  END;

  SELECT COALESCE(SUM(u.coeficiente), 0)
  INTO v_coef_total
  FROM unidades u
  WHERE u.organization_id = v_organization_id
    AND COALESCE(u.is_demo, false) = v_unidades_is_demo;

  RETURN QUERY
  WITH cortes AS (
    SELECT
      p.id AS pregunta_id,
      COALESCE(
        (
          SELECT MAX(hv.created_at)
          FROM historial_votos hv
          WHERE hv.pregunta_id = p.id
        ),
        NOW()
      ) AS corte
    FROM preguntas p
    WHERE p.asamblea_id = p_asamblea_id
  ),
  snaps AS (
    SELECT
      c.pregunta_id,
      c.corte,
      COUNT(u.id)::INT                                 AS total_v,
      COALESCE(SUM(u.coeficiente), 0)::NUMERIC(12, 6) AS coef_v
    FROM cortes c
    LEFT JOIN quorum_asamblea qa
          ON  qa.asamblea_id = p_asamblea_id
          AND qa.verifico_asistencia = true
          AND (qa.hora_verificacion IS NULL OR qa.hora_verificacion <= c.corte)
    LEFT JOIN unidades u
          ON  u.id = qa.unidad_id
          AND u.organization_id = v_organization_id
          AND COALESCE(u.is_demo, false) = v_unidades_is_demo
    GROUP BY c.pregunta_id, c.corte
  )
  SELECT
    s.pregunta_id,
    s.total_v                                              AS total_verificados,
    s.coef_v                                               AS coeficiente_verificado,
    CASE
      WHEN v_coef_total > 0
      THEN ROUND(s.coef_v / v_coef_total * 100, 2)
      ELSE 0
    END::NUMERIC(6, 2)                                     AS porcentaje_verificado,
    CASE
      WHEN v_coef_total > 0
      THEN (s.coef_v / v_coef_total * 100) > 50
      ELSE false
    END                                                    AS quorum_alcanzado,
    s.corte                                                AS corte_timestamp
  FROM snaps s;
END;
$function$
;
CREATE OR REPLACE FUNCTION public.trg_verificacion_asistencia_sesion()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_total_verificados      INT;
  v_coeficiente_verificado NUMERIC(12, 6);
  v_porcentaje_verificado  NUMERIC(6, 2);
  v_quorum_alcanzado       BOOLEAN;
  rec                      RECORD;
BEGIN
  IF OLD.verificacion_asistencia_activa IS NOT DISTINCT FROM NEW.verificacion_asistencia_activa THEN
    RETURN NEW;
  END IF;

  IF NEW.verificacion_asistencia_activa = true THEN
    INSERT INTO verificacion_asamblea_sesiones (asamblea_id, apertura_at)
    VALUES (NEW.id, now());
    RETURN NEW;
  END IF;

  -- Desactivación: snapshot del contexto que se cierra (OLD.verificacion_pregunta_id)
  FOR rec IN
    SELECT * FROM calcular_verificacion_quorum(NEW.id, OLD.verificacion_pregunta_id, true) LIMIT 1
  LOOP
    v_total_verificados      := rec.total_verificados;
    v_coeficiente_verificado := rec.coeficiente_verificado;
    v_porcentaje_verificado  := rec.porcentaje_verificado;
    v_quorum_alcanzado       := rec.quorum_alcanzado;
    EXIT;
  END LOOP;

  UPDATE verificacion_asamblea_sesiones
  SET
    cierre_at              = now(),
    total_verificados      = COALESCE(v_total_verificados, 0),
    coeficiente_verificado = COALESCE(v_coeficiente_verificado, 0),
    porcentaje_verificado  = COALESCE(v_porcentaje_verificado, 0),
    quorum_alcanzado       = COALESCE(v_quorum_alcanzado, false)
  WHERE asamblea_id = NEW.id
    AND cierre_at IS NULL;

  RETURN NEW;
END;
$function$
;
CREATE OR REPLACE FUNCTION public.resumen_poderes_asamblea(p_asamblea_id uuid)
 RETURNS TABLE(total_poderes_activos integer, total_unidades_delegadas integer, coeficiente_total_delegado numeric, porcentaje_coeficiente numeric)
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_organization_id UUID;
  v_coeficiente_total_conjunto NUMERIC(12, 6);
  v_usa_demo BOOLEAN;
BEGIN
  -- Obtener el organization_id de la asamblea
  SELECT a.organization_id,
         COALESCE(a.is_demo, false) AND NOT COALESCE(a.sandbox_usar_unidades_reales, false)
  INTO v_organization_id, v_usa_demo
  FROM asambleas a
  WHERE a.id = p_asamblea_id;
  
  -- Calcular el coeficiente total del conjunto
  SELECT COALESCE(SUM(coeficiente), 0) INTO v_coeficiente_total_conjunto
  FROM unidades
  WHERE organization_id = v_organization_id
    AND is_demo = v_usa_demo;
  
  -- Calcular resumen de poderes
  RETURN QUERY
  SELECT 
    COUNT(*)::INTEGER AS total_poderes_activos,
    COUNT(DISTINCT p.unidad_otorgante_id)::INTEGER AS total_unidades_delegadas,
    COALESCE(SUM(u.coeficiente), 0) AS coeficiente_total_delegado,
    CASE 
      WHEN v_coeficiente_total_conjunto > 0 THEN
        ROUND((COALESCE(SUM(u.coeficiente), 0) / v_coeficiente_total_conjunto * 100)::NUMERIC, 2)
      ELSE 0
    END AS porcentaje_coeficiente
  FROM poderes p
  JOIN unidades u ON p.unidad_otorgante_id = u.id
  WHERE p.asamblea_id = p_asamblea_id
    AND p.estado = 'activo';
END;
$function$
;
CREATE OR REPLACE FUNCTION public.validar_limite_poderes(p_asamblea_id uuid, p_email_receptor text, p_organization_id uuid)
 RETURNS TABLE(puede_recibir_poder boolean, poderes_actuales integer, limite_maximo integer, mensaje text)
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_poderes_actuales INTEGER;
  v_limite_maximo INTEGER;
BEGIN
  -- Obtener límite configurado para este conjunto
  SELECT max_poderes_por_apoderado INTO v_limite_maximo
  FROM configuracion_poderes
  WHERE organization_id = p_organization_id;
  
  -- Si no hay configuración, usar límite por defecto de 3
  IF v_limite_maximo IS NULL THEN
    v_limite_maximo := 3;
  END IF;
  
  -- Contar poderes activos que ya tiene este receptor en esta asamblea
  SELECT COUNT(*) INTO v_poderes_actuales
  FROM poderes
  WHERE asamblea_id = p_asamblea_id
    AND LOWER(TRIM(email_receptor)) = LOWER(TRIM(p_email_receptor))
    AND estado = 'activo';
  
  -- Determinar si puede recibir más poderes
  RETURN QUERY
  SELECT 
    (v_poderes_actuales < v_limite_maximo) AS puede_recibir_poder,
    v_poderes_actuales AS poderes_actuales,
    v_limite_maximo AS limite_maximo,
    CASE 
      WHEN v_poderes_actuales < v_limite_maximo THEN 'Puede recibir más poderes'
      ELSE 'Ha alcanzado el límite máximo de poderes (' || v_limite_maximo || ')'
    END AS mensaje;
END;
$function$
;
CREATE OR REPLACE FUNCTION public.quorum_presence_heartbeat_upsert(p_asamblea_id uuid, p_identificador text, p_connection_id uuid DEFAULT NULL::uuid, p_activity_hint boolean DEFAULT false, p_event_type quorum_event_type DEFAULT 'heartbeat'::quorum_event_type, p_pregunta_id uuid DEFAULT NULL::uuid, p_idempotency_key text DEFAULT NULL::text, p_auth_user_id uuid DEFAULT NULL::uuid)
 RETURNS TABLE(presence_id uuid, participant_key text, status quorum_presence_status, last_heartbeat_at timestamp with time zone, last_activity_at timestamp with time zone)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
#variable_conflict use_column
DECLARE
  v_participant_key TEXT;
  v_presence_id UUID;
  v_prev_status quorum_presence_status;
  v_status quorum_presence_status;
  v_now TIMESTAMPTZ := now();
  v_last_heartbeat TIMESTAMPTZ;
  v_last_activity TIMESTAMPTZ;
  v_cfg quorum_presence_config%ROWTYPE;
BEGIN
  IF p_asamblea_id IS NULL OR coalesce(trim(p_identificador), '') = '' THEN
    RAISE EXCEPTION 'Datos de presencia inválidos';
  END IF;

  v_participant_key := quorum_participant_key_from_identifier(p_identificador);

  INSERT INTO quorum_presence_config(asamblea_id)
  VALUES (p_asamblea_id)
  ON CONFLICT (asamblea_id) DO NOTHING;

  SELECT * INTO v_cfg FROM quorum_presence_config WHERE asamblea_id = p_asamblea_id;

  SELECT qp.status INTO v_prev_status FROM quorum_presence qp
  WHERE qp.asamblea_id = p_asamblea_id AND qp.participant_key = v_participant_key;

  INSERT INTO quorum_presence(
    asamblea_id,
    participant_key,
    auth_user_id,
    connection_id,
    status,
    joined_at,
    last_heartbeat_at,
    last_activity_at,
    reconnected_at
  )
  VALUES (
    p_asamblea_id,
    v_participant_key,
    p_auth_user_id,
    p_connection_id,
    'online',
    v_now,
    v_now,
    CASE WHEN p_activity_hint THEN v_now ELSE v_now END,
    v_now
  )
  ON CONFLICT ON CONSTRAINT quorum_presence_asamblea_id_participant_key_key
  DO UPDATE SET
    auth_user_id = COALESCE(EXCLUDED.auth_user_id, quorum_presence.auth_user_id),
    connection_id = COALESCE(EXCLUDED.connection_id, quorum_presence.connection_id),
    last_heartbeat_at = EXCLUDED.last_heartbeat_at,
    last_activity_at = CASE
      WHEN p_activity_hint OR p_event_type IN ('activity', 'vote_cast', 'reconnected')
        THEN EXCLUDED.last_activity_at
      ELSE quorum_presence.last_activity_at
    END,
    reconnected_at = CASE
      WHEN quorum_presence.status IN ('offline', 'stale')
        THEN EXCLUDED.last_heartbeat_at
      ELSE quorum_presence.reconnected_at
    END,
    disconnected_at = CASE
      WHEN quorum_presence.status = 'offline' THEN NULL
      ELSE quorum_presence.disconnected_at
    END,
    status = 'online'
  RETURNING id INTO v_presence_id;

  PERFORM mark_presence_stale_offline_lazy(p_asamblea_id);

  UPDATE quorum_presence qp
     SET status = presence_status_from_timestamps(
       qp.last_heartbeat_at,
       qp.last_activity_at,
       COALESCE(v_cfg.heartbeat_interval_seconds, 30),
       COALESCE(v_cfg.idle_after_seconds, 45),
       COALESCE(v_cfg.stale_after_seconds, 90),
       COALESCE(v_cfg.offline_after_seconds, 180)
     )
   WHERE qp.id = v_presence_id;

  SELECT qp.status, qp.last_heartbeat_at, qp.last_activity_at
    INTO v_status, v_last_heartbeat, v_last_activity
    FROM quorum_presence qp
   WHERE qp.id = v_presence_id;

  INSERT INTO quorum_event_log(
    asamblea_id,
    presence_id,
    participant_key,
    pregunta_id,
    event_type,
    metadata,
    idempotency_key
  )
  VALUES(
    p_asamblea_id,
    v_presence_id,
    v_participant_key,
    p_pregunta_id,
    p_event_type,
    jsonb_build_object(
      'connection_id', p_connection_id,
      'activity_hint', p_activity_hint,
      'previous_status', v_prev_status,
      'new_status', v_status
    ),
    p_idempotency_key
  )
  ON CONFLICT (asamblea_id, idempotency_key) DO NOTHING;

  RETURN QUERY
  SELECT
    v_presence_id,
    v_participant_key,
    v_status,
    v_last_heartbeat,
    v_last_activity;
END;
$function$
;
CREATE OR REPLACE FUNCTION public.registrar_voto_con_trazabilidad(p_pregunta_id uuid, p_unidad_id uuid, p_opcion_id uuid, p_votante_email text, p_votante_nombre text, p_es_poder boolean DEFAULT false, p_poder_id uuid DEFAULT NULL::uuid, p_ip_address text DEFAULT NULL::text, p_user_agent text DEFAULT NULL::text)
 RETURNS TABLE(voto_id uuid, accion text, mensaje text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_voto_existente uuid;
  v_opcion_anterior uuid;
  v_nuevo_voto_id uuid;
  v_accion text;
  v_org uuid;
BEGIN
  -- FOR SHARE: la pregunta no puede cerrarse mientras se está registrando este voto.
  SELECT a.organization_id INTO v_org
  FROM public.preguntas p
  JOIN public.asambleas a ON a.id = p.asamblea_id
  WHERE p.id = p_pregunta_id
    AND p.estado = 'abierta'
    AND a.estado <> 'finalizada'
  FOR SHARE OF p;

  IF v_org IS NULL THEN
    RAISE EXCEPTION 'La pregunta no está abierta para votación';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.opciones_pregunta o WHERE o.id = p_opcion_id AND o.pregunta_id = p_pregunta_id) THEN
    RAISE EXCEPTION 'La opción no pertenece a esta pregunta';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.unidades u WHERE u.id = p_unidad_id AND u.organization_id = v_org) THEN
    RAISE EXCEPTION 'La unidad no pertenece a este conjunto';
  END IF;

  -- Serializa votos simultáneos de la misma unidad (doble clic, dos dispositivos).
  PERFORM pg_advisory_xact_lock(hashtextextended(p_pregunta_id::text || p_unidad_id::text, 0));

  -- Bloqueo para evitar condición de carrera en alta concurrencia
  SELECT id, opcion_id
    INTO v_voto_existente, v_opcion_anterior
  FROM public.votos
  WHERE pregunta_id = p_pregunta_id
    AND unidad_id = p_unidad_id
  FOR UPDATE;

  IF v_voto_existente IS NOT NULL THEN
    v_accion := 'modificar';

    UPDATE public.votos
    SET opcion_id = p_opcion_id,
        votante_email = p_votante_email,
        votante_nombre = p_votante_nombre,
        es_poder = p_es_poder,
        poder_id = p_poder_id
    WHERE id = v_voto_existente;

    v_nuevo_voto_id := v_voto_existente;
  ELSE
    v_accion := 'crear';

    INSERT INTO public.votos (
      pregunta_id, unidad_id, opcion_id, votante_email, votante_nombre, es_poder, poder_id
    )
    VALUES (
      p_pregunta_id, p_unidad_id, p_opcion_id, p_votante_email, p_votante_nombre, p_es_poder, p_poder_id
    )
    RETURNING id INTO v_nuevo_voto_id;
  END IF;

  INSERT INTO public.historial_votos (
    voto_id, pregunta_id, unidad_id, opcion_id, votante_email, votante_nombre,
    es_poder, poder_id, accion, opcion_anterior_id, ip_address, user_agent
  )
  VALUES (
    v_nuevo_voto_id, p_pregunta_id, p_unidad_id, p_opcion_id, p_votante_email, p_votante_nombre,
    p_es_poder, p_poder_id, v_accion, v_opcion_anterior, p_ip_address, p_user_agent
  );

  RETURN QUERY
  SELECT
    v_nuevo_voto_id,
    v_accion,
    CASE
      WHEN v_accion = 'crear' THEN 'Voto registrado exitosamente'
      ELSE 'Voto actualizado exitosamente'
    END;
END;
$function$
;

-- pgcrypto vive en el esquema extensions: sin él en la ruta, digest() no existía y la presencia fallaba siempre.
ALTER FUNCTION public.quorum_participant_key_from_identifier(text) SET search_path TO 'public', 'extensions', 'pg_temp';

-- Sin uso y con tipos incompatibles.
DROP FUNCTION IF EXISTS public.registrar_voto_publico_seguro(text, uuid, uuid, uuid, text, text, boolean, uuid, inet, text);

-- -----------------------------------------------------------------------------
-- 3. Billetera de tokens: movimientos atómicos
-- -----------------------------------------------------------------------------

-- Suma o resta tokens. Devuelve el saldo nuevo, o NULL si no hay perfil o el saldo no alcanza (no cambia nada).
CREATE OR REPLACE FUNCTION public.ajustar_tokens_gestor(p_user_id uuid, p_delta integer)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_saldo INT;
BEGIN
  PERFORM 1 FROM profiles WHERE user_id = p_user_id OR id = p_user_id ORDER BY id FOR UPDATE;
  SELECT MAX(tokens_disponibles) INTO v_saldo FROM profiles WHERE user_id = p_user_id OR id = p_user_id;
  IF v_saldo IS NULL OR v_saldo + p_delta < 0 THEN
    RETURN NULL;
  END IF;
  UPDATE profiles SET tokens_disponibles = v_saldo + p_delta WHERE user_id = p_user_id OR id = p_user_id;
  RETURN v_saldo + p_delta;
END;
$function$
;

-- Acredita un pago aprobado y lo registra en una sola transacción. Repetir la misma transacción no acredita dos veces.
CREATE OR REPLACE FUNCTION public.acreditar_pago_wompi(p_transaction_id text, p_user_id uuid, p_monto bigint, p_tokens integer, p_organization_id uuid DEFAULT NULL)
 RETURNS TABLE(acreditado boolean, saldo integer)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_saldo INT;
BEGIN
  IF COALESCE(TRIM(p_transaction_id), '') = '' OR p_tokens IS NULL OR p_tokens < 1 THEN
    RAISE EXCEPTION 'Datos de pago inválidos';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('wompi:' || p_transaction_id, 0));

  IF EXISTS (SELECT 1 FROM pagos_log l WHERE l.wompi_transaction_id = p_transaction_id AND l.estado = 'APPROVED') THEN
    RETURN QUERY SELECT false, COALESCE(MAX(p.tokens_disponibles), 0) FROM profiles p WHERE p.user_id = p_user_id OR p.id = p_user_id;
    RETURN;
  END IF;

  v_saldo := ajustar_tokens_gestor(p_user_id, p_tokens);
  IF v_saldo IS NULL THEN
    RAISE EXCEPTION 'El usuario % no tiene perfil', p_user_id;
  END IF;

  INSERT INTO pagos_log (organization_id, monto, wompi_transaction_id, estado, user_id)
  VALUES (p_organization_id, p_monto, p_transaction_id, 'APPROVED', p_user_id);

  RETURN QUERY SELECT true, v_saldo;
END;
$function$
;

CREATE OR REPLACE FUNCTION public.handle_new_user()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_name TEXT;
BEGIN
  v_name := COALESCE(
    NEW.raw_user_meta_data->>'full_name',
    NEW.raw_user_meta_data->>'name',
    ''
  );
  INSERT INTO public.profiles (id, user_id, email, full_name)
  VALUES (NEW.id, NEW.id, NEW.email, NULLIF(TRIM(v_name), ''))
  ON CONFLICT (id) DO UPDATE SET
    email = EXCLUDED.email,
    full_name = COALESCE(NULLIF(TRIM(EXCLUDED.full_name), ''), profiles.full_name);
  -- Si la tabla tiene user_id, actualizarlo
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'profiles' AND column_name = 'user_id'
  ) THEN
    UPDATE public.profiles SET user_id = NEW.id WHERE id = NEW.id AND (user_id IS NULL OR user_id != NEW.id);
  END IF;
  -- Si la tabla tiene tokens_disponibles, asegurar 50 para nuevos
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'profiles' AND column_name = 'tokens_disponibles'
  ) THEN
    UPDATE public.profiles
    SET tokens_disponibles = 50
    WHERE id = NEW.id AND (tokens_disponibles IS NULL OR tokens_disponibles < 0);
  END IF;
  RETURN NEW;
EXCEPTION
  WHEN OTHERS THEN
    -- No bloquear el registro, pero dejar rastro: antes este error se perdía en silencio.
    RAISE WARNING 'handle_new_user(%): %', NEW.id, SQLERRM;
    RETURN NEW;
END;
$function$
;
CREATE OR REPLACE FUNCTION public.generar_codigo_acceso()
 RETURNS text
 LANGUAGE plpgsql
 SET search_path TO 'public', 'extensions', 'pg_temp'
AS $function$
DECLARE
  chars TEXT := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; -- Sin 0,O,1,I para evitar confusión
  result TEXT := '';
  i INT;
BEGIN
  -- Genera código tipo: A2K9-X7M4 (8 caracteres con guión)
  FOR i IN 1..4 LOOP
    result := result || substr(chars, (get_byte(gen_random_bytes(1), 0) % 32) + 1, 1);
  END LOOP;
  
  result := result || '-';
  
  FOR i IN 1..4 LOOP
    result := result || substr(chars, (get_byte(gen_random_bytes(1), 0) % 32) + 1, 1);
  END LOOP;
  
  RETURN result;
END;
$function$
;

-- Reglas de perfiles: la billetera es única por usuario y el navegador no puede tocar saldo, rol ni conjunto.
CREATE OR REPLACE FUNCTION public.proteger_perfil()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_cliente BOOLEAN := current_user IN ('anon', 'authenticated');
  v_saldo INT;
BEGIN
  IF TG_OP = 'INSERT' THEN
    -- Un conjunto adicional hereda el saldo existente (antes sumaba otros 50 tokens de bienvenida).
    SELECT MAX(p.tokens_disponibles) INTO v_saldo FROM profiles p WHERE p.user_id = NEW.user_id AND p.id <> NEW.id;
    IF v_saldo IS NOT NULL THEN
      NEW.tokens_disponibles := v_saldo;
    ELSIF v_cliente THEN
      NEW.tokens_disponibles := 50;
    END IF;
  ELSIF v_cliente AND (
    NEW.tokens_disponibles IS DISTINCT FROM OLD.tokens_disponibles
    OR NEW.organization_id IS DISTINCT FROM OLD.organization_id
    OR NEW.role IS DISTINCT FROM OLD.role
    OR NEW.user_id IS DISTINCT FROM OLD.user_id
    OR NEW.id IS DISTINCT FROM OLD.id
  ) THEN
    RAISE EXCEPTION 'No se permite cambiar saldo, rol ni conjunto del perfil' USING ERRCODE = '42501';
  END IF;
  IF v_cliente THEN
    NEW.email := COALESCE(auth.jwt() ->> 'email', NEW.email);
  END IF;
  RETURN NEW;
END;
$function$
;
DROP TRIGGER IF EXISTS trg_proteger_perfil ON public.profiles;
CREATE TRIGGER trg_proteger_perfil BEFORE INSERT OR UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.proteger_perfil();

ALTER TABLE public.organizations ALTER COLUMN owner_id SET DEFAULT auth.uid();

-- -----------------------------------------------------------------------------
-- 4. Permisos por fila (RLS)
-- -----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.es_miembro_org(p_org uuid)
 RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $$ SELECT EXISTS (SELECT 1 FROM profiles p WHERE p.organization_id = p_org AND (p.user_id = auth.uid() OR p.id = auth.uid())) $$;

CREATE OR REPLACE FUNCTION public.es_miembro_asamblea(p_asamblea uuid)
 RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $$ SELECT EXISTS (SELECT 1 FROM asambleas a WHERE a.id = p_asamblea AND es_miembro_org(a.organization_id)) $$;

CREATE OR REPLACE FUNCTION public.es_dueno_org(p_org uuid)
 RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $$ SELECT EXISTS (SELECT 1 FROM organizations o WHERE o.id = p_org AND o.owner_id = auth.uid()) $$;

CREATE OR REPLACE FUNCTION public.asamblea_es_publica(p_asamblea uuid)
 RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $$ SELECT EXISTS (SELECT 1 FROM asambleas a WHERE a.id = p_asamblea AND a.acceso_publico) $$;

-- Políticas "temporales" que daban acceso total a cualquier usuario con cuenta.
DROP POLICY IF EXISTS authenticated_temp_all_profiles ON public.profiles;
DROP POLICY IF EXISTS authenticated_temp_all_profiles_temp ON public.profiles_temp;
DROP POLICY IF EXISTS authenticated_temp_all_organizations ON public.organizations;
DROP POLICY IF EXISTS authenticated_temp_all_billing_logs ON public.billing_logs;
DROP POLICY IF EXISTS authenticated_temp_all_configuracion_poderes ON public.configuracion_poderes;
DROP POLICY IF EXISTS authenticated_temp_all_historial_votos ON public.historial_votos;
DROP POLICY IF EXISTS authenticated_temp_all_pagos_historial ON public.pagos_historial;
DROP POLICY IF EXISTS authenticated_temp_all_verificacion_asamblea_sesiones ON public.verificacion_asamblea_sesiones;
DROP POLICY IF EXISTS authenticated_temp_all_verificacion_asistencia_registro ON public.verificacion_asistencia_registro;
DROP POLICY IF EXISTS "Anyone can create organizations" ON public.organizations;
DROP POLICY IF EXISTS orgs_owner_all ON public.organizations;
DROP POLICY IF EXISTS votos_auth_all_org ON public.votos;
DROP POLICY IF EXISTS super_admin_accounts_select_authenticated ON public.super_admin_accounts;

-- Lecturas anónimas: exponían token de asistente, códigos, correos, teléfonos y votos. /votar ya usa la API.
DROP POLICY IF EXISTS asambleas_anon_select_publicas ON public.asambleas;
DROP POLICY IF EXISTS unidades_anon_select_publicas_por_org ON public.unidades;
DROP POLICY IF EXISTS votos_anon_select_publicos ON public.votos;
DROP POLICY IF EXISTS opciones_anon_select_publicas ON public.opciones_pregunta;
DROP POLICY IF EXISTS puntos_orden_dia_anon_select_publicas ON public.puntos_orden_dia;
DROP POLICY IF EXISTS preguntas_anon_select_publicas ON public.preguntas;

DROP POLICY IF EXISTS profiles_select_propio ON public.profiles;
CREATE POLICY profiles_select_propio ON public.profiles FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()) OR id = (SELECT auth.uid()));
DROP POLICY IF EXISTS profiles_insert_propio ON public.profiles;
CREATE POLICY profiles_insert_propio ON public.profiles FOR INSERT TO authenticated
  WITH CHECK (user_id = (SELECT auth.uid()) AND (organization_id IS NULL OR es_dueno_org(organization_id)));
DROP POLICY IF EXISTS profiles_update_propio ON public.profiles;
CREATE POLICY profiles_update_propio ON public.profiles FOR UPDATE TO authenticated
  USING (user_id = (SELECT auth.uid())) WITH CHECK (user_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS orgs_select_miembro ON public.organizations;
CREATE POLICY orgs_select_miembro ON public.organizations FOR SELECT TO authenticated
  USING (owner_id = (SELECT auth.uid()) OR es_miembro_org(id));
DROP POLICY IF EXISTS orgs_insert_propia ON public.organizations;
CREATE POLICY orgs_insert_propia ON public.organizations FOR INSERT TO authenticated
  WITH CHECK (owner_id = (SELECT auth.uid()));
DROP POLICY IF EXISTS orgs_update_miembro ON public.organizations;
CREATE POLICY orgs_update_miembro ON public.organizations FOR UPDATE TO authenticated
  USING (es_miembro_org(id)) WITH CHECK (es_miembro_org(id));

DROP POLICY IF EXISTS billing_logs_select_propio ON public.billing_logs;
CREATE POLICY billing_logs_select_propio ON public.billing_logs FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()));
DROP POLICY IF EXISTS configuracion_poderes_org ON public.configuracion_poderes;
CREATE POLICY configuracion_poderes_org ON public.configuracion_poderes FOR ALL TO authenticated
  USING (es_miembro_org(organization_id)) WITH CHECK (es_miembro_org(organization_id));
DROP POLICY IF EXISTS pagos_historial_select_org ON public.pagos_historial;
CREATE POLICY pagos_historial_select_org ON public.pagos_historial FOR SELECT TO authenticated
  USING (es_miembro_org(organization_id));
DROP POLICY IF EXISTS verif_sesiones_org ON public.verificacion_asamblea_sesiones;
CREATE POLICY verif_sesiones_org ON public.verificacion_asamblea_sesiones FOR ALL TO authenticated
  USING (es_miembro_asamblea(asamblea_id)) WITH CHECK (es_miembro_asamblea(asamblea_id));
DROP POLICY IF EXISTS verif_registro_org ON public.verificacion_asistencia_registro;
CREATE POLICY verif_registro_org ON public.verificacion_asistencia_registro FOR ALL TO authenticated
  USING (es_miembro_asamblea(asamblea_id)) WITH CHECK (es_miembro_asamblea(asamblea_id));

-- Votos e historial: el gestor consulta; solo el servidor escribe (siempre con trazabilidad). En demo puede reiniciar.
DROP POLICY IF EXISTS votos_select_org ON public.votos;
CREATE POLICY votos_select_org ON public.votos FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM preguntas p WHERE p.id = votos.pregunta_id AND es_miembro_asamblea(p.asamblea_id)));
DROP POLICY IF EXISTS votos_delete_demo ON public.votos;
CREATE POLICY votos_delete_demo ON public.votos FOR DELETE TO authenticated
  USING (EXISTS (SELECT 1 FROM preguntas p JOIN asambleas a ON a.id = p.asamblea_id
    WHERE p.id = votos.pregunta_id AND a.is_demo AND es_miembro_org(a.organization_id)));
DROP POLICY IF EXISTS historial_votos_select_org ON public.historial_votos;
CREATE POLICY historial_votos_select_org ON public.historial_votos FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM preguntas p WHERE p.id = historial_votos.pregunta_id AND es_miembro_asamblea(p.asamblea_id)));

DROP POLICY IF EXISTS super_admin_accounts_select_propia ON public.super_admin_accounts;
CREATE POLICY super_admin_accounts_select_propia ON public.super_admin_accounts FOR SELECT TO authenticated
  USING (LOWER(email) = LOWER((SELECT auth.jwt() ->> 'email')));

-- Necesaria para Realtime en /votar (aviso de preguntas abiertas/cerradas).
CREATE POLICY preguntas_anon_select_publicas ON public.preguntas FOR SELECT TO anon
  USING (asamblea_es_publica(asamblea_id));

ALTER VIEW public.vista_participacion_votantes SET (security_invoker = true);
ALTER VIEW public.vista_poderes_completa SET (security_invoker = true);

REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon;
GRANT SELECT ON public.preguntas, public.configuracion_global, public.configuracion_legal, public.planes TO anon;

-- -----------------------------------------------------------------------------
-- 5. Funciones: por defecto solo el servidor; el panel, únicamente las que usa
-- -----------------------------------------------------------------------------

-- Estas corrían con permisos de administrador para cualquiera; ahora respetan RLS.
ALTER FUNCTION public.calcular_estadisticas_pregunta(uuid) SECURITY INVOKER;
ALTER FUNCTION public.calcular_estadisticas_preguntas(uuid[]) SECURITY INVOKER;
ALTER FUNCTION public.cerrar_sesiones_verificacion_abiertas(uuid) SECURITY INVOKER;

DO $$
DECLARE
  f RECORD;
BEGIN
  FOR f IN
    SELECT p.oid::regprocedure AS firma, p.proname
    FROM pg_proc p
    WHERE p.pronamespace = 'public'::regnamespace AND p.prokind = 'f'
      AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.objid = p.oid AND d.deptype = 'e')
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', f.firma);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', f.firma);
    IF f.proname IN (
      'activar_votacion_publica', 'desactivar_votacion_publica', 'generar_codigo_acceso',
      'calcular_estadisticas_pregunta', 'calcular_quorum_asamblea', 'calcular_verificacion_por_preguntas',
      'calcular_verificacion_quorum', 'calcular_verificacion_quorum_desglose', 'cerrar_sesiones_verificacion_abiertas',
      'reporte_auditoria_pregunta', 'resumen_poderes_asamblea', 'unidad_ids_verificados_sesion_actual',
      'unidad_email_coincide', 'validar_limite_poderes', 'es_miembro_org', 'es_miembro_asamblea', 'es_dueno_org'
    ) THEN
      EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated', f.firma);
    ELSIF f.proname IN ('is_super_admin', 'asamblea_es_publica') THEN
      EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO anon, authenticated', f.firma);
    END IF;
  END LOOP;
END $$;

-- -----------------------------------------------------------------------------
-- 6. Documentos de poderes: cada gestor solo los de sus asambleas (carpeta = id de la asamblea)
-- -----------------------------------------------------------------------------
DO $$
DECLARE
  v_regla TEXT := 'CASE WHEN bucket_id = ''poderes-docs'' AND name ~* ''^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/'' THEN public.es_miembro_asamblea(split_part(name, ''/'', 1)::uuid) ELSE false END';
BEGIN
  IF to_regclass('storage.objects') IS NULL THEN RETURN; END IF;
  DROP POLICY IF EXISTS "Authenticated users can upload poder docs" ON storage.objects;
  DROP POLICY IF EXISTS "Authenticated users can read poder docs" ON storage.objects;
  DROP POLICY IF EXISTS "Authenticated users can update poder docs" ON storage.objects;
  DROP POLICY IF EXISTS "Authenticated users can delete poder docs" ON storage.objects;
  DROP POLICY IF EXISTS poderes_docs_org ON storage.objects;
  EXECUTE format('CREATE POLICY poderes_docs_org ON storage.objects FOR ALL TO authenticated USING (%s) WITH CHECK (%s)', v_regla, v_regla);
END $$;

COMMIT;
