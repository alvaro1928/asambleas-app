# Actualización de diciembre de 2026: cómo desplegarla

El código nuevo depende de la migración y la migración deja sin votar a la versión anterior. Hacer los pasos seguidos y sin asambleas en curso.

1. **Restaurar la base** desde el panel de Supabase (pausada: hay 90 días; después solo se puede descargar el respaldo).
2. **Respaldar los datos** antes de tocar nada.
3. **Ejecutar la migración** `supabase/migrations/20261222000000_seguridad_y_correcciones.sql` en el SQL Editor. Es transaccional y repetible.
4. **Vercel → Node.js 22** o superior, y publicar esta rama.
5. **Rotar** la clave `service_role` y revisar en Supabase si hay cuentas, saldos o super admins que no reconozcas: la versión anterior permitía entrar al panel con una cookie falsificada.
6. **Probar** en una asamblea demo: votar con correo y con teléfono, cerrar la pregunta y generar el acta.

Si la base ya no se puede restaurar: proyecto nuevo → `supabase/schema/restore/public-schema.sql` → migraciones → importar los datos del respaldo → cambiar las variables de entorno.

No ejecutar los scripts sueltos de `supabase/*.sql`: son histórico y varios (`DESHABILITAR-RLS-*`, `fix-rls-policies`, `simple-rls-policies`) deshacen esta protección.

## Actas ya emitidas

El cálculo anterior de quórum contaba una sola vez las unidades con el mismo coeficiente, y el acta podía evaluar la aprobación con una opción distinta de «A favor». Conviene volver a generar y comparar las actas emitidas con la versión anterior.
