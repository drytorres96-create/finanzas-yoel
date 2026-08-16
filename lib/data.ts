import { createClient } from '@/lib/supabase/server'
import { num, numOrNull, diasHasta, usd } from '@/lib/format'
import { agruparPorComercio, centavos, type GrupoComercio, type TxComercio } from '@/lib/comercios'

export type Cuenta = {
  id: string
  institution: string
  name: string
  mask: string | null
  kind: string
  current_balance: number | null
  available_balance: number | null
  credit_limit: number | null
  statement_balance: number | null
  statement_close_day: number | null
  payment_due_date: string | null
  is_active: boolean
  visible_in_era: boolean
  notes: string | null
}

export type Obligacion = {
  id: string
  kind: string
  label: string
  balance: number | null
  monthly_payment: number | null
  next_due_date: string | null
  status: string
  notes: string | null
}

export type Snapshot = {
  id: string
  run_at: string
  liquido: number | null
  apartado_1099_recibido: number | null
  apartado_1099_target: number | null
  apartado_1099_actual: number | null
  apartado_1099_gap: number | null
  colchon_real: number | null
  deuda_total: number | null
  gasto_fijo_conocido: number | null
  gasto_variable: number | null
  ingresos_w2: number | null
  ingresos_1099: number | null
  meta_objetivo: number | null
  data_gaps: { hueco: string; impacto: string; fuente: string }[]
}

export type Accion = {
  nivel: 'critical' | 'serious' | 'warning' | 'info'
  icono: 'drain' | 'clock' | 'vault' | 'card' | 'queue'
  titulo: string
  monto: string | null
  hacer: string
  peso: number // mayor = más arriba. Ordena por consecuencia, no por monto.
}

export type Pendiente = {
  id: string
  transaction_id: string
  posted_at: string
  amount: number
  direction: string
  raw_description: string
  type: string
  subtype: string | null
  counterparty: string | null
  rationale: string | null
}

/**
 * Modo fixture: sirve una copia local del estado real para desarrollar y capturar
 * el dashboard sin red hacia Supabase. Doble candado — la variable Y development —
 * para que no pueda activarse por accidente en producción.
 */
export const fixtureActivo =
  process.env.NEXT_PUBLIC_FIXTURE === '1' && !process.env.VERCEL

export async function getDatos() {
  if (fixtureActivo) {
    const f = (await import('./fixture.json')).default as unknown as {
      snapshot: Snapshot
      cuentas: Cuenta[]
      obligaciones: Obligacion[]
      cola: Pendiente[]
      colaTotal: number
    }
    return {
      snapshot: f.snapshot,
      cuentas: f.cuentas,
      obligaciones: f.obligaciones,
      cola: f.cola,
      colaTotal: f.colaTotal,
      comerciosTotal: 0,
      error: null as string | null,
    }
  }

  const supabase = await createClient()

  const [snapRes, ctasRes, oblRes, colaRes, colaCountRes, comerciosCountRes, ajustesRes] = await Promise.all([
    supabase.from('snapshots').select('*').order('run_at', { ascending: false }).limit(1).maybeSingle(),
    supabase.from('accounts').select('*').eq('is_active', true).order('kind'),
    supabase.from('obligations').select('*').neq('status', 'paid').order('next_due_date', { nullsFirst: false }),
    supabase
      .from('classifications')
      .select('id, transaction_id, type, subtype, counterparty, rationale, transactions!inner(posted_at, amount, direction, raw_description)')
      .eq('confirmed_by_user', false)
      .eq('confidence', 'low')
      .not('subtype', 'in', '("comercio","comercio_sin_categoria")')
      .order('id')
      .limit(60),
    supabase
      .from('classifications')
      .select('id', { count: 'exact', head: true })
      .eq('confirmed_by_user', false)
      .eq('confidence', 'low')
      .not('subtype', 'in', '("comercio","comercio_sin_categoria")'),
    // El cajón de comercios va aparte: no se revisa de una en una.
    supabase
      .from('classifications')
      .select('id', { count: 'exact', head: true })
      .eq('confirmed_by_user', false)
      .in('subtype', SUBTIPOS_COMERCIO),
    supabase.from('ajustes').select('clave, valor').eq('clave', 'meta_objetivo').maybeSingle(),
  ])

  // La meta editada (a mano o vía agente) manda sobre la del snapshot.
  const metaEditada = numOrNull(ajustesRes.data?.valor)

  const snapRaw = snapRes.data as Record<string, unknown> | null
  const snapshot: Snapshot | null = snapRaw
    ? {
        id: String(snapRaw.id),
        run_at: String(snapRaw.run_at),
        liquido: numOrNull(snapRaw.liquido),
        apartado_1099_recibido: numOrNull(snapRaw.apartado_1099_recibido),
        apartado_1099_target: numOrNull(snapRaw.apartado_1099_target),
        apartado_1099_actual: numOrNull(snapRaw.apartado_1099_actual),
        apartado_1099_gap: numOrNull(snapRaw.apartado_1099_gap),
        colchon_real: numOrNull(snapRaw.colchon_real),
        deuda_total: numOrNull(snapRaw.deuda_total),
        gasto_fijo_conocido: numOrNull(snapRaw.gasto_fijo_conocido),
        gasto_variable: numOrNull(snapRaw.gasto_variable),
        ingresos_w2: numOrNull(snapRaw.ingresos_w2),
        ingresos_1099: numOrNull(snapRaw.ingresos_1099),
        meta_objetivo: metaEditada ?? numOrNull(snapRaw.meta_objetivo) ?? 3000,
        data_gaps: Array.isArray(snapRaw.data_gaps) ? (snapRaw.data_gaps as Snapshot['data_gaps']) : [],
      }
    : null

  const cuentas: Cuenta[] = (ctasRes.data ?? []).map((c: Record<string, unknown>) => ({
    id: String(c.id),
    institution: String(c.institution),
    name: String(c.name),
    mask: (c.mask as string) ?? null,
    kind: String(c.kind),
    current_balance: numOrNull(c.current_balance),
    available_balance: numOrNull(c.available_balance),
    credit_limit: numOrNull(c.credit_limit),
    statement_balance: numOrNull(c.statement_balance),
    statement_close_day: numOrNull(c.statement_close_day),
    payment_due_date: (c.payment_due_date as string) ?? null,
    is_active: Boolean(c.is_active),
    visible_in_era: Boolean(c.visible_in_era),
    notes: (c.notes as string) ?? null,
  }))

  const obligaciones: Obligacion[] = (oblRes.data ?? []).map((o: Record<string, unknown>) => ({
    id: String(o.id),
    kind: String(o.kind),
    label: String(o.label),
    balance: numOrNull(o.balance),
    monthly_payment: numOrNull(o.monthly_payment),
    next_due_date: (o.next_due_date as string) ?? null,
    status: String(o.status),
    notes: (o.notes as string) ?? null,
  }))

  const cola: Pendiente[] = (colaRes.data ?? []).map((r: Record<string, unknown>) => {
    const t = r.transactions as Record<string, unknown>
    return {
      id: String(r.id),
      transaction_id: String(r.transaction_id),
      posted_at: String(t.posted_at),
      amount: num(t.amount),
      direction: String(t.direction),
      raw_description: String(t.raw_description),
      type: String(r.type),
      subtype: (r.subtype as string) ?? null,
      counterparty: (r.counterparty as string) ?? null,
      rationale: (r.rationale as string) ?? null,
    }
  })

  return {
    snapshot,
    cuentas,
    obligaciones,
    cola,
    colaTotal: colaCountRes.count ?? cola.length,
    comerciosTotal: comerciosCountRes.count ?? 0,
    error: snapRes.error?.message ?? ctasRes.error?.message ?? null,
  }
}

/**
 * El otro cajón: compras a comercios que el clasificador reconoció como compras
 * pero no supo en qué categoría poner. Son cientos y se repiten, así que no
 * entran en la cola de una en una — se resuelven por comercio, en /comercios.
 */
export const SUBTIPOS_COMERCIO = ['comercio', 'comercio_sin_categoria']

export type Categoria = {
  subtype: string
  etiqueta: string
  tipo: string
  usos: number
}

export async function getComerciosPendientes(): Promise<{
  grupos: GrupoComercio[]
  transacciones: number
  categorias: Categoria[]
  error: string | null
}> {
  if (fixtureActivo) {
    return { grupos: [], transacciones: 0, categorias: [], error: null }
  }

  const supabase = await createClient()

  const [pendRes, catRes] = await Promise.all([
    supabase
      .from('classifications')
      .select(
        'transaction_id, transactions!inner(posted_at, amount, direction, merchant, raw_description)'
      )
      .eq('confirmed_by_user', false)
      .in('subtype', SUBTIPOS_COMERCIO)
      .limit(2000),
    supabase
      .from('rules')
      .select('result_type, result_subtype, name, hits')
      .eq('created_by', 'user')
      .order('hits', { ascending: false })
      .limit(24),
  ])

  if (pendRes.error) {
    return { grupos: [], transacciones: 0, categorias: [], error: pendRes.error.message }
  }

  const filas: TxComercio[] = (pendRes.data ?? []).map((r: Record<string, unknown>) => {
    const t = r.transactions as Record<string, unknown>
    return {
      transaction_id: String(r.transaction_id),
      posted_at: String(t.posted_at),
      amount: num(t.amount),
      direction: String(t.direction),
      merchant: (t.merchant as string) ?? null,
      raw_description: String(t.raw_description ?? ''),
    }
  })

  const grupos = agruparPorComercio(filas).map((g) => ({
    ...g,
    total: centavos(g.total),
  }))

  const categorias: Categoria[] = (catRes.data ?? [])
    .filter((r) => r.result_subtype)
    .map((r) => ({
      subtype: String(r.result_subtype),
      etiqueta: String(r.name ?? r.result_subtype),
      tipo: String(r.result_type ?? 'variable'),
      usos: Number(r.hits ?? 0),
    }))

  return { grupos, transacciones: filas.length, categorias, error: null }
}

/**
 * Lo que necesita acción, ordenado por CONSECUENCIA, no por monto.
 * Un débito automático sin fondos pesa más que $300 en comida.
 */
export function calcularAcciones(
  cuentas: Cuenta[],
  obligaciones: Obligacion[],
  snapshot: Snapshot | null,
  colaTotal: number,
  comerciosTotal = 0
): Accion[] {
  const acciones: Accion[] = []
  const hoy = new Date()
  const diaDelMes = hoy.getDate()

  // ── Auto loan: débito automático contra una cuenta que puede no tener fondos
  const autoLoan = obligaciones.find((o) => o.kind === 'auto_loan')
  const capOneChecking = cuentas.find((c) => c.mask === '7753')
  if (autoLoan?.monthly_payment && capOneChecking) {
    const saldo = capOneChecking.available_balance ?? capOneChecking.current_balance ?? 0
    const pago = autoLoan.monthly_payment
    // el débito cae alrededor del 16
    const diasParaDebito = 16 - diaDelMes
    const ventana = diasParaDebito >= -2 && diasParaDebito <= 6
    if (saldo < pago && ventana) {
      acciones.push({
        nivel: 'critical',
        icono: 'drain',
        titulo: 'El auto loan se debita y la cuenta no tiene fondos',
        monto: null,
        hacer: `Capital One …7753 tiene ${usd(saldo)} y el débito es de ${usd(
          pago
        )}. Mueve el dinero desde Chase hoy o entra en sobregiro.`,
        peso: 100,
      })
    }
  }

  // ── IRS: un acuerdo roto pesa más que su monto
  const irs = obligaciones.find((o) => o.kind === 'irs_installment')
  if (irs?.next_due_date) {
    const dias = diasHasta(irs.next_due_date)
    if (dias !== null && dias <= 7) {
      acciones.push({
        nivel: dias <= 2 ? 'critical' : 'serious',
        icono: 'clock',
        titulo:
          dias < 0
            ? `El pago del IRS venció hace ${Math.abs(dias)} día${Math.abs(dias) === 1 ? '' : 's'}`
            : `El pago del IRS vence en ${dias} día${dias === 1 ? '' : 's'}`,
        monto: irs.balance !== null ? `${usd(irs.balance)} restantes` : null,
        hacer: 'Sale de Chase TOTAL CHECKING alrededor del día 20, código IRS USATAXPYMT.',
        peso: 90,
      })
    }
  }

  // ── Apartado del 1099: la factura llega en abril, pero se debe hoy
  if (snapshot?.apartado_1099_gap && snapshot.apartado_1099_gap > 0) {
    acciones.push({
      nivel: 'serious',
      icono: 'vault',
      titulo: 'Falta apartar del 1099',
      monto: usd(snapshot.apartado_1099_gap),
      hacer: `Mueve ${usd(
        snapshot.apartado_1099_gap
      )} a la savings de Capital One …3812. Ese dinero ya se debe, solo que la factura llega en abril.`,
      peso: 80,
    })
  }

  // ── Tarjetas cargadas cerca del corte: la palanca de score de mayor impacto
  const tarjetasAltas = cuentas
    .filter((c) => c.kind === 'credit_card' && c.credit_limit)
    .map((c) => {
      const bal = c.statement_balance ?? c.current_balance ?? 0
      return { c, util: (bal / (c.credit_limit as number)) * 100, bal }
    })
    .filter((x) => x.util > 30)
    .sort((a, b) => b.util - a.util)

  for (const { c, util, bal } of tarjetasAltas.slice(0, 2)) {
    const corte = c.statement_close_day
    const diasParaCorte = corte ? (corte >= diaDelMes ? corte - diaDelMes : corte + 30 - diaDelMes) : null
    acciones.push({
      nivel: util >= 70 ? 'serious' : 'warning',
      icono: 'card',
      titulo: `${
        c.institution.includes('Goldman') ? 'Apple Card' : c.institution.split(' / ')[0]
      } …${c.mask} al ${util.toFixed(0)}% de utilización`,
      monto: usd(bal),
      hacer:
        diasParaCorte !== null
          ? `${
              corte === 31 ? 'Corta el último día del mes' : `Corta el día ${corte}`
            } — quedan ${diasParaCorte} día${
              diasParaCorte === 1 ? '' : 's'
            }. Pagar antes del corte hace que el buró vea utilización baja.`
          : 'Sin fecha de corte conocida: no se puede planear el pago antes del corte.',
      peso: 60 + util / 10,
    })
  }

  // ── Cola de clasificación
  if (colaTotal > 0) {
    acciones.push({
      nivel: 'info',
      icono: 'queue',
      titulo: `${colaTotal} transacciones sin confirmar`,
      monto: null,
      hacer: 'Cada una que confirmes escribe una regla y deja de preguntarse.',
      peso: 20,
    })
  }

  // ── Compras sin categoría: el bulto no se mide en decisiones, sino en
  // dinero que no está contado en ninguna parte del gasto.
  if (comerciosTotal > 0) {
    acciones.push({
      nivel: 'info',
      icono: 'queue',
      titulo: `${comerciosTotal} compras sin categoría`,
      monto: null,
      hacer: 'Se responden por comercio, no una por una: un toque cierra todas las de la misma tienda.',
      peso: 18,
    })
  }

  return acciones.sort((a, b) => b.peso - a.peso).slice(0, 5)
}

export function calcularBien(
  cuentas: Cuenta[],
  obligaciones: Obligacion[]
): string[] {
  const bien: string[] = []

  const tarjetas = cuentas.filter((c) => c.kind === 'credit_card' && c.credit_limit)
  const totalBal = tarjetas.reduce((s, c) => s + (c.current_balance ?? 0), 0)
  const totalLim = tarjetas.reduce((s, c) => s + (c.credit_limit ?? 0), 0)
  if (totalLim > 0 && (totalBal / totalLim) * 100 < 30) {
    bien.push(
      `Utilización global en ${((totalBal / totalLim) * 100).toFixed(1)}% sobre ${totalLim.toLocaleString(
        'en-US',
        { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }
      )} de límite.`
    )
  }

  const enCero = tarjetas.filter((c) => (c.current_balance ?? 0) === 0).length
  if (enCero >= 3) bien.push(`${enCero} tarjetas en cero.`)

  const affirmCorto = obligaciones.find(
    (o) => o.kind === 'affirm' && (o.monthly_payment ?? 0) > 200
  )
  if (affirmCorto) {
    bien.push(
      `El Affirm de ${usd(affirmCorto.monthly_payment)}/mes termina alrededor de septiembre y libera ese monto.`
    )
  }

  return bien
}
