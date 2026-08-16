import { createServerClient } from '@supabase/ssr'
import { NextResponse, type NextRequest } from 'next/server'
import { SUPABASE_URL, SUPABASE_KEY, supabaseConfigurado } from '@/lib/supabase/config'

export async function updateSession(request: NextRequest) {
  // Modo fixture (solo desarrollo local, con FIXTURE=1): no hay red hacia Supabase,
  // así que tampoco hay sesión que validar. Nunca se cumple en producción.
  if (process.env.NEXT_PUBLIC_FIXTURE === '1' && !process.env.VERCEL) {
    return NextResponse.next({ request })
  }

  // Sin variables de Supabase no hay datos ni sesión: la página explica qué falta.
  if (!supabaseConfigurado) return NextResponse.next({ request })

  let supabaseResponse = NextResponse.next({ request })

  const supabase = createServerClient(
    SUPABASE_URL,
    SUPABASE_KEY,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll()
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) =>
            request.cookies.set(name, value)
          )
          supabaseResponse = NextResponse.next({ request })
          cookiesToSet.forEach(({ name, value, options }) =>
            supabaseResponse.cookies.set(name, value, options)
          )
        },
      },
    }
  )

  // No meter lógica entre createServerClient y getUser: getUser() revalida el token
  // contra el servidor de Auth. Sin esta llamada la sesión no se refresca.
  const {
    data: { user },
  } = await supabase.auth.getUser()

  const ruta = request.nextUrl.pathname
  const isLogin = ruta.startsWith('/login')

  // La recuperación de contraseña llega con el token en el fragmento (#access_token),
  // que el navegador NO envía al servidor: aquí no hay sesión que ver todavía.
  // Si esta ruta se redirigiera a /login, el token se perdería y el enlace nunca
  // serviría para nada.
  if (ruta.startsWith('/auth/clave')) return supabaseResponse

  // Son sus finanzas: nada es público. Sin sesión, todo redirige a /login.
  if (!user && !isLogin) {
    const url = request.nextUrl.clone()
    url.pathname = '/login'
    return NextResponse.redirect(url)
  }

  if (user && isLogin) {
    const url = request.nextUrl.clone()
    url.pathname = '/'
    return NextResponse.redirect(url)
  }

  return supabaseResponse
}
