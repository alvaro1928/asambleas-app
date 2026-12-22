/** Ruta interna segura para redirigir tras el login. Rechaza `//otro.com`, `/\\otro.com` y URLs absolutas. */
export function safeInternalPath(path: string | null | undefined, fallback = '/dashboard'): string {
  if (!path || !path.startsWith('/') || /^\/[/\\]/.test(path) || /[\u0000-\u001f]/.test(path)) return fallback
  return path
}
