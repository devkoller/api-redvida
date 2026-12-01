import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { anioDesdeNombre, nombreUtf8, tituloDesdeNombre } from './archivos.service'
import { detectarTipo, resolverDentroDeRaiz, rutaPrivada } from './storage.service'

const pdf = (cola = '\n%%EOF\n') => Buffer.from(`%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>${cola}`, 'latin1')
// PNG mínimo de 1x1 (firma + IHDR).
const png = Buffer.from(
  '89504e470d0a1a0a0000000d4948445200000001000000010806000000' + '1f15c4890000000d49444154789c626001000000ffff03000006000557bfabd40000000049454e44ae426082',
  'hex',
)

test('detecta por contenido: PDF y PNG sí', async () => {
  assert.deepEqual(await detectarTipo(pdf(), 'x.pdf'), { extension: 'pdf', mime: 'application/pdf' })
  assert.equal((await detectarTipo(png, 'foto.jpg')).extension, 'png', 'la extensión del nombre no importa')
})

test('rechaza un ejecutable renombrado a .pdf y un PDF truncado', async () => {
  const exe = Buffer.concat([Buffer.from('MZ'), Buffer.alloc(200)])
  await assert.rejects(detectarTipo(exe, 'CADIDO.pdf'), /no es un tipo de archivo permitido/)
  await assert.rejects(detectarTipo(pdf(''), 'roto.pdf'), /incompleto o dañado/)
  await assert.rejects(detectarTipo(Buffer.from('<html><script>alert(1)</script></html>'), 'a.pdf'), /no es un tipo/)
})

test('un .doc/.xls viejo recibe un mensaje que dice qué hacer', async () => {
  // Cabecera OLE2/CFB de Office 97-2003.
  const cfb = Buffer.concat([Buffer.from('d0cf11e0a1b11ae1', 'hex'), Buffer.alloc(600)])
  await assert.rejects(detectarTipo(cfb, 'FORMATO.doc'), /formato de Office antiguo/)
})

test('ninguna ruta escapa de la raíz', async () => {
  const raiz = await mkdtemp(path.join(tmpdir(), 'mic-'))
  assert.equal(resolverDentroDeRaiz('archivos/1/ab/x.pdf', raiz), path.join(raiz, 'archivos/1/ab/x.pdf'))
  for (const malo of ['../fuera.pdf', 'archivos/../../etc/passwd', '/etc/passwd', '']) {
    assert.throws(() => resolverDentroDeRaiz(malo, raiz), /Ruta de archivo inválida/, malo)
  }
  assert.throws(() => rutaPrivada(1, '../../x', 'pdf'), /Huella/)
  assert.equal(rutaPrivada(7, 'a'.repeat(64), 'pdf'), `archivos/7/aa/${'a'.repeat(64)}.pdf`)
})

test('título y año a partir de los nombres reales del Google Site', () => {
  assert.equal(tituloDesdeNombre('CGCA_2024..pdf'), 'CGCA 2024')
  assert.equal(tituloDesdeNombre('1. GUIA PARA LA INTEGRACION DE EXPEDIENTES (1) (2).pdf'), '1. GUIA PARA LA INTEGRACION DE EXPEDIENTES')
  assert.equal(tituloDesdeNombre('CADIDO_2025 PUBLICADO.pdf.crdownload.pdf'), 'CADIDO 2025 PUBLICADO')
  assert.equal(anioDesdeNombre('CGCA_2024..pdf'), 2024)
  assert.equal(anioDesdeNombre('PRESENTACION INTEGRACION DE EXPEDIENTE 260602.pptx'), null, '260602 no es un año')
  assert.equal(anioDesdeNombre('EXP. HCG.CGD 2C.06.00.06 12-2025.pdf'), 2025)
  assert.equal(anioDesdeNombre('Reglamento Hospital San Miguél de Belén 1894.pdf'), null)
})

test('repara nombres UTF-8 que multer entrega como latin1', () => {
  const comoLlega = Buffer.from('Guía_Simple_ de_ Archivo_2026.pdf', 'utf8').toString('latin1')
  assert.equal(nombreUtf8(comoLlega), 'Guía_Simple_ de_ Archivo_2026.pdf')
  assert.equal(nombreUtf8('sin-acentos.pdf'), 'sin-acentos.pdf')
})

test('RedVida: Office moderno por las rutas del ZIP, sin file-type', async () => {
  const zip = (...rutas: string[]) => Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.from(`xxxxxxxx[Content_Types].xml${rutas.join('')}`, 'latin1')])
  assert.equal((await detectarTipo(zip('word/document.xml'), 'a.docx')).extension, 'docx')
  assert.equal((await detectarTipo(zip('xl/workbook.xml'), 'a.xlsx')).extension, 'xlsx')
  assert.equal((await detectarTipo(zip('ppt/presentation.xml'), 'a.pptx')).extension, 'pptx')
  await assert.rejects(detectarTipo(zip('otra/cosa.txt'), 'a.zip'))
  await assert.rejects(detectarTipo(Buffer.from('MZ\x90\x00\x03\x00\x00\x00\x04\x00\x00\x00', 'latin1'), 'programa.pdf'))
})
