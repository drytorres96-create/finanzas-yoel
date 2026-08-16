import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'

export const runtime = 'nodejs'

type Linea = {
  posted_at?: string
  amount?: number
  direction?: string
  merchant?: string
  raw_description?: string
  account_mask?: string | null
}

/**
 * Escribe lo que Yoel confirmó del borrador. Todo lo que entra por aquí
 * queda marcado como provisional: la ronda automática lo funde después con
 * lo que traiga Era, en vez de duplicarlo.
 */
export async function POST(req: Request) {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'no autenticado' }, { status: 401 })

  const cuerpo = (await req.json()) as {
    doc_ref?: string
    clase?: string
    transacciones?: Linea[]
    statement?: Record<string, unknown>
    reporte_credito?: Record<string, unknown>
  }

  const doc_ref = String(cuerpo.doc_ref ?? '').slice(0, 12)
  if (!doc_ref) return NextResponse.json({ error: 'falta doc_ref' }, { status: 400 })

  const hecho: Record<string, unknown> = {}

  // ── Transacciones ──
  const lineas = Array.isArray(cuerpo.transacciones) ? cuerpo.transacciones.slice(0, 200) : []
  if (lineas.length > 0) {
    const limpias = lineas
      .filter((l) => l.posted_at && typeof l.amount === 'number' && l.amount !== 0)
      .map((l) => ({
        posted_at: String(l.posted_at),
        amount: Math.abs(Number(l.amount)),
        direction: l.direction === 'credit' ? 'credit' : 'debit',
        merchant: l.merchant ? String(l.merchant).slice(0, 120) : null,
        raw_description: String(l.raw_description ?? l.merchant ?? 'documento').slice(0, 300),
        account_mask: l.account_mask ? String(l.account_mask).slice(0, 8) : null,
      }))

    const { data, error } = await supabase.rpc('ingest_documento_transacciones', {
      p_owner: user.id,
      p_doc_ref: doc_ref,
      p_payload: limpias,
    })
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    hecho.transacciones = Array.isArray(data) ? data[0] : data

    // Que las reglas ya existentes las clasifiquen igual que a las de Era.
    await supabase.rpc('clasificar_transacciones', { p_owner: user.id })
    // Y si Era ya había traído alguna, se funden en vez de duplicarse.
    const { data: rec } = await supabase.rpc('reconciliar_provisionales', { p_owner: user.id })
    hecho.reconciliacion = Array.isArray(rec) ? rec[0] : rec
  }

  // ── Datos de ciclo de una tarjeta ──
  if (cuerpo.statement && cuerpo.statement.account_mask) {
    const { data, error } = await supabase.rpc('ingest_statement', {
      p_owner: user.id,
      p_payload: cuerpo.statement,
    })
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    hecho.statement = Array.isArray(data) ? data[0] : data
  }

  // ── Tradelines de un reporte de crédito ──
  if (cuerpo.reporte_credito && Array.isArray(cuerpo.reporte_credito.lineas)) {
    const { data, error } = await supabase.rpc('ingest_reporte_credito', {
      p_owner: user.id,
      p_payload: cuerpo.reporte_credito,
    })
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    hecho.reporte_credito = Array.isArray(data) ? data[0] : data
  }

  if (Object.keys(hecho).length === 0) {
    return NextResponse.json({ error: 'no había nada que guardar en el borrador' }, { status: 400 })
  }

  return NextResponse.json({ ok: true, hecho })
}
