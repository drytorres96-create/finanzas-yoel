/**
 * Pruebas del lector de respuestas del modelo.
 * Corren sin clave ni red: `node --test lib/prediccion.test.mjs`
 *
 * Lo que se prueba es lo que de verdad falla en producción — que el modelo
 * devuelva markdown, prosa alrededor, JSON roto o campos vacíos — porque de
 * eso depende que la cola siga usable en vez de quedarse colgada.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { leerRespuesta, construirMensaje, SISTEMA, MODELO_POR_DEFECTO } from './prediccion.ts'

test('JSON limpio', () => {
  const r = leerRespuesta('{"etiqueta":"fijo / remesa_cuba","porque":"$100 el día del cheque"}')
  assert.equal(r.etiqueta, 'fijo / remesa_cuba')
  assert.equal(r.porque, '$100 el día del cheque')
})

test('envuelto en markdown', () => {
  const r = leerRespuesta('```json\n{"etiqueta":"reembolso / bill_compartido","porque":"entra de Zaidys"}\n```')
  assert.equal(r.etiqueta, 'reembolso / bill_compartido')
})

test('markdown sin etiqueta de lenguaje', () => {
  const r = leerRespuesta('```\n{"etiqueta":"variable / comercio","porque":"compra suelta"}\n```')
  assert.equal(r.etiqueta, 'variable / comercio')
})

test('prosa alrededor del JSON', () => {
  const r = leerRespuesta(
    'Claro, aquí está:\n{"etiqueta":"transferencia / propia","porque":"es él mismo"}\nEspero que ayude.'
  )
  assert.equal(r.etiqueta, 'transferencia / propia')
})

test('JSON roto devuelve null para que entre el respaldo', () => {
  assert.equal(leerRespuesta('{"etiqueta": "fijo",'), null)
})

test('texto sin JSON devuelve null', () => {
  assert.equal(leerRespuesta('No estoy seguro de esta transacción.'), null)
})

test('cadena vacía devuelve null', () => {
  assert.equal(leerRespuesta(''), null)
})

test('etiqueta vacía se trata como fallo, no como etiqueta válida', () => {
  assert.equal(leerRespuesta('{"etiqueta":"   ","porque":"algo"}'), null)
})

test('sin campo porque no rompe: se devuelve vacío y quien llama pone el respaldo', () => {
  const r = leerRespuesta('{"etiqueta":"fijo / renta"}')
  assert.equal(r.etiqueta, 'fijo / renta')
  assert.equal(r.porque, '')
})

test('tipos no-string se rechazan en vez de colarse como objeto', () => {
  assert.equal(leerRespuesta('{"etiqueta":{"a":1},"porque":"x"}'), null)
  const r = leerRespuesta('{"etiqueta":"fijo","porque":42}')
  assert.equal(r.porque, '')
})

test('el mensaje lleva monto, descripción y los cheques', () => {
  const m = construirMensaje(
    { posted_at: '2026-08-04', amount: 100, direction: 'debit', raw_description: 'Zelle to Hector' },
    [],
    ['2026-07-21', '2026-08-04']
  )
  assert.match(m, /\$100\.00/)
  assert.match(m, /Zelle to Hector/)
  assert.match(m, /salida/)
  assert.match(m, /2026-08-04/)
})

test('el sistema fija las reglas que no se pueden violar', () => {
  assert.match(SISTEMA, /lista de ingresos es CERRADA/)
  assert.match(SISTEMA, /NO son ingreso/)
  assert.match(SISTEMA, /NO inventes/)
})

test('el modelo por defecto es un identificador vigente', () => {
  assert.equal(MODELO_POR_DEFECTO, 'claude-sonnet-5')
})
