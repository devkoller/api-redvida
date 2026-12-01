import { test } from 'node:test'
import assert from 'node:assert/strict'
import { buscar, construirFoto, noticiasDe, normalizarRuta, resolverRuta, sitemap } from './construir'
import { archivos, paginas, redirecciones, sitio, SHA_LOGO } from './fixtures.test-util'

const foto = construirFoto(sitio, paginas, archivos, redirecciones, 0)

test('el menú respeta jerarquía, orden y "en menú"; inicio vive en la raíz', () => {
  assert.deepEqual(
    foto.menu.map((n) => [n.titulo, n.ruta, n.hijos.length]),
    [
      ['Inicio', '', 0],
      ['Estructura SIA', 'estructura-sia', 1],
      ['CGCA', 'cgca', 0],
    ],
  )
  assert.equal(foto.menu[1]?.hijos[0]?.hijos[0]?.titulo, 'Transferencias Primarias')
  assert.ok(!foto.menu.some((n) => n.titulo === 'Oculta'))
})

test('la página de inicio se sirve en "/" y su ruta propia redirige ahí', () => {
  const r = resolverRuta(foto, '')
  assert.ok(r.tipo === 'pagina' && r.pagina.id === 1 && r.pagina.ruta === '')
  assert.deepEqual(resolverRuta(foto, '/inicio/'), { tipo: 'redireccion', destino: '' })
})

test('una página trae ancestros, archivos y páginas enlazadas; descarta bloques inválidos', () => {
  const r = resolverRuta(foto, 'estructura-sia/archivo-de-tramite/transferencias-primarias')
  assert.ok(r.tipo === 'pagina')
  assert.deepEqual(r.pagina.ancestros.map((a) => a.titulo), ['Estructura SIA', 'Archivo de Trámite'])

  const cgca = resolverRuta(foto, 'CGCA')
  assert.ok(cgca.tipo === 'pagina')
  assert.equal(cgca.pagina.bloques.length, 2, 'el bloque "video" no valida y no se sirve')
  assert.deepEqual(Object.keys(cgca.pagina.archivos), ['10'], 'el archivo 99 no es público: no viaja')
  assert.equal(cgca.pagina.paginas[6]?.ruta, 'estructura-sia/archivo-de-tramite')
  assert.equal(foto.paginasPorId.get(15)?.descartados, 1)
})

test('redirecciones: rutas viejas del Google Site con acentos y codificadas', () => {
  for (const vieja of ['estructura-sia/archivo-de-trámite', 'estructura-sia/archivo-de-tr%C3%A1mite', '/Estructura-SIA/Archivo-de-Trámite/']) {
    assert.deepEqual(resolverRuta(foto, vieja), { tipo: 'redireccion', destino: 'estructura-sia/archivo-de-tramite' }, vieja)
  }
  assert.deepEqual(resolverRuta(foto, 'inicio-viejo'), { tipo: 'redireccion', destino: '' })
  assert.deepEqual(resolverRuta(foto, 'no-existe'), { tipo: 'no_existe' })
})

test('normalizarRuta tolera % sueltos', () => {
  assert.equal(normalizarRuta('100%-real'), '100%-real')
})

test('buscador: sin acentos, todas las palabras, títulos primero, y archivos con su página', () => {
  const r = buscar(foto, 'clasificacion')
  assert.deepEqual(r.paginas.map((p) => p.id), [15])
  assert.equal(r.archivos[0]?.id, 10)
  assert.equal(r.archivos[0]?.paginaRuta, 'cgca')
  assert.deepEqual(buscar(foto, 'hospital civil').paginas.map((p) => p.ruta), [''])
  assert.deepEqual(buscar(foto, 'x'), { paginas: [], archivos: [] }, 'mínimo 2 letras')
})

test('el logo del sitio sale de los archivos públicos', () => {
  assert.equal(foto.sitio.logo?.sha256, SHA_LOGO)
  assert.equal(foto.sitio.logo?.altTexto, 'Logo SIA')
})

test('sitemap con la raíz y las rutas codificadas', () => {
  const xml = sitemap(foto, 'https://sia.hcg.gob.mx')
  assert.match(xml, /<loc>https:\/\/sia\.hcg\.gob\.mx\/<\/loc><lastmod>2026-10-06<\/lastmod>/)
  assert.match(xml, /<loc>https:\/\/sia\.hcg\.gob\.mx\/estructura-sia\/archivo-de-tramite<\/loc>/)
  assert.equal((xml.match(/<url>/g) ?? []).length, paginas.length)
})

test('RedVida: noticias de un origen, de la más reciente a la más antigua, con su portada', () => {
  const base = paginas[0]!
  const hijas = [
    { ...base, pagina_id: 901, padre_id: 900, ruta: 'noticias/vieja', slug: 'vieja', titulo: 'Vieja', es_inicio: 0, plantilla: 'noticia', fecha_nota: '2026-01-10' },
    { ...base, pagina_id: 902, padre_id: 900, ruta: 'noticias/nueva', slug: 'nueva', titulo: 'Nueva', es_inicio: 0, plantilla: 'noticia', fecha_nota: '2026-11-20', imagen_archivo_id: archivos[0]!.archivo_id, descripcion: 'Breve' },
    { ...base, pagina_id: 903, padre_id: 900, ruta: 'noticias/normal', slug: 'normal', titulo: 'No es noticia', es_inicio: 0, plantilla: null },
  ]
  const f = construirFoto(sitio, [...paginas, ...hijas], archivos, redirecciones, 0)
  const { noticias, archivos: portadas } = noticiasDe(f, [900])
  assert.deepEqual(noticias[900]?.map((n) => n.titulo), ['Nueva', 'Vieja'])
  assert.equal(noticias[900]?.[0]?.resumen, 'Breve')
  assert.ok(portadas[archivos[0]!.archivo_id])
})
