# Base de datos

| Carpeta | Qué es |
| --- | --- |
| `migrations/` | Cambios vigentes, en orden de fecha. **Todo cambio nuevo va aquí.** |
| `schema/restore/public-schema.sql` | Estructura completa de respaldo (junio de 2026). Base nueva = este archivo + `migrations/`. |
| `tests/` | Pruebas de permisos, votos, pagos y poderes sobre un Postgres local. Ver su README. |
| `historico/` | Scripts sueltos anteriores a las migraciones. **No ejecutar:** varios desactivan la seguridad. |

Antes de publicar un cambio: `PGHOST=... PGUSER=postgres supabase/tests/ejecutar.sh`.

La estructura de permisos es una sola: quien administra un conjunto (`profiles.organization_id`) ve y edita lo de
ese conjunto. Las funciones `es_miembro_org` y `es_miembro_asamblea` concentran esa regla. Votar, cobrar y firmar
poderes solo lo hace el servidor.
