import { NextResponse } from 'next/server'
import Anthropic from '@anthropic-ai/sdk'
import { createClient } from '@/lib/supabase/server'
import {
  MODELO_POR_DEFECTO,
  SISTEMA,
  construirMensaje,
  leerRespuesta,
  type Prediccion,
  type ReglaCtx,
} from '@/lib/prediccion'

export const runtime = 'nodejs'

// Mismo candado que en lib/data.ts, declarado aquí para no arrastrar
// el módulo de datos entero dentro del handler.
const fixtureActivo = process.env.NEXT_PUBLIC_FIXTURE === '1' && !process.env.VERCEL

export async function POST(req: Request) {
  // Modo fixture (solo local): sin red hacia Supabase ni hacia Anthropic.
  if (fixtureActivo) {
    const { transaction_id } = await req.json()
    const f = (await import('@/lib/fixture.json')).default as unknown as {
      cola: { transaction_id: string; type: string; subtype: string | null; rationale: string | null }[]
    }
    const item = f.cola.find((c) => c.transaction_id === transaction_id)
    return NextResponse.json({
      etiqueta: item ? (item.subtype ? `${item.type} / ${item.subtype}` : item.type) : 'desconocido',
      porque: item?.rationale ?? 'Sin regla que la respalde.',
      fuente: 'reglas',
    } satisfies Prediccion)
  }

  // La ruta va detrás de auth igual que el resto: sin sesión no se responde.
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) {
    return NextResponse.json({ error: 'no autenticado' }, { status: 401 })
  }

  const { transaction_id } = await req.json()
  if (typeof transaction_id !== 'string') {
    return NextResponse.json({ error: 'transaction_id requerido' }, { status: 400 })
  }

  // Se relee del servidor: no se confía en lo que mande el cliente.
  const { data: fila } = await supabase
    .from('classifications')
    .select(
      'type, subtype, counterparty, rationale, transactions!inner(posted_at, amount, direction, raw_description)'
    )
    .eq('transaction_id', transaction_id)
    .maybeSingle()

  if (!fila) return NextResponse.json({ error: 'no encontrada' }, { status: 404 })

  const t = fila.transactions as unknown as {
    posted_at: string
    amount: number
    direction: string
    raw_description: string
  }

  // Respaldo: lo que ya dedujo la regla. Nunca se devuelve vacío.
  const respaldo: Prediccion = {
    etiqueta: fila.subtype ? `${fila.type} / ${fila.subtype}` : fila.type,
    porque: fila.rationale ?? 'Sin regla que la respalde.',
    fuente: 'reglas',
  }

  if (!process.env.ANTHROPIC_API_KEY) return NextResponse.json(respaldo)

  // Las reglas vigentes son el contexto: el modelo predice DENTRO de ellas,
  // no desde cero. Y los cheques, porque el timing decide media clasificación.
  const [{ data: reglas }, { data: pagos }] = await Promise.all([
    supabase
      .from('rules')
      .select(
        'name, description, counterparty_pattern, direction, amount_min, amount_max, timing, result_type, result_subtype, notes'
      )
      .eq('active', true)
      .order('priority'),
    supabase
      .from('transactions')
      .select('posted_at')
      .ilike('raw_description', '%YANUVIA%')
      .eq('direction', 'credit')
      .order('posted_at', { ascending: false })
      .limit(8),
  ])

  const cheques = (pagos ?? []).map((p) => String(p.posted_at)).reverse()
  const modelo = process.env.ANTHROPIC_MODEL ?? MODELO_POR_DEFECTO

  try {
    const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY })

    const msg = await anthropic.messages.create({
      model: modelo,
      max_tokens: 300,
      system: SISTEMA,
      messages: [
        { role: 'user', content: construirMensaje(t, (reglas ?? []) as ReglaCtx[], cheques) },
      ],
    })

    const texto = msg.content
      .filter((b): b is Anthropic.TextBlock => b.type === 'text')
      .map((b) => b.text)
      .join('')

    const leida = leerRespuesta(texto)
    if (!leida) return NextResponse.json(respaldo)

    const prediccion: Prediccion = {
      etiqueta: leida.etiqueta,
      porque: leida.porque || respaldo.porque,
      fuente: 'anthropic',
      modelo,
    }

    // Se registra la sugerencia para poder medir después, contra lo que Yoel
    // confirme, si el modelo acertaba. Sin esto el bucle no se puede auditar.
    await supabase
      .from('classifications')
      .update({
        model_suggestion: { ...prediccion, at: new Date().toISOString() },
      })
      .eq('transaction_id', transaction_id)
      .eq('confirmed_by_user', false)

    return NextResponse.json(prediccion)
  } catch {
    // Si la API falla —clave inválida, modelo retirado, corte de red— la cola
    // sigue funcionando con la predicción de la regla en vez de romperse.
    return NextResponse.json(respaldo)
  }
}
