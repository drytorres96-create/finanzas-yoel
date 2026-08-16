'use server'

import { revalidatePath } from 'next/cache'
import { createClient } from '@/lib/supabase/server'

/** Edición manual de la meta, sin pasar por el agente. Mismo destino: ajustes. */
export async function actualizarMeta(formData: FormData) {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return

  const v = Number(formData.get('objetivo'))
  if (!Number.isFinite(v) || v < 0 || v > 1_000_000) return

  await supabase.from('ajustes').upsert(
    {
      owner_id: user.id,
      clave: 'meta_objetivo',
      valor: Math.round(v * 100) / 100,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'owner_id,clave' }
  )

  revalidatePath('/dinero')
  revalidatePath('/')
}
