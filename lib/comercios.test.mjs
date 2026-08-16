import { test } from 'node:test'
import assert from 'node:assert/strict'
import { normalizarComercio, escaparRegex, agruparPorComercio } from './comercios.ts'

test('quita el código de pedido de Amazon', () => {
  assert.equal(normalizarComercio('AMAZON MKTPL*BS6E27XF0', ''), 'AMAZON MKTPL')
  assert.equal(normalizarComercio('Amazon.com*9W6GI7XJ3', ''), 'AMAZON')
  assert.equal(normalizarComercio('AMAZON MKTPL*NI5E07XE3', ''), 'AMAZON MKTPL')
})

test('los distintos negocios de Amazon NO se funden en uno', () => {
  // Prime es una suscripción y la farmacia es salud: categorías distintas.
  assert.notEqual(
    normalizarComercio('AMAZON PRIME*5S0LB1573', ''),
    normalizarComercio('AMZNPharma', '')
  )
})

test('quita el número de tienda', () => {
  assert.equal(normalizarComercio('PUBLIX #1384', ''), 'PUBLIX')
  assert.equal(normalizarComercio('WM SUPERCENTER #5882', ''), 'WM SUPERCENTER')
  assert.equal(normalizarComercio('SAMS CLUB #8157', ''), 'SAMS CLUB')
})

test('quita pasarela, teléfono, estado y fecha en el mismo cargo', () => {
  assert.equal(normalizarComercio('PP*SPOTIFY*P4297ED0A7 203-318-9708 NY 05/19', ''), 'SPOTIFY')
  assert.equal(normalizarComercio('APPLE.COM/BILL 866-712-7753 CA 07/30', ''), 'APPLE.COM/BILL')
})

test('quita el sufijo de sucursal y el identificador ACH', () => {
  assert.equal(normalizarComercio('WATERS CARWASH - PALM SPR', ''), 'WATERS CARWASH')
  assert.equal(normalizarComercio('SUNPASS*ACC136315098', ''), 'SUNPASS')
  assert.equal(
    normalizarComercio('PAYPAL RETRY PYMT UPWORK WEB ID: PAYPALSI77', ''),
    'PAYPAL UPWORK'
  )
})

test('la pasarela no se queda con el nombre del comercio', () => {
  // ABC Financial cobra por Planet Fitness; el comercio es Planet Fitness.
  assert.equal(
    normalizarComercio('ABC*PLANET FITNESS DIX 561-5470104 FL 06/17', ''),
    'PLANET FITNESS DIX'
  )
  assert.equal(normalizarComercio('GOV*FL DMV', ''), 'FL DMV')
  assert.equal(normalizarComercio('TEB*SOLEMAR PSYCHIATRY LL', ''), 'SOLEMAR PSYCHIATRY LL')
  assert.equal(normalizarComercio('TST* LOLA BAR', ''), 'LOLA BAR')
  assert.equal(normalizarComercio('NIC*-MYDMVPORTAL', ''), 'MYDMVPORTAL')
})

test('UBER no se confunde con una pasarela de tres letras', () => {
  assert.equal(normalizarComercio('UBER   *TRIP', ''), 'UBER *TRIP')
})

test('un asterisco sin dígitos detrás no es código de pedido', () => {
  // "SUBSCR" dice qué se compró; "5N0DE79R1" no dice nada.
  assert.match(normalizarComercio('INSTACART*SUBSCR', ''), /SUBSCR/)
  assert.equal(normalizarComercio('Amazon Digit*5N0DE79R1', ''), 'AMAZON DIGIT')
})

test('los ACH del mismo emisor caen en un solo grupo', () => {
  const a = normalizarComercio('CAPITAL ONE MOBILE PMT CA02CB02B35A5D8 WEB ID: 9279744380', '')
  const b = normalizarComercio('CAPITAL ONE CRCARDPMT CA054BD5CBF45AD WEB ID: 9541719318', '')
  assert.equal(a, 'CAPITAL ONE')
  assert.equal(b, 'CAPITAL ONE')

  const c = normalizarComercio('ATRESMEDIA PURCHASE 1051417705243 WEB ID: 770510487C', '')
  const d = normalizarComercio('ATRESMEDIA RETRY PYMT 1052106210851 WEB ID: 770510487C', '')
  assert.equal(c, 'ATRESMEDIA')
  assert.equal(d, 'ATRESMEDIA')
})

test('quita el código de referencia final pero no un nombre', () => {
  assert.equal(normalizarComercio('GOLDEN CORRAL 2457', ''), 'GOLDEN CORRAL')
  assert.equal(normalizarComercio('TARGET T-2092', ''), 'TARGET')
  assert.equal(normalizarComercio('SUNOCO 0164078801', ''), 'SUNOCO')
  // "US" no es un código de estado, así que se queda: es parte del rótulo.
  assert.equal(normalizarComercio('OLD NAVY US 7208', ''), 'OLD NAVY US')
  // "BELVEDERE" no lleva dígitos: es parte del nombre, no una referencia.
  assert.equal(normalizarComercio('EXXON 901 BELVEDERE GA', ''), 'EXXON 901 BELVEDERE')
})

test('cae a la descripción del banco cuando no hay merchant', () => {
  assert.equal(normalizarComercio(null, 'WINN-DIXIE   #0309'), 'WINN-DIXIE')
  assert.equal(normalizarComercio('   ', 'GOLDEN CORRAL 2457'), 'GOLDEN CORRAL')
})

test('nunca devuelve vacío', () => {
  assert.equal(normalizarComercio(null, null), 'SIN NOMBRE')
  assert.equal(normalizarComercio('#4821', ''), '#4821')
})

test('escapa los metacaracteres del nombre', () => {
  assert.equal(escaparRegex('APPLE.COM/BILL'), 'APPLE\\.COM/BILL')
  assert.equal(escaparRegex('UBER *ONE'), 'UBER \\*ONE')
})

const tx = (id, merchant, amount, posted_at, direction = 'debit') => ({
  transaction_id: id,
  posted_at,
  amount,
  direction,
  merchant,
  raw_description: merchant,
})

test('agrupa, suma y ordena por lo que más decisiones ahorra', () => {
  const g = agruparPorComercio([
    tx('1', 'AMAZON MKTPL*AAA1111', 10, '2026-03-01'),
    tx('2', 'AMAZON MKTPL*BBB2222', 30, '2026-05-02'),
    tx('3', 'AMAZON MKTPL*CCC3333', 20, '2026-04-03'),
    tx('4', 'SHEIN.COM', 500, '2026-07-18'),
  ])

  assert.equal(g.length, 2)
  assert.equal(g[0].clave, 'AMAZON MKTPL') // 3 veces gana aunque SHEIN mueva más
  assert.equal(g[0].veces, 3)
  assert.equal(g[0].total, 60)
  assert.equal(g[0].min, 10)
  assert.equal(g[0].max, 30)
  assert.equal(g[0].desde, '2026-03-01')
  assert.equal(g[0].hasta, '2026-05-02')
  assert.deepEqual(g[0].ids, ['1', '2', '3'])
  assert.equal(g[1].clave, 'SHEIN')
})

test('marca mixto el comercio que cobra y devuelve', () => {
  const g = agruparPorComercio([
    tx('1', 'TARGET T-2092', 40, '2026-08-04', 'debit'),
    tx('2', 'TARGET T-2092', 12, '2026-08-09', 'credit'),
  ])
  assert.equal(g.length, 1)
  assert.equal(g[0].direccion, 'mixto')
})

test('a igualdad de repeticiones manda el monto', () => {
  const g = agruparPorComercio([
    tx('1', 'CAFE A', 5, '2026-01-01'),
    tx('2', 'CELIMAR PLUS INC', 300, '2026-01-02'),
  ])
  assert.equal(g[0].clave, 'CELIMAR PLUS')
})
