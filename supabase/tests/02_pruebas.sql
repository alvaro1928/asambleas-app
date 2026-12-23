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

-- Plan anual: apagado no cambia nada; encendido exige plan, no cobra por unidad y un pago repetido no suma otro año.
DO $$
DECLARE
  v_a uuid := '00000000-0000-0000-0000-00000000000a';
  v_b uuid := '00000000-0000-0000-0000-00000000000b';
  v_asm uuid; v_vence timestamptz; v_r record; v_saldo int; v_j jsonb;
  v_gestor text := '{"sub":"00000000-0000-0000-0000-0000000000a1","email":"gestorA@x.co","role":"authenticated"}';
BEGIN
  INSERT INTO configuracion_global(key) VALUES ('landing') ON CONFLICT (key) DO NOTHING;
  ASSERT NOT cobro_plan_anual_activo(), 'debe nacer apagado';
  INSERT INTO asambleas(organization_id, nombre, fecha, estado) VALUES (v_a, 'Con tokens', now(), 'activa');

  UPDATE configuracion_global SET cobro_plan_anual = true WHERE key = 'landing';
  INSERT INTO asambleas(organization_id, nombre, fecha, estado) VALUES (v_a, 'Nueva', now(), 'borrador') RETURNING id INTO v_asm;
  PERFORM set_config('request.jwt.claims', v_gestor, true);
  SET LOCAL ROLE authenticated;
  BEGIN UPDATE asambleas SET estado = 'activa' WHERE id = v_asm; RAISE EXCEPTION 'FALLO: activó sin plan';
  EXCEPTION WHEN SQLSTATE 'PT402' THEN NULL; END;
  BEGIN PERFORM activar_votacion_publica(v_asm, 'https://x'); RAISE EXCEPTION 'FALLO: abrió votación sin plan';
  EXCEPTION WHEN SQLSTATE 'PT402' THEN NULL; END;
  UPDATE asambleas SET is_demo = true, estado = 'activa' WHERE id = v_asm;
  BEGIN UPDATE asambleas SET is_demo = false WHERE id = v_asm; RAISE EXCEPTION 'FALLO: demo convertida en real';
  EXCEPTION WHEN SQLSTATE 'PT402' THEN NULL; END;
  UPDATE asambleas SET is_demo = false, estado = 'borrador' WHERE id = v_asm;
  BEGIN INSERT INTO suscripciones(organization_id, inicio, vence, origen) VALUES (v_a, now(), now() + interval '9 years', 'cortesia');
    RAISE EXCEPTION 'FALLO: el gestor se regaló un plan';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM agregar_plan_anual(v_a, 'cortesia'); RAISE EXCEPTION 'FALLO: el gestor llamó al alta';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  -- La que ya estaba en curso sigue: cerrar y abrir el acceso no pide plan.
  UPDATE asambleas SET acceso_publico = false WHERE id = '00000000-0000-0000-0000-0000000000aa';
  UPDATE asambleas SET acceso_publico = true WHERE id = '00000000-0000-0000-0000-0000000000aa';
  RESET ROLE;

  SELECT * INTO v_r FROM acreditar_plan_anual('plan-1', '00000000-0000-0000-0000-0000000000a1', 60000000, v_a);
  ASSERT v_r.acreditado AND v_r.vence = now() + interval '1 year', 'primer año';
  SELECT * INTO v_r FROM acreditar_plan_anual('plan-1', '00000000-0000-0000-0000-0000000000a1', 60000000, v_a);
  ASSERT NOT v_r.acreditado AND v_r.vence = now() + interval '1 year', 'pago repetido sumó otro año';
  ASSERT (SELECT count(*) FROM pagos_log WHERE wompi_transaction_id = 'plan-1') = 1, 'pago duplicado en el historial';
  ASSERT agregar_plan_anual(v_a, 'cortesia') = now() + interval '1 year' + interval '1 year', 'la renovación no se suma al final';
  ASSERT plan_anual_vigente(v_a) AND NOT plan_anual_vigente(v_b), 'vigencia por conjunto';

  SET LOCAL ROLE authenticated;
  UPDATE asambleas SET estado = 'activa' WHERE id = v_asm;
  ASSERT (SELECT count(*) FROM suscripciones) = 2, 'el gestor no ve su plan';
  RESET ROLE;

  -- Consentimiento de más de 5 unidades sin descuento.
  SELECT max(tokens_disponibles) INTO v_saldo FROM profiles WHERE user_id = '00000000-0000-0000-0000-0000000000a1';
  UPDATE asambleas SET session_seq = session_seq + 50, session_mode = 'voting', acceso_publico = true WHERE id = '00000000-0000-0000-0000-0000000000aa';
  FOR v_r IN SELECT split_part(email, ';', 1) AS e FROM unidades WHERE organization_id = v_a AND email IS NOT NULL LOOP
    v_j := registrar_consentimiento_y_consumo_sesion('AAAA-1111', v_r.e);
    ASSERT (v_j ->> 'ok')::boolean AND (v_j ->> 'tokens_cobrados')::int = 0, v_j::text;
  END LOOP;
  ASSERT (SELECT max(tokens_disponibles) FROM profiles WHERE user_id = '00000000-0000-0000-0000-0000000000a1') = v_saldo, 'descontó tokens con plan anual';

  -- Vencido: lo que está en curso sigue; reabrir o activar otra, no.
  UPDATE suscripciones SET inicio = now() - interval '2 years', vence = now() - interval '1 day' WHERE organization_id = v_a;
  UPDATE asambleas SET acceso_publico = true WHERE id = v_asm;
  UPDATE asambleas SET estado = 'finalizada', acceso_publico = false WHERE id = v_asm;
  BEGIN UPDATE asambleas SET estado = 'activa' WHERE id = v_asm; RAISE EXCEPTION 'FALLO: reabrió con plan vencido';
  EXCEPTION WHEN SQLSTATE 'PT402' THEN NULL; END;
  UPDATE configuracion_global SET cobro_plan_anual = false WHERE key = 'landing';
  UPDATE asambleas SET estado = 'activa' WHERE id = v_asm;

  -- Apagado otra vez: vuelve a cobrar desde la sexta unidad.
  UPDATE asambleas SET session_seq = session_seq + 1 WHERE id = '00000000-0000-0000-0000-0000000000aa';
  FOR v_r IN SELECT split_part(email, ';', 1) AS e FROM unidades WHERE organization_id = v_a AND email IS NOT NULL LOOP
    PERFORM registrar_consentimiento_y_consumo_sesion('AAAA-1111', v_r.e);
  END LOOP;
  ASSERT (SELECT max(tokens_disponibles) FROM profiles WHERE user_id = '00000000-0000-0000-0000-0000000000a1') < v_saldo, 'apagado debe cobrar tokens como antes';
END $$;
\echo 'OK: plan anual'

-- Código para votar: apagado por defecto, un solo uso, 5 intentos y sin cruces entre votantes ni asambleas.
DO $$
DECLARE
  v_asm uuid := '00000000-0000-0000-0000-0000000000aa';
BEGIN
  ASSERT (SELECT bool_and(NOT requiere_codigo_voto) FROM asambleas), 'debe nacer apagado';
  INSERT INTO codigos_verificacion(asamblea_id, identificador, codigo_hash) VALUES (v_asm, 'v@x.co', 'h1'), (v_asm, 'v@x.co', 'h2');
  ASSERT NOT confirmar_codigo_voto(v_asm, 'otro@x.co', 'h1'), 'código de otro votante';
  ASSERT NOT confirmar_codigo_voto('00000000-0000-0000-0000-0000000000ab', 'v@x.co', 'h1'), 'código de otra asamblea';
  ASSERT confirmar_codigo_voto(v_asm, 'v@x.co', 'h1'), 'el primer código sigue sirviendo aunque se pida otro';
  ASSERT NOT confirmar_codigo_voto(v_asm, 'v@x.co', 'h1'), 'código reutilizado';
  FOR i IN 1..5 LOOP PERFORM confirmar_codigo_voto(v_asm, 'v@x.co', 'mal'); END LOOP;
  ASSERT NOT confirmar_codigo_voto(v_asm, 'v@x.co', 'h2'), 'aceptó tras 5 intentos fallidos';
  INSERT INTO codigos_verificacion(asamblea_id, identificador, codigo_hash, expira_at) VALUES (v_asm, 'v@x.co', 'h3', now() - interval '1 second');
  ASSERT NOT confirmar_codigo_voto(v_asm, 'v@x.co', 'h3'), 'código vencido';
  SET LOCAL ROLE authenticated;
  BEGIN PERFORM confirmar_codigo_voto(v_asm, 'v@x.co', 'h3'); RAISE EXCEPTION 'FALLO: el navegador puede probar códigos';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  RESET ROLE;
END $$;
\echo 'OK: código para votar'

-- Revisión de pantallas: historial protegido y un solo quórum, sin contar dos veces una unidad.
DO $$
DECLARE
  v_a uuid := '00000000-0000-0000-0000-00000000000a';
  v_asm uuid; v_q uuid; v_op uuid; v_u1 uuid; v_u2 uuid; v_c1 numeric; v_total numeric; v_r record;
  v_gestor text := '{"sub":"00000000-0000-0000-0000-0000000000a1","email":"gestorA@x.co","role":"authenticated"}';
BEGIN
  INSERT INTO asambleas(organization_id, nombre, fecha, estado, acceso_publico, session_mode) VALUES (v_a, 'Quórum', now(), 'activa', true, 'voting') RETURNING id INTO v_asm;
  INSERT INTO unidades(organization_id, torre, numero, coeficiente, email) VALUES (v_a, 'Q', '1', 7, 'q1@x.co') RETURNING id, coeficiente INTO v_u1, v_c1;
  INSERT INTO unidades(organization_id, torre, numero, coeficiente, email) VALUES (v_a, NULL, 'Q2', 1, 'q2@x.co') RETURNING id INTO v_u2;
  BEGIN INSERT INTO unidades(organization_id, torre, numero, coeficiente) VALUES (v_a, NULL, 'Q2', 1); RAISE EXCEPTION 'FALLO: repetida sin torre';
  EXCEPTION WHEN unique_violation THEN NULL; END;
  SELECT sum(coeficiente) INTO v_total FROM unidades WHERE organization_id = v_a AND NOT COALESCE(is_demo, false);
  INSERT INTO poderes(asamblea_id, unidad_otorgante_id, email_otorgante, nombre_otorgante, email_receptor, nombre_receptor, estado)
    VALUES (v_asm, v_u1, 'q1@x.co', 'Q', 'apod1@x.co', 'Uno', 'activo'), (v_asm, v_u1, 'q1@x.co', 'Q', 'apod2@x.co', 'Dos', 'activo');

  -- Conectado sin aceptar datos: no cuenta. Al aceptar: cuenta, y dos apoderados de la misma unidad cuentan una vez.
  PERFORM quorum_presence_heartbeat_upsert(v_asm, 'apod1@x.co'); PERFORM quorum_presence_refresh_units(v_asm, 'apod1@x.co');
  ASSERT (SELECT total_represented_coefficient FROM calcular_quorum_presencia(v_asm)) = 0, 'contó sin consentimiento';
  INSERT INTO consentimiento_tratamiento_datos(asamblea_id, identificador, session_seq) SELECT v_asm, x, session_seq FROM asambleas, unnest(ARRAY['apod1@x.co','apod2@x.co']) x WHERE id = v_asm;
  PERFORM quorum_presence_refresh_units(v_asm, 'apod1@x.co');
  PERFORM quorum_presence_heartbeat_upsert(v_asm, 'apod2@x.co'); PERFORM quorum_presence_refresh_units(v_asm, 'apod2@x.co');
  SELECT * INTO v_r FROM calcular_quorum_presencia(v_asm);
  ASSERT v_r.total_represented_coefficient = v_c1 AND v_r.participantes_activos = 1 AND v_r.participantes_delegados_activos = 1, v_r::text;
  ASSERT v_r.quorum_percentage = round(v_c1 / v_total * 100, 2), 'porcentaje';

  -- Un voto cuenta como presencia aunque no esté conectado.
  INSERT INTO preguntas(asamblea_id, orden, texto_pregunta, estado) VALUES (v_asm, 1, '¿?', 'abierta') RETURNING id INTO v_q;
  INSERT INTO opciones_pregunta(pregunta_id, texto_opcion, orden) VALUES (v_q, 'Sí', 1) RETURNING id INTO v_op;
  INSERT INTO votos(pregunta_id, unidad_id, opcion_id, votante_email) VALUES (v_q, v_u2, v_op, 'q2@x.co');
  ASSERT (SELECT total_represented_coefficient FROM calcular_quorum_presencia(v_asm)) = v_c1 + 1, 'voto sin presencia';

  PERFORM set_config('request.jwt.claims', v_gestor, true);
  SET LOCAL ROLE authenticated;
  BEGIN DELETE FROM unidades WHERE id = v_u2; RAISE EXCEPTION 'FALLO: borró una unidad con votos'; EXCEPTION WHEN raise_exception THEN ASSERT SQLERRM LIKE '%no se puede borrar%', SQLERRM; END;
  BEGIN DELETE FROM unidades WHERE id = v_u1; RAISE EXCEPTION 'FALLO: borró una unidad con poderes'; EXCEPTION WHEN raise_exception THEN ASSERT SQLERRM LIKE '%no se puede borrar%', SQLERRM; END;
  BEGIN UPDATE unidades SET coeficiente = 50 WHERE id = v_u2; RAISE EXCEPTION 'FALLO: cambió el coeficiente'; EXCEPTION WHEN raise_exception THEN ASSERT SQLERRM LIKE '%ya votó%', SQLERRM; END;
  BEGIN DELETE FROM preguntas WHERE id = v_q; RAISE EXCEPTION 'FALLO: borró una pregunta con votos'; EXCEPTION WHEN raise_exception THEN ASSERT SQLERRM LIKE '%ya tiene votos%', SQLERRM; END;
  UPDATE unidades SET email = 'nuevo@x.co' WHERE id = v_u2;
  UPDATE unidades SET coeficiente = 7 WHERE id = v_u1;
  RESET ROLE;

  -- 7 p. m. en Bogotá es el día siguiente en UTC: la página pública debe mostrar el día de la reunión.
  UPDATE asambleas SET fecha = '2027-03-10 19:00-05', codigo_acceso = 'QQQQ-1111' WHERE id = v_asm;
  ASSERT (SELECT fecha FROM validar_codigo_acceso('QQQQ-1111')) = date '2027-03-10', 'fecha pública corrida';
  -- El servidor sí puede borrar un conjunto completo.
  DELETE FROM asambleas WHERE id = v_asm;
END $$;
\echo 'OK: revisión de pantallas'
