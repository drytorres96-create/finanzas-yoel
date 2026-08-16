/**
 * Pruebas del agente que corren sin red ni clave: `npm test`.
 *
 * Se prueba lo que de verdad puede hacer daño — que un texto del usuario
 * rompa el filtro de PostgREST, que el margen se calcule sin restar el
 * apartado del 1099, o que el salto de mes descoloque una fecha.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { limpiarTermino, sumarDias, proyectarMargen } from './agente/herramientas.ts'
import { ESQUEMAS } from './agente/herramientas.ts'
import { sistemaAgente, SISTEMA_DOCUMENTO } from './agente/sistema.ts'

test('un término con comas no puede romper el filtro or', () => {
  assert.equal(limpiarTermino('publix,merchant.ilike.%x%'), 'publix merchant.ilike. x')
  assert.equal(limpiarTermino("o'brien (2)"), 'o brien  2')
  assert.equal(limpiarTermino(null), '')
})

test('el término se recorta a 40 caracteres', () => {
  assert.equal(limpiarTermino('a'.repeat(80)).length, 40)
})

test('sumarDias cruza el fin de mes y el fin de año', () => {
  assert.equal(sumarDias('2026-08-30', 3), '2026-09-02')
  assert.equal(sumarDias('2026-12-28', 14), '2027-01-11')
  assert.equal(sumarDias('2026-03-01', -1), '2026-02-28')
})

test('el margen resta el apartado del 1099 antes de la compra', () => {
  const r = proyectarMargen({ liquido: 1000, apartado1099: 664.26, comprometido: 354, compra: 250 })
  assert.equal(r.margen_antes_de_la_compra, -18.26)
  assert.equal(r.margen_despues_de_la_compra, -268.26)
  assert.equal(r.entra_en_negativo, true)
})

test('una compra que cabe no se marca como negativa', () => {
  const r = proyectarMargen({ liquido: 3000, apartado1099: 500, comprometido: 400, compra: 250 })
  assert.equal(r.margen_despues_de_la_compra, 1850)
  assert.equal(r.entra_en_negativo, false)
})

test('todas las herramientas declaran esquema válido', () => {
  assert.ok(ESQUEMAS.length >= 5)
  for (const e of ESQUEMAS) {
    assert.ok(e.name && e.description.length > 40, `descripción pobre en ${e.name}`)
    assert.equal(e.input_schema.type, 'object')
  }
})

test('el sistema lleva la fecha de hoy y la regla de no inventar', () => {
  const s = sistemaAgente('2026-08-16')
  assert.match(s, /2026-08-16/)
  assert.match(s, /Nunca escribas una cifra/)
})

test('el lector de documentos tiene prohibido copiar datos sensibles', () => {
  assert.match(SISTEMA_DOCUMENTO, /IGNORA por completo el número de seguro social/)
  assert.match(SISTEMA_DOCUMENTO, /NUNCA adivines/)
})

test('las acciones rechazan parámetros rotos', async () => {
  const { validarAccion } = await import('./agente/acciones.ts')
  assert.equal(validarAccion('cambiar_meta_ahorro', { objetivo: 4000 }), null)
  assert.ok(validarAccion('cambiar_meta_ahorro', { objetivo: -5 }))
  assert.ok(validarAccion('cambiar_meta_ahorro', { objetivo: 'mucho' }))
  assert.equal(
    validarAccion('registrar_movimiento', {
      fecha: '2026-08-16', monto: 120, direction: 'credit', descripcion: 'pago en efectivo',
    }),
    null
  )
  assert.ok(validarAccion('registrar_movimiento', { fecha: '16/08/2026', monto: 120, direction: 'credit', descripcion: 'x' }))
  assert.ok(validarAccion('registrar_movimiento', { fecha: '2026-08-16', monto: 0, direction: 'credit', descripcion: 'x' }))
  assert.ok(validarAccion('accion_inventada', {}))
})

test('el resumen de una propuesta dice qué va a pasar', async () => {
  const { resumirAccion } = await import('./agente/acciones.ts')
  assert.match(resumirAccion('cambiar_meta_ahorro', { objetivo: 4000 }), /\$4,000/)
  assert.match(
    resumirAccion('registrar_movimiento', {
      fecha: '2026-08-16', monto: 120, direction: 'credit', descripcion: 'venta',
    }),
    /Registrar ingreso.*\$120/
  )
})

test('las herramientas de escritura existen y solo proponen', () => {
  const nombres = ESQUEMAS.map((e) => e.name)
  for (const n of ['proponer_cambio_meta', 'proponer_movimiento', 'proponer_guardar_analisis']) {
    assert.ok(nombres.includes(n), `falta ${n}`)
  }
})
