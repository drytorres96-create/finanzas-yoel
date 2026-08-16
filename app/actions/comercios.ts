'use server'

import { revalidatePath } from 'next/cache'
import Anthropic from '@anthropic-ai/sdk'
import { createClient } from '@/lib/supabase/server'
import { getComerciosPendientes } from '@/lib/data'
import { escaparRegex } from '@/lib/comercios'
import {
  MODELO_POR_DEFECTO,
  SISTEMA_INTERPRETE_COMERCIO,
  construirMensajeComercio,
  leerInterpretacion,
  type Interpretacion,
} from '@/lib/prediccion'

export type ResultadoComercio = {
  ok: boolean
  error?: string
  comercio?: string
  entendido?: { etiqueta: string; porque: string; fuente: 'modelo' | 'literal' | 'existente' }
  hecho?: {
    /** Cuántas compras de ESTE comercio quedaron cerradas. */
    actualizadas: number
    /** Cuántas de OTROS comercios barrió la regla al activarse. */
    aplicadas: number
    promovida: boolean
    yaActiva: boolean
    hits: number
    faltan: number
  }
}

const slugificar = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40)

/**
 * Categoriza de una vez todas las compras de un comercio.
 *
 * El navegador manda el NOMBRE del comercio, no la lista de transacciones: el
 * grupo se vuelve a armar aquí con los mismos datos y la misma normalización.
 * Así una pestaña vieja no puede cerrar compras que ya no están en el cajón.
 */
export async function categorizarComercio(
  clave: string,
  entrada: { texto?: string; subtipo?: string }
): Promise<ResultadoComercio> {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return { ok: false, error: 'no autenticado' }

  const { grupos, error } = await getComerciosPendientes()
  if (error) return { ok: false, error }

  const grupo = grupos.find((g) => g.clave === clave)
  if (!grupo) return { ok: false, error: 'ese comercio ya no tiene nada pendiente' }

  // Los subtipos que ya existen son lo que evita que cada comercio invente una
  // categoría nueva y el sistema termine con 87 categorías de una sola compra.
  const { data: existentes } = await supabase
    .from('rules')
    .select('result_type, result_subtype, name, user_phrasing, amount_min')
    .order('hits', { ascending: false })
    .limit(40)

  const catalogo = (existentes ?? []).map((r) => ({
    type: String(r.result_type ?? 'variable'),
    subtype: String(r.result_subtype ?? ''),
    etiqueta: String(r.name ?? ''),
    ejemplo: (r.user_phrasing as string) ?? null,
    recurrente: r.amount_min !== null,
  }))

  let interp: Interpretacion | null = null
  let fuente: 'modelo' | 'literal' | 'existente' = 'literal'

  // ── Camino corto: Yoel eligió una categoría que ya existe ──────────
  const elegido = entrada.subtipo?.trim()
  if (elegido) {
    const ya = catalogo.find((c) => c.subtype === elegido)
    if (!ya) return { ok: false, error: 'esa categoría ya no existe' }
    interp = {
      type: ya.type,
      subtype: ya.subtype,
      etiqueta: ya.etiqueta || ya.subtype,
      recurrente: ya.recurrente,
      contraparte: grupo.clave,
      porque: `Va a la categoría que ya usas: ${ya.etiqueta || ya.subtype}.`,
    }
    fuente = 'existente'
  }

  // ── Camino largo: lo escribió con sus palabras ─────────────────────
  const frase = (entrada.texto ?? '').trim().slice(0, 300)
  if (!interp) {
    if (frase.length < 3) return { ok: false, error: 'Escribe qué es este comercio, aunque sea corto.' }

    if (process.env.ANTHROPIC_API_KEY) {
      try {
        const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY })
        const msg = await anthropic.messages.create({
          model: process.env.ANTHROPIC_MODEL ?? MODELO_POR_DEFECTO,
          max_tokens: 300,
          system: SISTEMA_INTERPRETE_COMERCIO,
          messages: [
            {
              role: 'user',
              content: construirMensajeComercio(grupo, frase, catalogo),
            },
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

    // Sin clave o si el modelo falla, la frase se guarda tal cual. Peor
    // etiqueta, pero la decisión de Yoel sobre 94 compras no se pierde.
    if (!interp) {
      interp = {
        type: 'variable',
        subtype: slugificar(frase) || slugificar(grupo.clave) || 'sin_clasificar',
        etiqueta: frase.slice(0, 60),
        recurrente: false,
        contraparte: grupo.clave,
        porque: 'Guardado tal cual: el modelo no estaba disponible.',
      }
    }
  }

  const { data, error: errRpc } = await supabase
    .rpc('categorizar_comercio_lote', {
      p_owner: user.id,
      p_transaction_ids: grupo.ids,
      p_type: interp.type,
      p_subtype: interp.subtype,
      p_etiqueta: interp.etiqueta,
      p_texto_usuario: frase || `Todo lo de ${grupo.clave}`,
      p_contraparte: interp.contraparte ?? grupo.clave,
      p_patron: escaparRegex(grupo.clave),
      p_recurrente: interp.recurrente,
    })
    .maybeSingle()

  if (errRpc) return { ok: false, error: errRpc.message }

  const r = data as unknown as {
    actualizadas: number
    hits: number
    promovida: boolean
    ya_activa: boolean
    aplicadas: number
    faltan: number
  } | null

  revalidatePath('/comercios')
  revalidatePath('/confirmar')
  revalidatePath('/')

  return {
    ok: true,
    comercio: grupo.clave,
    entendido: { etiqueta: interp.etiqueta, porque: interp.porque, fuente },
    hecho: r
      ? {
          actualizadas: r.actualizadas ?? 0,
          aplicadas: r.aplicadas ?? 0,
          promovida: Boolean(r.promovida),
          yaActiva: Boolean(r.ya_activa),
          hits: r.hits ?? 0,
          faltan: r.faltan ?? 0,
        }
      : undefined,
  }
}
