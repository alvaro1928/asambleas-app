insert into auth.users(id,email) values
('00000000-0000-0000-0000-0000000000a1','gestorA@x.co'),('00000000-0000-0000-0000-0000000000b1','gestorB@x.co');
insert into organizations(id,name,slug) values ('00000000-0000-0000-0000-00000000000a','Conj A','a'),('00000000-0000-0000-0000-00000000000b','Conj B','b');
insert into profiles(user_id,email,organization_id,role,tokens_disponibles) values
('00000000-0000-0000-0000-0000000000a1','gestorA@x.co','00000000-0000-0000-0000-00000000000a','owner',100),
('00000000-0000-0000-0000-0000000000b1','gestorB@x.co','00000000-0000-0000-0000-00000000000b','owner',0);
insert into asambleas(id,organization_id,nombre,fecha,estado,codigo_acceso,acceso_publico,session_mode,token_delegado) values
('00000000-0000-0000-0000-0000000000aa','00000000-0000-0000-0000-00000000000a','Asm A',now(),'activa','AAAA-1111',true,'voting','00000000-0000-0000-0000-00000000dddd');
insert into unidades(id,organization_id,torre,numero,coeficiente,email,telefono)
select ('00000000-0000-0000-0000-0000000001'||lpad(i::text,2,'0'))::uuid,'00000000-0000-0000-0000-00000000000a','1',i::text,10,
 case i when 2 then 'dos@x.co; dos.bis@x.co' when 3 then null else 'u'||i||'@x.co' end, case i when 3 then '+57 300 111 2233' end from generate_series(1,10) i;
insert into preguntas(id,asamblea_id,texto_pregunta,estado) values ('00000000-0000-0000-0000-000000000901','00000000-0000-0000-0000-0000000000aa','P1','abierta'),('00000000-0000-0000-0000-000000000902','00000000-0000-0000-0000-0000000000aa','P2','abierta');
insert into opciones_pregunta(id,pregunta_id,texto_opcion,orden) values
('00000000-0000-0000-0000-000000000911','00000000-0000-0000-0000-000000000901','A favor',1),('00000000-0000-0000-0000-000000000912','00000000-0000-0000-0000-000000000901','En contra',2),('00000000-0000-0000-0000-000000000921','00000000-0000-0000-0000-000000000902','Sí',1);
