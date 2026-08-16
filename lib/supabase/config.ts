/** Si faltan las variables de Supabase no hay nada que proteger ni que leer:
 *  el sitio muestra una pantalla de configuración pendiente en vez de
 *  reventar con un 500 en cada ruta. Sirve para que un despliegue recién
 *  hecho diga qué le falta. */
export const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL ?? ''
export const SUPABASE_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? ''
export const supabaseConfigurado = Boolean(SUPABASE_URL && SUPABASE_KEY)
