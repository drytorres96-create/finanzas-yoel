import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { ejecutarAccion } from '@/lib/agente/acciones'

export const runtime = 'nodejs'

/**
 * El único camino por el que una propuesta del agente toca la base.
 * Llega aquí después del toque de confirmación de Yoel, se revalida
 * contra la lista cerrada de acciones, y se ejecuta bajo su RLS.
 */
export async function POST(req: Request) {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'no autenticado' }, { status: 401 })

  const cuerpo = (await req.json()) as { accion?: unknown; params?: unknown }
  const accion = typeof cuerpo.accion === 'string' ? cuerpo.accion : ''
  const params =
    cuerpo.params && typeof cuerpo.params === 'object'
      ? (cuerpo.params as Record<string, unknown>)
      : {}

  try {
    const r = await ejecutarAccion(accion, params, supabase, user.id)

    await supabase.from('agent_log').insert({
      owner_id: user.id,
      rol: 'agente',
      contenido: r.hecho,
      herramientas: [{ herramienta: 'ejecutar:' + accion, args: params }],
    })

    return NextResponse.json({ ok: true, hecho: r.hecho })
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : 'no se pudo ejecutar' },
      { status: 400 }
    )
  }
}
