import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ancestros, descendientes, nivelBajo, recalcularRutas, reordenar, rutaNueva, type NodoArbol } from './arbol'

// Un pedazo real del menú del SIA.
const arbol: NodoArbol[] = [
  { id: 1, padreId: null, slug: 'inicio', ruta: 'inicio', orden: 10 },
  { id: 3, padreId: null, slug: 'estructura-sia', ruta: 'estructura-sia', orden: 30 },
  { id: 6, padreId: 3, slug: 'archivo-de-tramite', ruta: 'estructura-sia/archivo-de-tramite', orden: 10 },
  { id: 7, padreId: 6, slug: 'transferencias-primarias', ruta: 'estructura-sia/archivo-de-tramite/transferencias-primarias', orden: 10 },
  { id: 8, padreId: 3, slug: 'archivo-de-concentracion', ruta: 'estructura-sia/archivo-de-concentracion', orden: 20 },
  { id: 23, padreId: null, slug: 'normateca', ruta: 'normateca', orden: 90 },
]

test('renombrar una sección recalcula la ruta de todo su subárbol', () => {
  const r = recalcularRutas(arbol, 3, { slug: 'estructura' })
  assert.ok(r.ok)
  assert.deepEqual(
    r.cambios.map((c) => [c.id, c.rutaNueva]),
    [
      [3, 'estructura'],
      [6, 'estructura/archivo-de-tramite'],
      [7, 'estructura/archivo-de-tramite/transferencias-primarias'],
      [8, 'estructura/archivo-de-concentracion'],
    ],
  )
  assert.equal(r.cambios[0]?.rutaAnterior, 'estructura-sia')
})

test('mover una página arrastra a sus hijas y no toca a nadie más', () => {
  const r = recalcularRutas(arbol, 6, { padreId: null })
  assert.ok(r.ok)
  assert.deepEqual(r.cambios.map((c) => c.rutaNueva), ['archivo-de-tramite', 'archivo-de-tramite/transferencias-primarias'])
})

test('no se puede mover una página dentro de sí misma ni de una descendiente', () => {
  for (const padreId of [3, 6, 7]) {
    const r = recalcularRutas(arbol, 3, { padreId })
    assert.ok(!r.ok && r.error.tipo === 'ciclo', `padre ${padreId}`)
  }
})

test('detecta la ruta duplicada', () => {
  const r = recalcularRutas(arbol, 23, { slug: 'inicio' })
  assert.ok(!r.ok && r.error.tipo === 'ruta_duplicada' && r.error.ruta === 'inicio')
})

test('respeta la profundidad máxima (4 niveles)', () => {
  const profundo = [...arbol, { id: 9, padreId: 7, slug: 'nivel-4', ruta: 'estructura-sia/archivo-de-tramite/transferencias-primarias/nivel-4', orden: 10 }]
  assert.ok(recalcularRutas(profundo, 23, { slug: 'normas' }).ok)
  const r = recalcularRutas(profundo, 23, { padreId: 9 })
  assert.ok(!r.ok && r.error.tipo === 'profundidad')
  assert.equal(nivelBajo(arbol, 7), 4)
  assert.equal(nivelBajo(arbol, null), 1)
})

test('padre inexistente', () => {
  const r = recalcularRutas(arbol, 23, { padreId: 999 })
  assert.ok(!r.ok && r.error.tipo === 'padre_inexistente')
})

test('ancestros, descendientes y ruta nueva', () => {
  const a = ancestros(arbol, 7)
  assert.ok(Array.isArray(a))
  assert.deepEqual(a.map((n) => n.id), [3, 6])
  assert.deepEqual(descendientes(arbol, 3).sort((x, y) => x - y), [6, 7, 8])
  assert.equal(rutaNueva(arbol, 6, 'formatos'), 'estructura-sia/archivo-de-tramite/formatos')
  assert.equal(rutaNueva(arbol, null, 'pada'), 'pada')
})

test('reordenar inserta en la posición y renumera de 10 en 10', () => {
  assert.deepEqual(reordenar(arbol, 23, null, 1), [
    [1, 10],
    [23, 20],
    [3, 30],
  ])
  assert.deepEqual(reordenar(arbol, 8, 3, 0), [
    [8, 10],
    [6, 20],
  ])
  // Un índice fuera de rango va al final.
  assert.deepEqual(reordenar(arbol, 1, null, 99).at(-1), [1, 30])
})
