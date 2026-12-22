import { createServerClient, type CookieOptions } from '@supabase/ssr'
import { NextResponse, type NextRequest } from 'next/server'

export async function middleware(request: NextRequest) {
  // Si Google/Supabase redirige a la raíz con ?code= (en vez de /auth/callback/oauth), enviar al callback para intercambiar el code y llevar al dashboard
  const pathname = request.nextUrl.pathname
  const code = request.nextUrl.searchParams.get('code')
  if (pathname === '/' && code) {
    const callbackUrl = new URL('/auth/callback/oauth', request.url)
    callbackUrl.searchParams.set('code', code)
    callbackUrl.searchParams.set('next', '/dashboard')
    return NextResponse.redirect(callbackUrl)
  }

  const esProtegida = pathname.startsWith('/dashboard') || pathname.startsWith('/super-admin')
  const esLogin = pathname === '/login' || pathname === '/auth/register'
  const irALogin = () => {
    const url = new URL('/login', request.url)
    url.searchParams.set('redirect', pathname)
    return NextResponse.redirect(url)
  }

  // Sin cookie de sesión (votantes, landing) no hay nada que comprobar: evita trabajo en cada consulta de /votar.
  if (!request.cookies.getAll().some((c) => c.name.startsWith('sb-'))) {
    return esProtegida ? irALogin() : NextResponse.next()
  }

  let response = NextResponse.next({
    request: {
      headers: request.headers,
    },
  })

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        get(name: string) {
          return request.cookies.get(name)?.value
        },
        set(name: string, value: string, options: CookieOptions) {
          // 🔥 Asegurar que las cookies se setean correctamente en producción
          request.cookies.set({ name, value, ...options })
          response.cookies.set({ name, value, ...options })
        },
        remove(name: string, options: CookieOptions) {
          request.cookies.set({ name, value: '', ...options })
          response.cookies.set({ name, value: '', ...options })
        },
      },
    }
  )

  if (esProtegida || esLogin) {
    // getUser() valida el token con Supabase; getSession() solo lee la cookie, que se puede falsificar.
    const { data: { user } } = await supabase.auth.getUser()
    if (esProtegida && !user) return irALogin()
    if (esLogin && user) return NextResponse.redirect(new URL('/dashboard', request.url))
  } else {
    // API y resto: solo renovar la cookie si venció. Cada ruta API comprueba el usuario por su cuenta.
    await supabase.auth.getSession()
  }

  return response
}

export const config = {
  matcher: [
    '/', // raíz: redirigir /?code= a callback OAuth
    '/((?!_next/static|_next/image|favicon.ico|auth|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)',
  ],
}