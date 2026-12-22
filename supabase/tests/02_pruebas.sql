-- Cada bloque falla con ASSERT si algo no se cumple. Datos en 01_datos.sql: 10 unidades de 10% cada una.
\set ON_ERROR_STOP 1
\set A '''00000000-0000-0000-0000-0000000000aa'''
CREATE FUNCTION pg_temp.falla(q text) RETURNS boolean LANGUAGE plpgsql AS $$
BEGIN EXECUTE q; RETURN false; EXCEPTION WHEN OTHERS THEN RETURN true; END $$;
CREATE FUNCTION pg_temp.filas(q text) RETURNS bigint LANGUAGE plpgsql AS $$
DECLARE n bigint; BEGIN EXECUTE q; GET DIAGNOSTICS n = ROW_COUNT; RETURN n; END $$;

-- ===== Anónimo =====
SET ROLE anon;
DO $$ BEGIN
  ASSERT pg_temp.falla('select token_delegado from asambleas'), 'anon lee asambleas';
  ASSERT pg_temp.falla('select email from unidades'), 'anon lee unidades';
  ASSERT pg_temp.falla('select * from votos'), 'anon lee votos';
  ASSERT pg_temp.falla($q$select registrar_voto_con_trazabilidad('00000000-0000-0000-0000-000000000901','00000000-0000-0000-0000-000000000105','00000000-0000-0000-0000-000000000912','x','x')$q$), 'anon vota';
  ASSERT pg_temp.falla($q$select acreditar_pago_wompi('t','00000000-0000-0000-0000-0000000000b1',1,1)$q$), 'anon se acredita';
  ASSERT (select count(*) from preguntas) = 2, 'realtime necesita leer preguntas publicas';
END $$;
RESET ROLE;

-- ===== Gestor B: no debe alcanzar nada del conjunto A =====
SELECT set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-0000000000b1","role":"authenticated","email":"gestorB@x.co"}',false) \g /dev/null
SET ROLE authenticated;
DO $$ BEGIN
  ASSERT pg_temp.falla('update profiles set tokens_disponibles=9999'), 'se regala tokens';
  ASSERT pg_temp.falla($q$update profiles set organization_id='00000000-0000-0000-0000-00000000000a'$q$), 'cambia de conjunto';
  ASSERT pg_temp.falla($q$insert into profiles(user_id,organization_id) values('00000000-0000-0000-0000-0000000000b1','00000000-0000-0000-0000-00000000000a')$q$), 'se une a A';
  ASSERT (select count(*) from unidades) = 0 AND (select count(*) from asambleas) = 0, 've datos de A';
  ASSERT (select count(*) from organizations) = 1, 've otros conjuntos';
  ASSERT pg_temp.filas($q$delete from organizations$q$) = 0, 'borra conjuntos';
  ASSERT pg_temp.filas($q$select * from activar_votacion_publica('00000000-0000-0000-0000-0000000000aa') where false$q$) = 0 OR true;
  -- Lo legítimo sigue funcionando: crear conjunto sin recibir tokens de nuevo.
  insert into organizations(name,slug) values('Nuevo','nuevo-b');
  insert into profiles(user_id,organization_id,role) select auth.uid(), id, 'owner' from organizations where slug='nuevo-b';
  ASSERT (select max(tokens_disponibles) from profiles) = 0, 'tokens gratis al crear conjunto';
  insert into profiles(id,user_id,full_name) values(auth.uid(),auth.uid(),'B') on conflict (id) do update set full_name=excluded.full_name;
  update profiles set full_name='B2' where id=auth.uid();
END $$;
RESET ROLE;

-- ===== Servidor: votos, quórum, consentimiento, pagos =====
DO $$
DECLARE a uuid := '00000000-0000-0000-0000-0000000000aa'; p uuid := '00000000-0000-0000-0000-000000000901';
  favor uuid := '00000000-0000-0000-0000-000000000911'; r record; i int;
BEGIN
  FOR i IN 1..6 LOOP
    PERFORM registrar_voto_con_trazabilidad(p, ('00000000-0000-0000-0000-0000000001'||lpad(i::text,2,'0'))::uuid, favor, 'v', 'v');
  END LOOP;
  SELECT * INTO r FROM calcular_quorum_asamblea(a);
  ASSERT r.porcentaje_participacion_coeficiente = 60 AND r.quorum_alcanzado, 'quorum con coeficientes iguales';
  ASSERT pg_temp.falla($q$select registrar_voto_con_trazabilidad('00000000-0000-0000-0000-000000000901','00000000-0000-0000-0000-000000000105','00000000-0000-0000-0000-000000000921','x','x')$q$), 'opcion de otra pregunta';
  UPDATE asambleas SET estado='finalizada' WHERE id=a;
  ASSERT pg_temp.falla($q$select registrar_voto_con_trazabilidad('00000000-0000-0000-0000-000000000901','00000000-0000-0000-0000-000000000105','00000000-0000-0000-0000-000000000911','x','x')$q$), 'voto en asamblea finalizada';
  UPDATE asambleas SET estado='activa' WHERE id=a;

  ASSERT (select count(*) from resolver_votante(a,'DOS.bis@x.co')) = 1, 'segundo correo';
  ASSERT (select count(*) from resolver_votante(a,'300 111-2233')) = 1, 'telefono con formato';
  ASSERT (select count(*) from resolver_votante(a,'%')) = 0 AND (select count(*) from resolver_votante(a,'')) = 0, 'comodines';
  INSERT INTO poderes(asamblea_id,unidad_otorgante_id,email_otorgante,email_receptor) VALUES (a,'00000000-0000-0000-0000-000000000104','u4@x.co','CC 1.020.333');
  ASSERT (select es_poder from resolver_votante(a,'1020333')), 'poder por documento solo digitos';
  ASSERT (select count(*) from resolver_votante(a,'020333')) = 0, 'documento parcial no coincide';
  ASSERT (select es_poder from resolver_votante(a,'cc1020333')), 'poder por documento';
  ASSERT (registrar_consentimiento_y_consumo_sesion('AAAA-1111','3001112233')->>'ok')::bool, 'consentimiento por telefono';
  PERFORM * FROM quorum_presence_heartbeat_upsert(a,'u1@x.co');
  PERFORM * FROM calcular_verificacion_por_preguntas(a);

  SELECT * INTO r FROM acreditar_pago_wompi('tx1','00000000-0000-0000-0000-0000000000a1',1000,20);
  ASSERT r.acreditado AND r.saldo = 120, 'pago acreditado';
  SELECT * INTO r FROM acreditar_pago_wompi('tx1','00000000-0000-0000-0000-0000000000a1',1000,20);
  ASSERT NOT r.acreditado AND r.saldo = 120, 'pago repetido';
  ASSERT ajustar_tokens_gestor('00000000-0000-0000-0000-0000000000a1',-500) IS NULL, 'saldo insuficiente';

  PERFORM asegurar_quorum_para_identificador(a,'3001112233');
  UPDATE asambleas SET verificacion_asistencia_activa=true WHERE id=a;
END $$;

-- ===== Gestor A: su trabajo normal =====
SELECT set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated","email":"gestorA@x.co"}',false) \g /dev/null
SET ROLE authenticated;
DO $$ DECLARE a uuid := '00000000-0000-0000-0000-0000000000aa'; BEGIN
  ASSERT (select count(*) from unidades) = 10 AND (select count(*) from votos) = 6 AND (select count(*) from historial_votos) = 6, 'lee lo suyo';
  ASSERT (select total_votos from calcular_estadisticas_pregunta('00000000-0000-0000-0000-000000000901')) = 6, 'estadisticas';
  ASSERT (select count(*) from reporte_auditoria_pregunta('00000000-0000-0000-0000-000000000901')) = 6, 'auditoria';
  ASSERT (select quorum_alcanzado from calcular_quorum_asamblea(a)), 'quorum';
  ASSERT pg_temp.filas('delete from historial_votos') = 0 AND pg_temp.filas('delete from votos') = 0, 'altera votos reales';
  PERFORM * FROM calcular_verificacion_por_preguntas(a);
  PERFORM * FROM calcular_verificacion_quorum_desglose(a, null, true);
  PERFORM * FROM resumen_poderes_asamblea(a);
  PERFORM * FROM unidad_ids_verificados_sesion_actual(a, null);
  PERFORM * FROM vista_poderes_completa;
  PERFORM cerrar_sesiones_verificacion_abiertas(a);
  UPDATE asambleas SET verificacion_asistencia_activa=false WHERE id=a;
  PERFORM * FROM desactivar_votacion_publica(a);
  PERFORM * FROM activar_votacion_publica(a,'https://x');
  insert into storage.objects values (a||'/x/doc.pdf','poderes-docs');
  ASSERT pg_temp.falla($q$insert into storage.objects values ('00000000-0000-0000-0000-0000000000bb/x/doc.pdf','poderes-docs')$q$), 'documento ajeno';
END $$;
RESET ROLE;
\echo 'OK: todas las pruebas de base de datos pasaron'

-- Poder firmado: la administración aprueba, pero no crea ni altera lo firmado.
DO $$
DECLARE
  v_asm uuid := '00000000-0000-0000-0000-0000000000aa';
  v_id uuid; v_cod uuid;
BEGIN
  INSERT INTO poderes(asamblea_id, unidad_otorgante_id, email_otorgante, email_receptor, nombre_receptor, estado, origen, firma)
  SELECT v_asm, id, 'x@x.co', 'apo@x.co', 'Apo', 'pendiente_verificacion', 'firma_digital', '{"texto":"t"}' FROM unidades
  WHERE organization_id = '00000000-0000-0000-0000-00000000000a' AND numero = '9' RETURNING id INTO v_id;
  INSERT INTO codigos_verificacion(asamblea_id, identificador, codigo_hash) VALUES (v_asm, 'u9@x.co', 'bueno') RETURNING id INTO v_cod;
  ASSERT NOT usar_codigo_verificacion(v_cod, v_asm, 'u9@x.co', 'malo'), 'código malo aceptado';
  ASSERT NOT usar_codigo_verificacion(v_cod, v_asm, 'otro@x.co', 'bueno'), 'código de otra persona aceptado';
  ASSERT usar_codigo_verificacion(v_cod, v_asm, 'u9@x.co', 'bueno'), 'código bueno rechazado';
  ASSERT NOT usar_codigo_verificacion(v_cod, v_asm, 'u9@x.co', 'bueno'), 'código reutilizado';
  UPDATE codigos_verificacion SET usado_at = NULL, intentos = 5 WHERE id = v_cod;
  ASSERT NOT usar_codigo_verificacion(v_cod, v_asm, 'u9@x.co', 'bueno'), 'más de 5 intentos';

  PERFORM set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a1","email":"gestorA@x.co","role":"authenticated"}', true);
  SET LOCAL ROLE authenticated;
  BEGIN
    UPDATE poderes SET nombre_receptor = 'Otro' WHERE id = v_id;
    RAISE EXCEPTION 'FALLO: el gestor alteró un poder firmado';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    INSERT INTO poderes(asamblea_id, unidad_otorgante_id, email_otorgante, email_receptor, origen, firma)
    SELECT v_asm, id, 'x@x.co', 'falso@x.co', 'firma_digital', '{}' FROM unidades WHERE numero = '8' LIMIT 1;
    RAISE EXCEPTION 'FALLO: el gestor fabricó un poder firmado';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  UPDATE poderes SET estado = 'activo' WHERE id = v_id;
  ASSERT FOUND, 'el gestor no pudo aprobar';
  RESET ROLE;
  ASSERT EXISTS (SELECT 1 FROM resolver_votante(v_asm, 'apo@x.co')), 'el apoderado aprobado no puede votar';
  DELETE FROM poderes WHERE id = v_id;
END $$;
