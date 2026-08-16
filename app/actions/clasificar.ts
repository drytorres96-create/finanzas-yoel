'use server'

import { revalidatePath } from 'next/cache'
import Anthropic from '@anthropic-ai/sdk'
import { createClient } from '@/lib/supabase/server'
import {
  MODELO_POR_DEFECTO,
  SISTEMA_INTERPRETE,
  construirMensajeInterprete,
  leerInterpretacion,
  type Interpretacion,
} from '@/lib/prediccion'

export type ResultadoCorreccion = {
  ok: boolean
  error?: string
  /** Qué entendió el modelo de la frase */
  entendido?: { etiqueta: string; porque: string; tipo: string; fuente: 'modelo' | 'literal' }
  /** Estado de maduración de la regla */
  regla?: {
    hits: number
    faltan: number
    promovida: boolean
    yaActiva: boolean
    aplicadas: number
    rango: { min: number | null; max: number | null }
  }
}

/** Un tap: la predicción era correcta. Queda blindada contra reglas automáticas. */
export async function confirmar(transactionId: string) {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return { ok: false, error: 'no autenticado' }

  const { error } = await supabase
    .from('classifications')
    .update({
      confirmed_by_user: true,
      confirmed_at: new Date().toISOString(),
      confidence: 'high',
    })
    .eq('transaction_id', transactionId)

  if (error) return { ok: false, error: error.message }
  revalidatePath('/')
  return { ok: true }
}

/**
 * Yoel escribe en sus palabras qué fue la transacción. El modelo lo convierte
 * en una etiqueta reutilizable — reutilizando las que ya existen, no inventando
 * una nueva cada vez — y la base cuenta las confirmaciones. Al tercer acierto
 * la regla se activa sola y barre todo lo pendiente que encaje.
 */
export async function corregirConTexto(
  transactionId: string,
  texto: string
): Promise<ResultadoCorreccion> {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return { ok: false, error: 'no autenticado' }

  const frase = texto.trim().slice(0, 300)
  if (frase.length < 3) return { ok: false, error: 'Escribe qué fue, aunque sea corto.' }

  // Se relee la transacción del servidor: no se confía en el cliente.
  const { data: fila } = await supabase
    .from('classifications')
    .select('transactions!inner(posted_at, amount, direction, raw_description)')
    .eq('transaction_id', transactionId)
    .maybeSingle()

  if (!fila) return { ok: false, error: 'transacción no encontrada' }
  const t = fila.transactions as unknown as {
    posted_at: string
    amount: number
    direction: string
    raw_description: string
  }

  // Los subtipos que ya existen son el contexto que evita que cada corrección
  // invente una etiqueta nueva y el contador nunca llegue al umbral.
  const { data: existentes } = await supabase
    .from('rules')
    .select('result_subtype, name, user_phrasing')
    .order('hits', { ascending: false })
    .limit(40)

  const subtipos = (existentes ?? []).map((r) => ({
    subtype: String(r.result_subtype ?? ''),
    etiqueta: String(r.name ?? ''),
    ejemplo: (r.user_phrasing as string) ?? null,
  }))

  let interp: Interpretacion | null = null
  let fuente: 'modelo' | 'literal' = 'literal'

  if (process.env.ANTHROPIC_API_KEY) {
    try {
      const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY })
      const msg = await anthropic.messages.create({
        model: process.env.ANTHROPIC_MODEL ?? MODELO_POR_DEFECTO,
        max_tokens: 300,
        system: SISTEMA_INTERPRETE,
        messages: [
          { role: 'user', content: construirMensajeInterprete(t, frase, subtipos) },
        ],
      })
      const salida = msg.content
        .filter((b): b is Anthropic.TextBlock => b.type === 'text')
        .map((b) => b.text)
        .join('')
      interp = leerInterpretacion(salida)
      if (interp) fuente = 'modelo'
    } catch {
      // se cae al respaldo literal
    }
  }

  // Sin clave o si el modelo falla: se usa la frase tal cual como etiqueta.
  // Peor calidad, pero la corrección de Yoel nunca se pierde.
  if (!interp) {
    const slug = frase
      .toLowerCase()
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 40)
    interp = {
      type: 'variable',
      subtype: slug || 'sin_clasificar',
      etiqueta: frase.slice(0, 60),
      recurrente: false,
      contraparte: null,
      porque: 'Guardado tal cual: el modelo no estaba disponible.',
    }
  }

  const { data: res, error } = await supabase
    .rpc('registrar_correccion', {
      p_owner: user.id,
      p_transaction_id: transactionId,
      p_type: interp.type,
      p_subtype: interp.subtype,
      p_etiqueta: interp.etiqueta,
      p_texto_usuario: frase,
      p_contraparte: interp.contraparte,
      p_recurrente: interp.recurrente,
    })
    .maybeSingle()

  if (error) return { ok: false, error: error.message }

  const r = res as unknown as {
    hits: number
    promovida: boolean
    ya_activa: boolean
    aplicadas: number
    faltan: number
    rango_min: number | null
    rango_max: number | null
  } | null

  revalidatePath('/')

  return {
    ok: true,
    entendido: {
      etiqueta: interp.etiqueta,
      porque: interp.porque,
      tipo: interp.type,
      fuente,
    },
    regla: r
      ? {
          hits: r.hits,
          faltan: r.faltan,
          promovida: r.promovida,
          yaActiva: r.ya_activa,
          aplicadas: r.aplicadas ?? 0,
          rango: { min: r.rango_min, max: r.rango_max },
        }
      : undefined,
  }
}
