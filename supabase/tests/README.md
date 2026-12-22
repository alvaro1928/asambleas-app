# Pruebas de base de datos

Restauran `schema/restore/public-schema.sql` en un Postgres **local**, aplican `migrations/` y comprueban permisos, quórum, votos y pagos. Nunca apuntar a producción.

```bash
PGHOST=localhost PGUSER=postgres supabase/tests/ejecutar.sh
```
