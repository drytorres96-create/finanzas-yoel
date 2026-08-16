import { createBrowserClient } from '@supabase/ssr'
import { SUPABASE_URL, SUPABASE_KEY } from '@/lib/supabase/config'

/** Cliente de navegador. Hace falta para el flujo de recuperación de contraseña:
 *  Supabase devuelve el token en el fragmento (#access_token=…), que nunca viaja
 *  al servidor, así que la sesión solo puede establecerse en el cliente. */
export function createClient() {
  return createBrowserClient(SUPABASE_URL, SUPABASE_KEY)
}
