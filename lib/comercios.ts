/**
 * Agrupación por comercio.
 *
 * El cajón de `comercio_sin_categoria` no se puede vaciar de una en una: son
 * cientos de compras y casi todas se repiten. Lo que cambia entre dos cargos de
 * Amazon es un código de pedido; lo que decide la categoría es el comercio.
 *
 * Este archivo convierte la descripción del banco — con su número de tienda, su
 * código de pedido, su ciudad y su fecha pegada al final — en una CLAVE estable
 * por comercio, para poder preguntar una vez por comercio en vez de una vez por
 * transacción.
 *
 * Es lógica pura, sin red ni base: se prueba con `npm test`.
 */

export type TxComercio = {
  transaction_id: string
  posted_at: string
  amount: number
  direction: string
  merchant: string | null
  raw_description: string
}

export type GrupoComercio = {
  /** Nombre normalizado del comercio. Es la clave y también lo que se muestra. */
  clave: string
  /** Regex escapada que la regla usará para reconocer futuros cargos. */
  patron: string
  veces: number
  total: number
  min: number
  max: number
  desde: string
  hasta: string
  /** 'debit', 'credit', o 'mixto' cuando el comercio cobra y devuelve. */
  direccion: string
  /** Una descripción original tal como la manda el banco, para que se reconozca. */
  ejemplo: string
  ids: string[]
}

/**
 * Prefijo de pasarela: quien cobra, no quien vende. "ABC*PLANET FITNESS" es
 * Planet Fitness cobrando por ABC Financial, y "PP*SPOTIFY" es Spotify.
 *
 * El límite de 3 letras no es capricho: con 4 se comería el "UBER *TRIP", que
 * sí es el comercio. PayPal va aparte por ser el único de nombre largo.
 */
const PASARELAS = /^(PAYPAL\s*\*|[A-Z]{2,3}\s?\*)\s*/

/** Verbos de ACH que describen el movimiento, no a quién se le paga. */
const VERBOS_ACH = /\s+(RETRY PYMT|CRCARDPMT|MOBILE PMT|PURCHASE|PYMT)\b/

const LIMPIEZAS: [RegExp, string][] = [
  // Fecha pegada al final: "APPLE.COM/BILL 866-712-7753 CA 07/30"
  [/\s+\d{1,2}\/\d{1,2}\s*$/, ''],
  // Teléfono y todo lo que venga detrás.
  [/\s+\d{3}-\d{3}-\d{4}.*$/, ''],
  // Identificadores de ACH: "WEB ID: PAYPALSI77"
  [/\s+WEB ID:.*$/i, ''],
  [VERBOS_ACH, ' '],
  // Código de pedido tras asterisco: "AMAZON MKTPL*BS6E27XF0". Tiene que
  // llevar un dígito — si no, "INSTACART*SUBSCR" perdería el "SUBSCR", que
  // sí dice qué se compró.
  [/\*(?=[A-Z0-9]*\d)[A-Z0-9]{4,}\b.*$/, ''],
  // Número de tienda: "PUBLIX #1384", "WM SUPERCENTER #5882"
  [/\s*#\s*\d+/, ''],
  // Sufijo de sucursal: "WATERS CARWASH - PALM SPR"
  [/\s+-\s+.*$/, ''],
  // Código de referencia al final: "SUNPASS ACC136315098",
  // "CAPITAL ONE CA02CB02B35A5D8", "GOLDEN CORRAL 2457", "TARGET T-2092".
  [/\s+(?=[A-Z0-9-]*\d)[A-Z0-9-]{3,}\s*$/, ''],
  // Forma jurídica y dominio, que no distinguen nada.
  [/,?\s*(INC|LLC|CORP)\.?\s*$/, ''],
  [/\.COM$/, ''],
  // Código de estado al final: "... WILMINGTON DE"
  [/\s+(AL|AK|AZ|AR|CA|CO|CT|DE|FL|GA|HI|ID|IL|IN|IA|KS|KY|LA|ME|MD|MA|MI|MN|MS|MO|MT|NE|NV|NH|NJ|NM|NY|NC|ND|OH|OK|OR|PA|RI|SC|SD|TN|TX|UT|VT|VA|WA|WV|WI|WY|DC)\s*$/, ''],
]

/**
 * De la descripción del banco al nombre del comercio.
 * Se limpia en varias pasadas porque un mismo cargo trae varias capas de ruido
 * ("PP*SPOTIFY*P4297ED0A7 203-318-9708 NY 05/19" las trae casi todas).
 */
export function normalizarComercio(
  merchant: string | null | undefined,
  rawDescription: string | null | undefined
): string {
  const base = (merchant ?? '').trim() || (rawDescription ?? '').trim()
  if (!base) return 'SIN NOMBRE'

  let s = base.toUpperCase().replace(PASARELAS, '')

  // Dos pasadas: quitar el teléfono destapa la ciudad, quitar la ciudad destapa
  // el estado. Una sola pasada dejaría la mitad del ruido.
  for (let vuelta = 0; vuelta < 2; vuelta++) {
    for (const [re, con] of LIMPIEZAS) s = s.replace(re, con)
  }

  // La pasarela puede dejar un guion o dos puntos colgando delante.
  s = s.replace(/^[^A-Z0-9]+/, '').replace(/\s+/g, ' ').trim().slice(0, 48).trim()
  return s || base.toUpperCase().slice(0, 48)
}

/** Un nombre de comercio no puede llevarse por delante la regex de la regla. */
export function escaparRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/**
 * Agrupa las pendientes por comercio y ordena por lo que más decisiones ahorra:
 * primero los comercios que más se repiten, y a igualdad de repeticiones, el que
 * más dinero mueve.
 */
export function agruparPorComercio(filas: TxComercio[]): GrupoComercio[] {
  const mapa = new Map<string, GrupoComercio>()

  for (const f of filas) {
    const clave = normalizarComercio(f.merchant, f.raw_description)
    const monto = Number(f.amount) || 0
    const g = mapa.get(clave)

    if (!g) {
      mapa.set(clave, {
        clave,
        patron: escaparRegex(clave),
        veces: 1,
        total: monto,
        min: monto,
        max: monto,
        desde: f.posted_at,
        hasta: f.posted_at,
        direccion: f.direction,
        ejemplo: f.raw_description || f.merchant || clave,
        ids: [f.transaction_id],
      })
      continue
    }

    g.veces += 1
    g.total += monto
    g.min = Math.min(g.min, monto)
    g.max = Math.max(g.max, monto)
    if (f.posted_at < g.desde) g.desde = f.posted_at
    if (f.posted_at > g.hasta) g.hasta = f.posted_at
    if (g.direccion !== f.direction) g.direccion = 'mixto'
    g.ids.push(f.transaction_id)
  }

  return [...mapa.values()].sort((a, b) => b.veces - a.veces || b.total - a.total)
}

/** Redondeo a centavos: sumar floats deja colas de 0.0000001 en el total. */
export function centavos(n: number): number {
  return Math.round(n * 100) / 100
}
