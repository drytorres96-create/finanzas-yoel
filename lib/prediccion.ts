/** Lógica pura del clasificador: construcción del prompt y lectura de la
 *  respuesta del modelo. Separada de la ruta para poder probarla sin red. */

export type Prediccion = {
  etiqueta: string
  porque: string
  fuente: 'anthropic' | 'reglas'
  modelo?: string
}

export const MODELO_POR_DEFECTO = 'claude-sonnet-5'

export type ReglaCtx = {
  name: string
  description: string | null
  counterparty_pattern: string | null
  direction: string | null
  amount_min: number | null
  amount_max: number | null
  timing: string | null
  result_type: string
  result_subtype: string | null
  notes: string | null
}

export type TxCtx = {
  posted_at: string
  amount: number | string
  direction: string
  raw_description: string
}

export const SISTEMA = `Eres el clasificador del sistema de finanzas personales de Yoel. Recibes UNA transacción y las reglas vigentes, y devuelves la clasificación más probable.

Reglas del dominio que no puedes violar:
- Los reembolsos que recibe de Dairon o Zaidys por bills compartidos NO son ingreso: reducen el gasto del bill asociado.
- Los Zelle entrantes de "Yoel Torres" o "Yoel Consuegra" son él mismo moviendo dinero entre Capital One y Chase: transferencia propia, ni ingreso ni gasto.
- La lista de ingresos es CERRADA: solo Yanuvia (W2) y Handshake AI (1099). Cualquier otro depósito recurrente es passthrough, reembolso o transferencia propia, nunca ingreso.
- Si el memo nombra a un tercero además de la contraparte, el destinatario real es dudoso: dilo en vez de asumir.
- El apartado del 1099 se calcula sobre el 100% del depósito aunque parte sea de Dairon.
- Si no encaja limpio en ninguna regla, dilo. NO inventes un concepto.

Responde SOLO con JSON válido, sin markdown y sin texto alrededor:
{"etiqueta":"<tipo> / <subtipo>, 6 palabras máximo, en español","porque":"<una frase, máximo 22 palabras, citando el dato concreto que decide: el monto, la fecha relativa al cheque, o la contraparte>"}`

export function construirMensaje(t: TxCtx, reglas: ReglaCtx[], cheques: string[]): string {
  return `REGLAS VIGENTES (por orden de prioridad):
${JSON.stringify(reglas, null, 1)}

TRANSACCIÓN:
fecha: ${t.posted_at}
dirección: ${t.direction === 'debit' ? 'salida' : 'entrada'}
monto: $${Number(t.amount).toFixed(2)}
descripción original: ${t.raw_description}

Los cheques de Yanuvia caen martes alternos: ${cheques.join(', ')}.
El "segundo cheque del mes" es el segundo que cae dentro de ese mes calendario.`
}

/**
 * Lee la respuesta del modelo. Tolera markdown alrededor, JSON con texto
 * antes o después, y campos ausentes. Devuelve null si no hay nada usable
 * — quien llama decide el respaldo.
 */
export function leerRespuesta(texto: string): { etiqueta: string; porque: string } | null {
  if (!texto) return null

  let limpio = texto.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim()

  // Si el modelo envolvió el JSON en prosa, se rescata el primer objeto.
  if (!limpio.startsWith('{')) {
    const desde = limpio.indexOf('{')
    const hasta = limpio.lastIndexOf('}')
    if (desde === -1 || hasta <= desde) return null
    limpio = limpio.slice(desde, hasta + 1)
  }

  try {
    const p = JSON.parse(limpio) as { etiqueta?: unknown; porque?: unknown }
    const etiqueta = typeof p.etiqueta === 'string' ? p.etiqueta.trim() : ''
    if (!etiqueta) return null
    const porque = typeof p.porque === 'string' ? p.porque.trim() : ''
    return { etiqueta, porque }
  } catch {
    return null
  }
}

/* ═══════════════════════════════════════════════════════════════
   INTERPRETACIÓN DE TEXTO LIBRE

   Yoel escribe con sus palabras ("le pagué la comida de la quincena a
   Dairon") y el modelo lo convierte en una etiqueta reutilizable.

   Lo más importante de este prompt no es entender la frase — eso es fácil —
   sino REUTILIZAR el subtipo que ya existe. Si cada corrección inventa un
   slug nuevo, el contador de confirmaciones nunca llega al umbral y ninguna
   regla se vuelve fija. Esa es la diferencia entre un sistema que aprende y
   uno que solo archiva.
   ═══════════════════════════════════════════════════════════════ */

export type Interpretacion = {
  type: string
  subtype: string
  etiqueta: string
  recurrente: boolean
  contraparte: string | null
  porque: string
}

export const TIPOS_VALIDOS = [
  'fijo',
  'variable',
  'reembolso',
  'transferencia',
  'passthrough',
  'ingreso_1099',
  'ingreso_w2',
  'desconocido',
] as const

export const SISTEMA_INTERPRETE = `Conviertes la explicación en lenguaje natural de Yoel sobre una transacción suya en una etiqueta reutilizable para su sistema de finanzas.

REGLA MÁS IMPORTANTE: si la explicación encaja con un subtipo que YA EXISTE en la lista que te doy, DEVUELVE ESE SUBTIPO EXACTO, carácter por carácter. No inventes una variante. "la comida de la quincena", "compra quincenal" y "el mercado con Dairon" son todos el mismo concepto: si ya existe comida_quincenal, ese es. Solo crea un subtipo nuevo cuando de verdad no haya ninguno parecido.

El sistema cuenta cuántas veces se confirma cada subtipo para decidir cuándo convertirlo en regla automática. Un slug nuevo por cada corrección rompe ese conteo y el sistema nunca aprende.

TIPOS válidos, elige uno:
- fijo: gasto recurrente y previsible (renta, remesa, comida quincenal, préstamos, bills)
- variable: gasto puntual o que cambia mucho
- reembolso: dinero que ENTRA devolviendo algo que Yoel pagó. NUNCA es ingreso
- transferencia: movimiento entre cuentas propias. Ni ingreso ni gasto
- passthrough: dinero que solo pasa por su cuenta y no es suyo
- ingreso_1099: Handshake AI. ingreso_w2: Yanuvia. Ninguna otra fuente es ingreso
- desconocido: solo si la explicación no permite decidir

recurrente = true si esto va a repetirse con parecida periodicidad; false si fue una vez.

Responde SOLO con JSON válido, sin markdown:
{"type":"<uno de la lista>","subtype":"<snake_case, sin tildes, máximo 4 palabras>","etiqueta":"<nombre legible, máximo 6 palabras, en español>","recurrente":true|false,"contraparte":"<nombre de la persona o comercio, o null>","porque":"<una frase de máximo 18 palabras explicando qué entendiste>"}`

export function construirMensajeInterprete(
  t: TxCtx,
  texto: string,
  subtiposExistentes: { subtype: string; etiqueta: string; ejemplo: string | null }[]
): string {
  return `SUBTIPOS QUE YA EXISTEN (reutiliza uno si encaja):
${
  subtiposExistentes.length
    ? subtiposExistentes
        .map(
          (s) =>
            `- ${s.subtype} — "${s.etiqueta}"${s.ejemplo ? ` (Yoel lo describió como: "${s.ejemplo}")` : ''}`
        )
        .join('\n')
    : '(ninguno todavía)'
}

TRANSACCIÓN:
fecha: ${t.posted_at}
dirección: ${t.direction === 'debit' ? 'salida de dinero' : 'entrada de dinero'}
monto: $${Number(t.amount).toFixed(2)}
descripción del banco: ${t.raw_description}

LO QUE DICE YOEL QUE FUE:
"${texto}"`
}

/* ═══════════════════════════════════════════════════════════════
   INTERPRETACIÓN DE UN COMERCIO ENTERO

   Mismas reglas que arriba, pero la pregunta no es "¿qué fue este cargo?"
   sino "¿qué es este comercio para ti?". La respuesta cierra todas sus
   compras de una vez, así que la etiqueta tiene que servir también para las
   que vengan mañana.
   ═══════════════════════════════════════════════════════════════ */

export const SISTEMA_INTERPRETE_COMERCIO = `${SISTEMA_INTERPRETE}

AQUÍ NO CLASIFICAS UN CARGO SUELTO: clasificas TODAS las compras de un mismo comercio a la vez, incluidas las que todavía no han ocurrido. La etiqueta tiene que describir el comercio, no una compra concreta. Si el comercio cobra cosas muy distintas, elige el concepto que cubra la mayoría y no te inventes precisión que no tienes.

recurrente = true solo si el comercio cobra con periodicidad y montos parecidos (una suscripción). Un comercio donde a veces gasta $6 y a veces $400 NO es recurrente.`

export type GrupoCtx = {
  clave: string
  veces: number
  total: number
  min: number
  max: number
  desde: string
  hasta: string
  direccion: string
  ejemplo: string
}

export function construirMensajeComercio(
  g: GrupoCtx,
  texto: string,
  subtiposExistentes: { subtype: string; etiqueta: string; ejemplo: string | null }[]
): string {
  const money = (v: number) => `$${v.toFixed(2)}`
  return `SUBTIPOS QUE YA EXISTEN (reutiliza uno si encaja):
${
  subtiposExistentes.length
    ? subtiposExistentes
        .map(
          (s) =>
            `- ${s.subtype} — "${s.etiqueta}"${s.ejemplo ? ` (Yoel lo describió como: "${s.ejemplo}")` : ''}`
        )
        .join('\n')
    : '(ninguno todavía)'
}

COMERCIO: ${g.clave}
así lo manda el banco: ${g.ejemplo}
${g.veces} movimiento${g.veces === 1 ? '' : 's'} entre ${g.desde} y ${g.hasta}
${
  g.direccion === 'credit'
    ? 'todos son dinero que ENTRA'
    : g.direccion === 'mixto'
      ? 'unos son cargos y otros devoluciones'
      : 'todos son dinero que SALE'
}
total ${money(g.total)} · desde ${money(g.min)} hasta ${money(g.max)} por movimiento

LO QUE DICE YOEL QUE ES ESTE COMERCIO:
"${texto}"`
}

const slugificar = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40)

/** Lee la interpretación y la normaliza. Devuelve null si no hay nada usable. */
export function leerInterpretacion(texto: string): Interpretacion | null {
  const base = leerRespuestaJson(texto)
  if (!base) return null

  const tipo = String(base.type ?? '').trim()
  const subtypeCrudo = String(base.subtype ?? '').trim()
  if (!subtypeCrudo) return null

  return {
    type: (TIPOS_VALIDOS as readonly string[]).includes(tipo) ? tipo : 'variable',
    subtype: slugificar(subtypeCrudo) || 'sin_clasificar',
    etiqueta: String(base.etiqueta ?? subtypeCrudo).trim().slice(0, 60),
    recurrente: base.recurrente === true,
    contraparte:
      typeof base.contraparte === 'string' && base.contraparte.trim()
        ? base.contraparte.trim().slice(0, 60)
        : null,
    porque: typeof base.porque === 'string' ? base.porque.trim().slice(0, 200) : '',
  }
}

/** Extractor de JSON compartido: tolera markdown y prosa alrededor. */
export function leerRespuestaJson(texto: string): Record<string, unknown> | null {
  if (!texto) return null
  let limpio = texto.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim()
  if (!limpio.startsWith('{')) {
    const d = limpio.indexOf('{')
    const h = limpio.lastIndexOf('}')
    if (d === -1 || h <= d) return null
    limpio = limpio.slice(d, h + 1)
  }
  try {
    const p = JSON.parse(limpio)
    return typeof p === 'object' && p !== null ? (p as Record<string, unknown>) : null
  } catch {
    return null
  }
}
