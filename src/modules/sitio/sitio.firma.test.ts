import { test } from 'node:test'
import assert from 'node:assert/strict'
import { firmarSitio, verificarFirma } from './sitio.firma'

test('la firma vale para su sitio y mientras no caduque', () => {
  const ahora = Date.now()
  const f = firmarSitio(5, ahora)
  assert.ok(verificarFirma(5, f.exp, f.firma, ahora))
  assert.ok(verificarFirma(5, String(f.exp), f.firma, ahora + 10 * 60_000))
  assert.equal(verificarFirma(6, f.exp, f.firma, ahora), false, 'otro sitio')
  assert.equal(verificarFirma(5, f.exp, f.firma, f.exp + 1), false, 'caducada')
  assert.equal(verificarFirma(5, f.exp + 60_000, f.firma, ahora), false, 'exp alterado')
  assert.equal(verificarFirma(5, f.exp, `${f.firma}x`, ahora), false, 'firma alterada')
  assert.equal(verificarFirma(5, f.exp, undefined, ahora), false)
  assert.equal(verificarFirma(5, 'nan', f.firma, ahora), false)
})

test('no acepta caducidades absurdamente lejanas', () => {
  const ahora = Date.now()
  assert.equal(verificarFirma(5, ahora + 24 * 60 * 60_000, 'x', ahora), false)
})
