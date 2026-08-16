/**
 * Acciones que ESCRIBEN. El agente nunca las ejecuta directo: las propone,
 * Yoel confirma con un toque, y solo entonces el servidor las corre.
 * Lista cerrada — lo que no está aquí, no se puede ejecutar.
 */

import { createHash } from 'node:crypto'
import type { SupabaseClient } from '@supabase/supabase-js'

type Cliente = SupabaseClient
type Params = Record<string, unknown>

export type Propuesta = {
  accion: string
  params: Params
  resumen: string
}

const usd = (v: number) => v.toLocaleString('en-US', { style: 'currency', currency: 'USD' })

// ── Validadores: cada acción define qué acepta. Nada pasa sin validar. ──

export function validarAccion(accion: string, p: Params): string | null {
  switch (accion) {
    case 'cambiar_meta_ahorro': {
      const v = Number(p.objetivo)
      if (!Number.isFinite(v) || v < 0 || v > 1_000_000) return 'objetivo fuera de rango'
      return null
    }
    case 'registrar_movimiento': {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(String(p.fecha ?? ''))) return 'fecha inválida (YYYY-MM-DD)'
      const m = Number(p.monto)
      if (!Number.isFinite(m) || m <= 0 || m > 1_000_000) return 'monto fuera de rango'
      if (p.direction !== 'credit' && p.direction !== 'debit') return 'direction debe ser credit o debit'
      if (!String(p.descripcion ?? '').trim()) return 'falta la descripción'
      return null
    }
    case 'guardar_analisis': {
      if (!String(p.nombre ?? '').trim() || String(p.nombre).length > 60) return 'nombre vacío o demasiado largo'
      if (!String(p.pregunta ?? '').trim() || String(p.pregunta).length > 400) return 'pregunta vacía o demasiado larga'
      return null
    }
    case 'borrar_analisis': {
      if (!String(p.nombre ?? '').trim()) return 'falta el nombre'
      return null
    }
    default:
      return `acción desconocida: ${accion}`
  }
}

export function resumirAccion(accion: string, p: Params): string {
  switch (accion) {
    case 'cambiar_meta_ahorro':
      return `Cambiar la meta de colchón a ${usd(Number(p.objetivo))}`
    case 'registrar_movimiento':
      return `${p.direction === 'credit' ? 'Registrar ingreso' : 'Registrar gasto'} de ${usd(
        Number(p.monto)
      )} — ${String(p.descripcion)} (${String(p.fecha)})`
    case 'guardar_analisis':
      return `Guardar el análisis "${String(p.nombre)}" para repetirlo con un toque`
    case 'borrar_analisis':
      return `Borrar el análisis guardado "${String(p.nombre)}"`
    default:
      return accion
  }
}

// ── Ejecución, ya con la confirmación dada ──────────────────────────────

async function leerAjuste(sb: Cliente, owner: string, clave: string): Promise<unknown> {
  const { data } = await sb
    .from('ajustes')
    .select('valor')
    .eq('owner_id', owner)
    .eq('clave', clave)
    .maybeSingle()
  return data?.valor ?? null
}

async function escribirAjuste(sb: Cliente, owner: string, clave: string, valor: unknown) {
  const { error } = await sb
    .from('ajustes')
    .upsert(
      { owner_id: owner, clave, valor, updated_at: new Date().toISOString() },
      { onConflict: 'owner_id,clave' }
    )
  if (error) throw new Error(error.message)
}

export async function ejecutarAccion(
  accion: string,
  p: Params,
  sb: Cliente,
  owner: string
): Promise<{ hecho: string }> {
  const invalida = validarAccion(accion, p)
  if (invalida) throw new Error(invalida)

  switch (accion) {
    case 'cambiar_meta_ahorro': {
      const objetivo = Math.round(Number(p.objetivo) * 100) / 100
      await escribirAjuste(sb, owner, 'meta_objetivo', objetivo)
      return { hecho: `Meta de colchón actualizada a ${usd(objetivo)}. El dashboard ya la usa.` }
    }

    case 'registrar_movimiento': {
      const fecha = String(p.fecha)
      const monto = Math.round(Math.abs(Number(p.monto)) * 100) / 100
      const descripcion = String(p.descripcion).trim().slice(0, 200)
      const mask = p.cuenta_mask ? String(p.cuenta_mask).slice(0, 8) : null

      let account_id: string | null = null
      if (mask) {
        const { data } = await sb.from('accounts').select('id').eq('mask', mask).limit(1).maybeSingle()
        account_id = data?.id ?? null
      }

      // Determinista: proponer dos veces el mismo movimiento no lo duplica.
      const external_id =
        'man:' + createHash('sha256').update(`${fecha}|${monto}|${p.direction}|${descripcion.toLowerCase()}`).digest('hex').slice(0, 20)

      const { error } = await sb.from('transactions').insert({
        source: 'manual',
        external_id,
        posted_at: fecha,
        amount: monto,
        direction: p.direction,
        merchant: descripcion,
        raw_description: descripcion,
        currency: 'USD',
        is_pending: false,
        provisional: true, // si el banco lo trae después, la reconciliación los funde
        ingested_via: 'manual',
        owner_id: owner,
        account_id,
      })
      if (error && !error.message.includes('duplicate')) throw new Error(error.message)

      await sb.rpc('clasificar_transacciones', { p_owner: owner })
      const { data: rec } = await sb.rpc('reconciliar_provisionales', { p_owner: owner })
      const r = Array.isArray(rec) ? rec[0] : null

      return {
        hecho:
          error?.message.includes('duplicate') || (r && r.ascendidas > 0)
            ? `Ese movimiento ya estaba en la base: no se duplicó.`
            : `${p.direction === 'credit' ? 'Ingreso' : 'Gasto'} de ${usd(monto)} registrado como provisional. Si el banco lo trae después, se funden solos.`,
      }
    }

    case 'guardar_analisis': {
      const lista = ((await leerAjuste(sb, owner, 'analisis_guardados')) as
        | { nombre: string; pregunta: string }[]
        | null) ?? []
      const nombre = String(p.nombre).trim()
      const filtrada = lista.filter((a) => a.nombre !== nombre)
      if (filtrada.length >= 12) throw new Error('ya hay 12 análisis guardados: borra alguno primero')
      filtrada.push({ nombre, pregunta: String(p.pregunta).trim() })
      await escribirAjuste(sb, owner, 'analisis_guardados', filtrada)
      return { hecho: `Análisis "${nombre}" guardado. Aparece como atajo al abrir el agente.` }
    }

    case 'borrar_analisis': {
      const lista = ((await leerAjuste(sb, owner, 'analisis_guardados')) as
        | { nombre: string; pregunta: string }[]
        | null) ?? []
      const nombre = String(p.nombre).trim()
      const filtrada = lista.filter((a) => a.nombre !== nombre)
      if (filtrada.length === lista.length) throw new Error(`no hay ningún análisis llamado "${nombre}"`)
      await escribirAjuste(sb, owner, 'analisis_guardados', filtrada)
      return { hecho: `Análisis "${nombre}" borrado.` }
    }

    default:
      throw new Error(`acción desconocida: ${accion}`)
  }
}
