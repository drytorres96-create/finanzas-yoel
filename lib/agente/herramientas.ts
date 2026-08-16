/**
 * Herramientas del agente.
 *
 * El modelo NO escribe SQL. Elige una de estas herramientas y sus parámetros;
 * la consulta la arma este archivo, parametrizada y bajo el RLS de la sesión.
 * Así los números salen de Postgres y no de la imaginación del modelo.
 */

import type { SupabaseClient } from '@supabase/supabase-js'
// La extensión explícita es para que `node --test` resuelva sin compilar.
import { validarAccion, resumirAccion, type Propuesta } from './acciones.ts'

type Cliente = SupabaseClient
type Args = Record<string, unknown>
type Fila = Record<string, unknown>

/**
 * Las herramientas que escriben no escriben: devuelven una propuesta que la
 * interfaz enseña con un botón de confirmar. Solo el toque de Yoel ejecuta.
 */
function proponer(accion: string, params: Args): { propuesta: Propuesta } | { error: string } {
  const invalida = validarAccion(accion, params)
  if (invalida) return { error: invalida }
  return {
    propuesta: { accion, params, resumen: resumirAccion(accion, params) },
  }
}

const n = (v: unknown): number => (v === null || v === undefined ? 0 : Number(v))
const s = (v: unknown): string | null => (v === null || v === undefined ? null : String(v))

/** Un término de búsqueda no puede romper el filtro `or` de PostgREST. */
export function limpiarTermino(t: unknown): string {
  return String(t ?? '')
    .replace(/[,()%*"'\\]/g, ' ')
    .trim()
    .slice(0, 40)
}

function hoyISO(): string {
  return new Date().toISOString().slice(0, 10)
}

export function sumarDias(iso: string, dias: number): string {
  const d = new Date(iso + 'T12:00:00Z')
  d.setUTCDate(d.getUTCDate() + dias)
  return d.toISOString().slice(0, 10)
}

/** Gasto de verdad: sale dinero y no es un movimiento entre cuentas propias. */
const ES_GASTO = (tipo: string | null) => tipo === 'fijo' || tipo === 'variable'

// ── 1. Buscar transacciones ──────────────────────────────────────────────

async function buscarTransacciones(sb: Cliente, a: Args) {
  const termino = limpiarTermino(a.comercio)
  const limite = Math.min(Math.max(Number(a.limite ?? 25), 1), 100)

  let q = sb
    .from('transactions')
    .select(
      'posted_at, amount, direction, merchant, raw_description, provisional, classifications(type, subtype, counterparty)'
    )
    .order('posted_at', { ascending: false })
    .limit(limite)

  if (termino) q = q.or(`merchant.ilike.%${termino}%,raw_description.ilike.%${termino}%`)
  if (a.desde) q = q.gte('posted_at', String(a.desde))
  if (a.hasta) q = q.lte('posted_at', String(a.hasta))
  if (a.direccion === 'debit' || a.direccion === 'credit') q = q.eq('direction', a.direccion)
  if (a.monto_min !== undefined) q = q.gte('amount', Number(a.monto_min))
  if (a.monto_max !== undefined) q = q.lte('amount', Number(a.monto_max))

  const { data, error } = await q
  if (error) return { error: error.message }

  const filas = (data ?? []).map((r: Fila) => {
    const c = (Array.isArray(r.classifications) ? r.classifications[0] : r.classifications) as
      | Fila
      | undefined
    return {
      fecha: s(r.posted_at),
      monto: n(r.amount),
      sentido: s(r.direction) === 'debit' ? 'salió' : 'entró',
      comercio: s(r.merchant) ?? s(r.raw_description),
      descripcion_banco: s(r.raw_description),
      categoria: c ? [s(c.type), s(c.subtype)].filter(Boolean).join(' / ') : null,
      contraparte: c ? s(c.counterparty) : null,
      provisional: Boolean(r.provisional),
    }
  })

  return {
    encontradas: filas.length,
    nota:
      filas.length === 0
        ? 'Ninguna transacción coincide. No inventes una: dilo tal cual.'
        : filas.length === limite
          ? 'Puede haber más: se llegó al límite pedido.'
          : null,
    transacciones: filas,
  }
}

// ── 2. Resumen de gasto ──────────────────────────────────────────────────

async function resumenGasto(sb: Cliente, a: Args) {
  const desde = String(a.desde ?? sumarDias(hoyISO(), -30))
  const hasta = String(a.hasta ?? hoyISO())
  const agrupar = a.agrupar_por === 'categoria' ? 'categoria' : 'comercio'

  const { data, error } = await sb
    .from('transactions')
    .select('posted_at, amount, direction, merchant, raw_description, classifications(type, subtype)')
    .gte('posted_at', desde)
    .lte('posted_at', hasta)
    .eq('direction', 'debit')
    .limit(2000)

  if (error) return { error: error.message }

  const grupos = new Map<string, { total: number; veces: number }>()
  let total = 0
  let excluido = 0

  for (const r of (data ?? []) as Fila[]) {
    const c = (Array.isArray(r.classifications) ? r.classifications[0] : r.classifications) as
      | Fila
      | undefined
    const tipo = c ? s(c.type) : null
    const monto = n(r.amount)
    if (!ES_GASTO(tipo)) {
      excluido += monto
      continue
    }
    const clave =
      agrupar === 'categoria'
        ? [tipo, c ? s(c.subtype) : null].filter(Boolean).join(' / ')
        : (s(r.merchant) ?? s(r.raw_description) ?? 'sin nombre')
    const g = grupos.get(clave) ?? { total: 0, veces: 0 }
    g.total += monto
    g.veces += 1
    grupos.set(clave, g)
    total += monto
  }

  return {
    desde,
    hasta,
    total_gastado: Math.round(total * 100) / 100,
    excluido_por_ser_movimiento_interno: Math.round(excluido * 100) / 100,
    nota: 'Las transferencias entre cuentas propias y los pagos de tarjeta no cuentan como gasto: contarlos infla el total.',
    grupos: [...grupos.entries()]
      .map(([k, v]) => ({ clave: k, total: Math.round(v.total * 100) / 100, veces: v.veces }))
      .sort((x, y) => y.total - x.total)
      .slice(0, 20),
  }
}

// ── 3. Estado de liquidez ────────────────────────────────────────────────

async function leerEstado(sb: Cliente) {
  const [ctas, obl, snap] = await Promise.all([
    sb.from('accounts').select('*').eq('is_active', true),
    sb.from('obligations').select('*').neq('status', 'paid'),
    sb.from('snapshots').select('*').order('run_at', { ascending: false }).limit(1).maybeSingle(),
  ])
  return {
    cuentas: (ctas.data ?? []) as Fila[],
    obligaciones: (obl.data ?? []) as Fila[],
    snapshot: (snap.data ?? null) as Fila | null,
  }
}

async function proximoCheque(sb: Cliente) {
  const { data } = await sb
    .from('transactions')
    .select('posted_at, amount, raw_description')
    .eq('direction', 'credit')
    .or('raw_description.ilike.%yanuvia%,merchant.ilike.%yanuvia%')
    .order('posted_at', { ascending: false })
    .limit(3)

  const filas = (data ?? []) as Fila[]
  if (filas.length === 0) return { fecha: null, monto: null, nota: 'No se identificó el cheque en la base.' }

  const ultimo = String(filas[0].posted_at)
  return {
    ultimo_recibido: ultimo,
    monto_ultimo: n(filas[0].amount),
    fecha_estimada: sumarDias(ultimo, 14),
    nota: 'Estimado sumando 14 días al último cheque. Es una proyección, no una fecha confirmada por el empleador.',
  }
}

async function estadoLiquidez(sb: Cliente) {
  const { cuentas, obligaciones, snapshot } = await leerEstado(sb)
  const cheque = await proximoCheque(sb)

  const liquidas = cuentas.filter((c) => s(c.kind) === 'checking' || s(c.kind) === 'savings')
  const liquido = liquidas.reduce((t, c) => t + n(c.available_balance ?? c.current_balance), 0)
  const apartadoFalta = snapshot ? n(snapshot.apartado_1099_gap) : 0

  return {
    liquido_bruto: Math.round(liquido * 100) / 100,
    falta_apartar_del_1099: Math.round(apartadoFalta * 100) / 100,
    colchon_real: snapshot ? n(snapshot.colchon_real) : null,
    nota_colchon:
      'El colchón real es el líquido menos lo que ya se le debe al IRS del 1099. El saldo bruto miente.',
    cuentas_liquidas: liquidas.map((c) => ({
      cuenta: `${s(c.institution)} …${s(c.mask)}`,
      tipo: s(c.kind),
      saldo: n(c.available_balance ?? c.current_balance),
    })),
    obligaciones_abiertas: obligaciones.map((o) => ({
      concepto: s(o.label),
      tipo: s(o.kind),
      saldo: n(o.balance),
      pago_mensual: n(o.monthly_payment),
      proximo_vencimiento: s(o.next_due_date),
    })),
    proximo_cheque: cheque,
    datos_que_faltan: snapshot?.data_gaps ?? [],
  }
}

// ── 4. Simular una compra ────────────────────────────────────────────────

/**
 * El cálculo, aislado de la base para poder probarlo. El apartado del 1099
 * se resta SIEMPRE: ese dinero ya está debido aunque la factura llegue en abril.
 */
export function proyectarMargen(p: {
  liquido: number
  apartado1099: number
  comprometido: number
  compra: number
}) {
  const antes = p.liquido - p.apartado1099 - p.comprometido
  const despues = antes - p.compra
  return {
    margen_antes_de_la_compra: Math.round(antes * 100) / 100,
    margen_despues_de_la_compra: Math.round(despues * 100) / 100,
    entra_en_negativo: despues < 0,
  }
}

async function simularCompra(sb: Cliente, a: Args) {
  const monto = Math.abs(Number(a.monto ?? 0))
  if (!monto) return { error: 'Falta el monto de la compra.' }

  const { cuentas, obligaciones, snapshot } = await leerEstado(sb)
  const cheque = await proximoCheque(sb)
  const hasta = String(a.hasta ?? cheque.fecha_estimada ?? sumarDias(hoyISO(), 14))

  const liquidas = cuentas.filter((c) => s(c.kind) === 'checking' || s(c.kind) === 'savings')
  const liquido = liquidas.reduce((t, c) => t + n(c.available_balance ?? c.current_balance), 0)
  const apartadoFalta = snapshot ? n(snapshot.apartado_1099_gap) : 0

  const salidas = obligaciones
    .filter((o) => {
      const f = s(o.next_due_date)
      return f !== null && f >= hoyISO() && f <= hasta && n(o.monthly_payment) > 0
    })
    .map((o) => ({
      concepto: s(o.label),
      monto: n(o.monthly_payment),
      fecha: s(o.next_due_date),
    }))

  const comprometido = salidas.reduce((t, x) => t + x.monto, 0)
  const proyeccion = proyectarMargen({
    liquido,
    apartado1099: apartadoFalta,
    comprometido,
    compra: monto,
  })

  return {
    compra: monto,
    ventana: { desde: hoyISO(), hasta, motivo: 'hasta el próximo cheque estimado' },
    liquido_hoy: Math.round(liquido * 100) / 100,
    menos_apartado_1099: Math.round(apartadoFalta * 100) / 100,
    menos_pagos_comprometidos: Math.round(comprometido * 100) / 100,
    pagos_comprometidos: salidas,
    ...proyeccion,
    proximo_cheque: cheque,
    nota: 'El apartado del 1099 se resta porque ese dinero ya está debido aunque la factura llegue en abril. Gastarlo es pedirlo prestado a abril.',
  }
}

// ── 5. Tarjetas ──────────────────────────────────────────────────────────

async function detalleTarjetas(sb: Cliente) {
  const { data, error } = await sb
    .from('accounts')
    .select('institution, mask, current_balance, statement_balance, credit_limit, statement_close_day, payment_due_date')
    .eq('kind', 'credit_card')
    .eq('is_active', true)
  if (error) return { error: error.message }

  const filas = (data ?? []) as Fila[]
  const tarjetas = filas
    .filter((c) => n(c.credit_limit) > 0)
    .map((c) => {
      const alCorte = c.statement_balance === null ? null : n(c.statement_balance)
      const base = alCorte ?? n(c.current_balance)
      return {
        tarjeta: `${s(c.institution)} …${s(c.mask)}`,
        saldo_hoy: n(c.current_balance),
        saldo_al_corte: alCorte,
        limite: n(c.credit_limit),
        utilizacion_pct: Math.round((base / n(c.credit_limit)) * 1000) / 10,
        dia_de_corte: c.statement_close_day === null ? null : n(c.statement_close_day),
        vence: s(c.payment_due_date),
      }
    })
    .sort((a, b) => b.utilizacion_pct - a.utilizacion_pct)

  const bal = tarjetas.reduce((t, c) => t + c.saldo_hoy, 0)
  const lim = tarjetas.reduce((t, c) => t + c.limite, 0)

  return {
    utilizacion_global_pct: lim > 0 ? Math.round((bal / lim) * 1000) / 10 : null,
    nota: 'Para el score cuenta el saldo en la fecha de corte, no el de hoy. Pagar antes del corte es lo que baja la utilización reportada.',
    tarjetas,
  }
}

// ── Catálogo ─────────────────────────────────────────────────────────────

export const HERRAMIENTAS = [
  {
    name: 'buscar_transacciones',
    description:
      'Busca transacciones por comercio, rango de fechas, monto o sentido. Úsala siempre que la pregunta sea "¿gasté en X?", "¿cuándo pagué Y?" o "¿hay algún cargo de Z?". Devuelve las filas reales de la base.',
    input_schema: {
      type: 'object' as const,
      properties: {
        comercio: { type: 'string', description: 'Texto a buscar en el comercio o en la descripción del banco, por ejemplo "publix".' },
        desde: { type: 'string', description: 'Fecha inicial YYYY-MM-DD.' },
        hasta: { type: 'string', description: 'Fecha final YYYY-MM-DD.' },
        direccion: { type: 'string', enum: ['debit', 'credit'], description: 'debit = salió dinero, credit = entró.' },
        monto_min: { type: 'number' },
        monto_max: { type: 'number' },
        limite: { type: 'number', description: 'Máximo de filas, 1 a 100. Por defecto 25.' },
      },
    },
    ejecutar: buscarTransacciones,
  },
  {
    name: 'resumen_gasto',
    description:
      'Suma el gasto de un periodo agrupado por comercio o por categoría. Excluye transferencias entre cuentas propias y pagos de tarjeta. Úsala para "¿cuánto gasté en...?" o "¿en qué se me fue el mes?".',
    input_schema: {
      type: 'object' as const,
      properties: {
        desde: { type: 'string', description: 'YYYY-MM-DD. Por defecto hace 30 días.' },
        hasta: { type: 'string', description: 'YYYY-MM-DD. Por defecto hoy.' },
        agrupar_por: { type: 'string', enum: ['comercio', 'categoria'] },
      },
    },
    ejecutar: resumenGasto,
  },
  {
    name: 'estado_liquidez',
    description:
      'Foto completa del dinero disponible: saldos líquidos, lo que falta apartar del 1099, colchón real, obligaciones abiertas con sus fechas y el próximo cheque estimado. Úsala antes de opinar sobre cualquier compra.',
    input_schema: { type: 'object' as const, properties: {} },
    ejecutar: (sb: Cliente) => estadoLiquidez(sb),
  },
  {
    name: 'simular_compra',
    description:
      'Calcula cómo queda el margen si se hace una compra de cierto monto: líquido menos apartado del 1099 menos los pagos comprometidos hasta el próximo cheque. Úsala siempre que pregunte si puede permitirse algo.',
    input_schema: {
      type: 'object' as const,
      properties: {
        monto: { type: 'number', description: 'Monto de la compra en dólares.' },
        hasta: { type: 'string', description: 'Fecha límite YYYY-MM-DD. Por defecto, el próximo cheque.' },
      },
      required: ['monto'],
    },
    ejecutar: simularCompra,
  },
  {
    name: 'detalle_tarjetas',
    description:
      'Saldo de hoy, saldo al corte, límite, utilización, día de corte y vencimiento de cada tarjeta. Úsala para preguntas de score, utilización o cuál pagar primero.',
    input_schema: { type: 'object' as const, properties: {} },
    ejecutar: (sb: Cliente) => detalleTarjetas(sb),
  },
  {
    name: 'proponer_cambio_meta',
    description:
      'Propone cambiar la meta de colchón (el objetivo de ahorro del dashboard). NO la cambia: genera una tarjeta de confirmación y solo el toque del usuario la ejecuta. Úsala cuando pida cambiar su meta u objetivo de ahorro.',
    input_schema: {
      type: 'object' as const,
      properties: { objetivo: { type: 'number', description: 'Nueva meta en dólares.' } },
      required: ['objetivo'],
    },
    ejecutar: async (_sb: Cliente, a: Args) => proponer('cambiar_meta_ahorro', a),
  },
  {
    name: 'proponer_movimiento',
    description:
      'Propone registrar a mano un ingreso o un gasto que el banco no trae todavía (efectivo, un ingreso extra, un pago que acaba de hacer). NO escribe: genera confirmación. Entra como provisional y si el banco lo trae después se funden solos.',
    input_schema: {
      type: 'object' as const,
      properties: {
        fecha: { type: 'string', description: 'YYYY-MM-DD.' },
        monto: { type: 'number', description: 'Monto positivo en dólares.' },
        direction: { type: 'string', enum: ['credit', 'debit'], description: 'credit = entra dinero, debit = sale.' },
        descripcion: { type: 'string', description: 'Qué fue, en pocas palabras.' },
        cuenta_mask: { type: 'string', description: 'Últimos 4 de la cuenta, si se sabe.' },
      },
      required: ['fecha', 'monto', 'direction', 'descripcion'],
    },
    ejecutar: async (_sb: Cliente, a: Args) => proponer('registrar_movimiento', a),
  },
  {
    name: 'proponer_guardar_analisis',
    description:
      'Propone guardar una pregunta recurrente como análisis con nombre, para repetirla con un toque al abrir el agente. Úsala cuando pida "configúrame un análisis de..." o quiera vigilar algo cada semana.',
    input_schema: {
      type: 'object' as const,
      properties: {
        nombre: { type: 'string', description: 'Nombre corto del análisis, máx 60 caracteres.' },
        pregunta: { type: 'string', description: 'La pregunta completa que se ejecutará cada vez.' },
      },
      required: ['nombre', 'pregunta'],
    },
    ejecutar: async (_sb: Cliente, a: Args) => proponer('guardar_analisis', a),
  },
  {
    name: 'proponer_borrar_analisis',
    description: 'Propone borrar un análisis guardado por su nombre. NO borra: genera confirmación.',
    input_schema: {
      type: 'object' as const,
      properties: { nombre: { type: 'string' } },
      required: ['nombre'],
    },
    ejecutar: async (_sb: Cliente, a: Args) => proponer('borrar_analisis', a),
  },
]

export const ESQUEMAS = HERRAMIENTAS.map(({ name, description, input_schema }) => ({
  name,
  description,
  input_schema,
}))

export async function ejecutarHerramienta(nombre: string, args: Args, sb: Cliente) {
  const h = HERRAMIENTAS.find((x) => x.name === nombre)
  if (!h) return { error: `Herramienta desconocida: ${nombre}` }
  try {
    return await (h.ejecutar as (sb: Cliente, a: Args) => Promise<unknown>)(sb, args ?? {})
  } catch (e) {
    return { error: e instanceof Error ? e.message : 'fallo al consultar la base' }
  }
}
