-- Correcciones de la revisión de pantallas: historial protegido, fechas en hora de Colombia y un solo quórum.
-- Historial: desde el panel no se puede borrar una unidad con votos o poderes, ni cambiar el coeficiente
-- con el que ya votó. Las tareas del servidor (borrar un conjunto o una asamblea de prueba) no cambian.
-- Repetible: se puede ejecutar más de una vez.
BEGIN;

CREATE OR REPLACE FUNCTION public.unidad_tiene_historial(p_unidad_id uuid, p_solo_votos boolean DEFAULT false)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT EXISTS (SELECT 1 FROM votos v WHERE v.unidad_id = p_unidad_id)
    OR (NOT p_solo_votos AND EXISTS (
      SELECT 1 FROM poderes p WHERE p.unidad_otorgante_id = p_unidad_id AND p.estado <> 'revocado'
    ))
$function$;
REVOKE ALL ON FUNCTION public.unidad_tiene_historial(uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.unidad_tiene_historial(uuid, boolean) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.proteger_unidad_con_historial()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  IF current_user NOT IN ('anon', 'authenticated') THEN
    RETURN COALESCE(NEW, OLD);
  END IF;
  IF TG_OP = 'DELETE' THEN
    IF unidad_tiene_historial(OLD.id) THEN
      RAISE EXCEPTION 'La unidad % tiene votos o poderes registrados y no se puede borrar', concat_ws('-', OLD.torre, OLD.numero)
        USING ERRCODE = 'P0001';
    END IF;
    RETURN OLD;
  END IF;
  IF NEW.coeficiente IS DISTINCT FROM OLD.coeficiente AND unidad_tiene_historial(OLD.id, true) THEN
    RAISE EXCEPTION 'La unidad % ya votó con este coeficiente y no se puede cambiar', concat_ws('-', OLD.torre, OLD.numero)
      USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION public.proteger_unidad_con_historial() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_proteger_unidad_con_historial ON public.unidades;
CREATE TRIGGER trg_proteger_unidad_con_historial BEFORE DELETE OR UPDATE OF coeficiente ON public.unidades
  FOR EACH ROW EXECUTE FUNCTION public.proteger_unidad_con_historial();

-- La regla anterior no detectaba repetidas cuando la unidad no tiene torre.
CREATE UNIQUE INDEX IF NOT EXISTS unidades_org_torre_numero_unicas
  ON public.unidades (organization_id, COALESCE(torre, ''), numero);

-- Quórum en vivo: unidades conectadas, con asistencia registrada o que votaron en las últimas 12 horas.
CREATE OR REPLACE FUNCTION public.calcular_quorum_presencia(p_asamblea_id uuid, p_pregunta_id uuid DEFAULT NULL::uuid)
 RETURNS TABLE(total_unidades integer, total_participantes integer, participantes_activos integer, participantes_delegados_activos integer, active_coefficient_total numeric, delegated_coefficient_total numeric, total_represented_coefficient numeric, total_assembly_coefficient numeric, quorum_percentage numeric, quorum_met boolean)
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_org_id UUID;
  v_is_demo BOOLEAN;
  v_total_coef NUMERIC(12, 6);
  v_rules JSONB;
  v_threshold NUMERIC(6, 2);
BEGIN
  SELECT a.organization_id, COALESCE(a.is_demo, false) AND NOT COALESCE(a.sandbox_usar_unidades_reales, false)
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
  WITH conectadas AS (
    SELECT qpu.unidad_id, bool_or(qpu.coeficiente_propio > 0) AS propia
    FROM quorum_presence qp
    JOIN quorum_presence_units qpu ON qpu.presence_id = qp.id
    WHERE qp.asamblea_id = p_asamblea_id AND qp.status IN ('online', 'idle')
    GROUP BY qpu.unidad_id
  ),
  -- Cada unidad cuenta una sola vez, aunque la representen varias personas o esté por varios caminos.
  presentes AS (
    SELECT c.unidad_id, c.propia FROM conectadas c
    UNION ALL
    SELECT qa.unidad_id, NOT EXISTS (
      SELECT 1 FROM poderes p WHERE p.asamblea_id = p_asamblea_id AND p.unidad_otorgante_id = qa.unidad_id AND p.estado = 'activo'
    )
    FROM quorum_asamblea qa
    WHERE qa.asamblea_id = p_asamblea_id AND qa.verifico_asistencia
    UNION ALL
    SELECT v.unidad_id, NOT COALESCE(v.es_poder, false)
    FROM votos v JOIN preguntas pr ON pr.id = v.pregunta_id
    WHERE pr.asamblea_id = p_asamblea_id AND v.created_at > now() - interval '12 hours'
  ),
  unicas AS (
    SELECT u.id, u.coeficiente, bool_or(x.propia) AS propia
    FROM presentes x
    JOIN unidades u ON u.id = x.unidad_id
    WHERE u.organization_id = v_org_id AND COALESCE(u.is_demo, false) = v_is_demo
    GROUP BY u.id, u.coeficiente
  ),
  s AS (
    SELECT
      (SELECT COUNT(*)::INTEGER FROM unidades u WHERE u.organization_id = v_org_id AND COALESCE(u.is_demo, false) = v_is_demo) AS total_unidades,
      (SELECT COUNT(*)::INTEGER FROM quorum_presence qp WHERE qp.asamblea_id = p_asamblea_id) AS total_participantes,
      (SELECT COUNT(*)::INTEGER FROM unicas) AS participantes_activos,
      (SELECT COUNT(*)::INTEGER FROM unicas WHERE NOT propia) AS participantes_delegados_activos,
      COALESCE((SELECT SUM(coeficiente) FROM unicas WHERE propia), 0)::NUMERIC(12, 6) AS active_coef,
      COALESCE((SELECT SUM(coeficiente) FROM unicas WHERE NOT propia), 0)::NUMERIC(12, 6) AS delegated_coef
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
$function$;

-- Quien aceptó el tratamiento de datos y está conectado cuenta como presente sin tener que votar primero.
DO $$
DECLARE
  v_def text := pg_get_functiondef('public.quorum_presence_refresh_units(uuid,text)'::regprocedure);
  v_ancla constant text := '  -- Rebuild simple para evitar drift de poderes.';
BEGIN
  IF position('consentimiento_tratamiento_datos' IN v_def) = 0 THEN
    IF position(v_ancla IN v_def) = 0 THEN
      RAISE EXCEPTION 'No se encontró la línea esperada en quorum_presence_refresh_units';
    END IF;
    EXECUTE replace(v_def, v_ancla, $x$  IF EXISTS (
    SELECT 1 FROM consentimiento_tratamiento_datos c
    JOIN asambleas a ON a.id = c.asamblea_id AND a.session_seq = c.session_seq
    WHERE c.asamblea_id = p_asamblea_id AND c.identificador = lower(trim(p_identificador))
  ) THEN
    PERFORM asegurar_quorum_para_identificador(p_asamblea_id, p_identificador);
  END IF;

$x$ || v_ancla);
  END IF;
END $$;

-- Una pregunta con votos se archiva, no se borra.
CREATE OR REPLACE FUNCTION public.proteger_pregunta_con_votos()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  IF current_user IN ('anon', 'authenticated') AND EXISTS (SELECT 1 FROM votos v WHERE v.pregunta_id = OLD.id) THEN
    RAISE EXCEPTION 'Esta pregunta ya tiene votos y no se puede borrar. Puedes archivarla.' USING ERRCODE = 'P0001';
  END IF;
  RETURN OLD;
END;
$function$;
REVOKE ALL ON FUNCTION public.proteger_pregunta_con_votos() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_proteger_pregunta_con_votos ON public.preguntas;
CREATE TRIGGER trg_proteger_pregunta_con_votos BEFORE DELETE ON public.preguntas
  FOR EACH ROW EXECUTE FUNCTION public.proteger_pregunta_con_votos();

-- Estas dos funciones devuelven solo el día. En UTC, una asamblea de las 7 p. m. aparecía con fecha del día siguiente.
ALTER FUNCTION public.validar_codigo_acceso(text) SET timezone TO 'America/Bogota';
ALTER FUNCTION public.validar_codigo_registro_poderes(text) SET timezone TO 'America/Bogota';

-- Quien registra un poder recibido desde el celular adjunta normalmente una foto.
DO $$
BEGIN
  IF to_regclass('storage.buckets') IS NOT NULL THEN
    UPDATE storage.buckets
    SET allowed_mime_types = ARRAY(SELECT DISTINCT unnest(allowed_mime_types || ARRAY['image/jpeg', 'image/png']))
    WHERE id = 'poderes-docs' AND allowed_mime_types IS NOT NULL;
  END IF;
END $$;

COMMIT;
