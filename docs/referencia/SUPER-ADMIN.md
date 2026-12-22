# Super Administración (`/super-admin`)

Página restringida para gestionar conjuntos (cuentas), planes, tokens por cuenta y ajustes globales (landing, color, WhatsApp).

---

## Seguridad

- Solo puede acceder el usuario cuyo **email** coincida con **`NEXT_PUBLIC_ADMIN_EMAIL`** (página) o **`SUPER_ADMIN_EMAIL`** (API). Configura al menos `NEXT_PUBLIC_ADMIN_EMAIL` en `.env.local` para entrar a `/super-admin`; si la API usa `SUPER_ADMIN_EMAIL`, pon el mismo correo en ambas.
- Si no hay sesión o el email no es el configurado, se redirige a `/login`.
- En código se usa **`isSuperAdmin(email)`** de `@/lib/super-admin`.
- Para acceso total a todas las tablas desde Supabase (RLS) sin depender de `organization_id`, ejecuta `supabase/historico/ROL-SUPER-ADMIN.sql` y actualiza el correo en la tabla `app_config`.

---

## Configuración (variables de entorno)

En `.env.local` (o en Vercel):

```env
NEXT_PUBLIC_ADMIN_EMAIL=tu_correo@ejemplo.com
SUPER_ADMIN_EMAIL=tu_correo@ejemplo.com
SUPABASE_SERVICE_ROLE_KEY=eyJ...
```

- **SUPER_ADMIN_EMAIL:** Mismo email con el que inicias sesión; necesario para las APIs de super-admin.
- **SUPABASE_SERVICE_ROLE_KEY:** Supabase → Project Settings → API → service_role. No exponer en el cliente.

---

## Funcionalidad

### Gestión de Super Admins (`/super-admin/superadmins`)

- Nueva opción de menú para gestionar múltiples super admins.
- **El super admin principal** sigue siendo el correo definido en `SUPER_ADMIN_EMAIL` / `NEXT_PUBLIC_ADMIN_EMAIL` (Vercel).
- Desde esa cuenta principal puedes:
  - Agregar super admins adicionales.
  - Editar nombre.
  - Activar/desactivar acceso.
  - Eliminar cuentas adicionales.
- Los super admins adicionales pueden acceder al panel según su estado activo.

### Tabla de conjuntos (cuentas)

- Lista todos los conjuntos con: nombre, plan actual (free/pro/pilot), **tokens de la cuenta** (editable por fila).
- **Tokens por cuenta:** son de la cuenta (conjunto); se van descontando al usar funcionalidades (crear/activar asambleas). El super admin puede ajustar el saldo por fila y pulsar **Aplicar**.
- Por cada fila: elegir plan (free/pro/pilot) y **Aplicar**; atajo **Pro 1 año** para asignar Pro con vigencia 1 año.
- **Activar Cortesía:** pone el plan en `pro` manualmente (sin pasarela).
- **Exportar** lista en CSV.
- Filtros por nombre y por plan.
- **Soporte de asambleas (sin mezclar con las propias):** en `Dashboard > Asambleas` aparece la pestaña **Soporte (Super Admin)** para ver asambleas de otros conjuntos en una vista separada y abrirlas para apoyo operativo.
- En esa pestaña puedes filtrar por **conjunto**, **estado** y búsqueda por nombre (asamblea o conjunto).

### Tabla de planes

- Edición por plan (Gratis, Piloto, Pro):
  - **Nombre**
  - **Precio por asamblea (COP)** — usado para compra de tokens y para mostrar en dashboard/landing.
  - **Tokens iniciales** — cuántos tokens tiene la cuenta al tener ese plan (Gratis: 2, Piloto: 10, Pro: ilimitado = null).
  - **Vigencia (meses)** — duración al asignar el plan (Gratis: —, Piloto: 3, Pro: 12).
  - **Max preguntas por asamblea**
  - **Incluye acta detallada**
- Botón **Guardar** por plan.

### Ajustes (`/super-admin/ajustes`)

Configuran la fila **`configuracion_global`** con `key = 'landing'` (API `GET/PATCH /api/super-admin/configuracion-landing`), además de SMTP en su API dedicada.

**Landing (página pública `/` y marca):**

- **Título y subtítulo** — textos hero de la landing.
- **Color principal (hex)** — marca y acentos en landing y UI.
- **WhatsApp de contacto** — botones CTA; vacío = no mostrar.
- **Precio por token (COP)** y **bono de bienvenida (tokens)** — referencia para compras y onboarding.
- **Texto hero precio** / **Texto ahorro** — copy comercial editable (bloque de precios/valor).
- **Texto del botón CTA WhatsApp** — por defecto «Contactanos» si se deja vacío.
- **Certificación blockchain del acta (OpenTimestamps)** — interruptor global: si está activo, al **finalizar** una asamblea se puede generar el certificado `.ots` (Bitcoin/OpenTimestamps); no sustituye la configuración por asamblea en la app de gestión, pero define la política mostrada en producto.

**Correo (SMTP)** — misma pestaña o flujo asociado: host, puerto, usuario, contraseña y remitente para envío del enlace de votación. Tiene prioridad sobre variables de entorno. Script: `CONFIGURACION-SMTP-SUPER-ADMIN.sql`.

La URL de Plan Pro y planes se leen de la tabla **planes** y de esta configuración; no se definen con variables de entorno para precio/WhatsApp/color.

### WhatsApp (Meta API) (`/super-admin/whatsapp`)

- **Token de acceso** — Token de la app de Meta for Developers (Graph API).
- **Phone Number ID** — ID del número de WhatsApp Business en Meta.
- **Nombre de la plantilla** — Nombre exacto de la plantilla aprobada por Meta (variables: {{1}} nombre, {{2}} conjunto, {{3}} título asamblea, {{4}} fecha, {{5}} link).
- **Tokens por mensaje** — Tokens que se descuentan por cada mensaje WhatsApp enviado. Meta cobra ~USD 0,025–0,14 por mensaje tipo marketing según país; se recomienda fijar este valor para que (tokens por mensaje × precio por token en COP) cubra ese costo. Requiere ejecutar `CONFIGURACION-WHATSAPP-Y-TOKENS-POR-MENSAJE.sql`.

### Carga masiva piloto

- Subida de CSV con columna `organization_id` o `nombre`.
- Cada fila se asigna como plan **Piloto** con vigencia y tokens según el plan Piloto configurado en la tabla de planes.

---

## Rutas API

| Método | Ruta | Uso |
|--------|------|-----|
| GET | `/api/super-admin/conjuntos` | Lista todos los conjuntos (plan, tokens_disponibles, etc.). Solo super admin. |
| PATCH | `/api/super-admin/conjuntos` | Body: `{ id, plan_type?, tokens_disponibles? }`. Actualiza plan y/o tokens de la cuenta. |
| GET | `/api/super-admin/planes` | Lista planes (nombre, precio_por_asamblea_cop, tokens_iniciales, vigencia_meses, límites). |
| PATCH | `/api/super-admin/planes` | Body: `{ key, nombre?, precio_por_asamblea_cop?, tokens_iniciales?, vigencia_meses?, max_preguntas_por_asamblea?, incluye_acta_detallada? }`. Actualiza un plan. |
| GET | `/api/super-admin/configuracion-landing` | Color principal y WhatsApp (para Ajustes). |
| PATCH | `/api/super-admin/configuracion-landing` | Body: `{ titulo?, subtitulo?, color_principal_hex?, whatsapp_number?, precio_por_token_cop?, bono_bienvenida_tokens?, texto_hero_precio?, texto_ahorro?, cta_whatsapp_text?, acta_blockchain_ots_enabled? }`. Guarda ajustes de landing. |
| GET | `/api/super-admin/configuracion-smtp` | Configuración SMTP para correo (Super Admin). |
| PATCH | `/api/super-admin/configuracion-smtp` | Body: `{ host?, port?, secure?, user?, pass?, from_address? }`. Guarda SMTP. |
| GET | `/api/super-admin/configuracion-whatsapp` | Configuración WhatsApp Meta (token, phone_number_id, template_name, tokens_por_mensaje_whatsapp). |
| PATCH | `/api/super-admin/configuracion-whatsapp` | Body: `{ access_token?, phone_number_id?, template_name?, tokens_por_mensaje_whatsapp? }`. Guarda WhatsApp. |
| GET | `/api/super-admin/asambleas-disponibles` | Lista asambleas de todos los conjuntos para la pestaña de soporte en Dashboard > Asambleas. |
| GET/POST/PATCH/DELETE | `/api/super-admin/super-admins` | Gestión de super admins adicionales (solo administrada por el super admin principal). |
| POST | `/api/super-admin/carga-masiva-piloto` | Body: CSV o JSON con organization_id/nombre. Asigna plan Piloto a las cuentas indicadas. |
| GET | `/api/planes` | Público: datos de planes para precios en dashboard/landing. |

---

## Base de datos

- **organizations:** `plan_type`, `plan_active_until`, `tokens_disponibles` (tokens de la cuenta). Scripts: `AGREGAR-SUSCRIPCIONES-ORGANIZATIONS.sql`, `PRECIO-POR-ASAMBLEA-Y-TOKENS.sql` (tokens_disponibles), `TOKENS-CONJUNTOS.sql`.
- **planes:** `precio_por_asamblea_cop`, `tokens_iniciales`, `vigencia_meses`, `max_preguntas_por_asamblea`, `incluye_acta_detallada`. Scripts: `PLANES-TABLA-Y-SEED.sql`, `AGREGAR-LIMITES-PLANES.sql`, `AGREGAR-TOKENS-INICIALES-PLANES.sql`, `AGREGAR-VIGENCIA-PLANES.sql`.
- **app_config** (o tabla de configuración global): color principal, WhatsApp. Scripts: `CONFIGURACION-GLOBAL-LANDING.sql`, `AGREGAR-COLOR-PRINCIPAL-CONFIG.sql`.
- **super_admin_accounts:** super admins adicionales gestionables desde panel. Script: `CONFIGURAR-SUPER-ADMINS-MULTIPLES.sql`.

### Acceso total del super admin (RLS)

Ejecuta `supabase/historico/ROL-SUPER-ADMIN.sql` y luego:

```sql
UPDATE app_config SET value = 'tu@correo.com' WHERE key = 'super_admin_email';
```

Usa el mismo correo que `SUPER_ADMIN_EMAIL` en `.env`.
