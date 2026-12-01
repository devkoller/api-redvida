import { createHash, randomUUID } from 'node:crypto'
import { createReadStream, type ReadStream } from 'node:fs'
import { mkdir, rename, stat, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { PDFDocument } from 'pdf-lib'
import sharp from 'sharp'
import type { ExtensionArchivo } from '@redvida/bloques'
import { environment } from '@/config/environment'
import { SitioError } from '../sitio.errors'

/**
 * Binarios de la biblioteca del sitio. Los archivos NO van a SQL Server: viven bajo
 * STORAGE_SITIO y en la BD solo queda la ruta relativa y el sha256.
 *
 *   <raíz>/archivos/<sitioId>/<sha[0..1]>/<sha256>.<ext>
 *
 * A diferencia de Micrositios de SIGMA no hay carpeta `publicado/`: allá la leía otro servidor
 * (api-sia); aquí el mismo redvida-server sirve lo público, y solo entrega un archivo si está en
 * la vista `rv_sitio_v_archivo_publico` (ver `publico/`).
 *
 * Reglas:
 *  - El nombre en disco es el sha256: el mismo contenido se guarda una vez. El nombre que puso
 *    el usuario es solo una etiqueta y nunca toca el sistema de archivos.
 *  - Toda ruta se resuelve y se verifica que caiga dentro de la raíz antes de leer o escribir.
 *  - El tipo se decide por CONTENIDO (magic bytes), nunca por la extensión ni el mimetype que
 *    manda el navegador.
 *  - Las escrituras son atómicas (temporal + rename).
 */

export interface TipoDetectado {
  extension: ExtensionArchivo
  mime: string
}

const PERMITIDOS: Record<string, TipoDetectado> = {
  pdf: { extension: 'pdf', mime: 'application/pdf' },
  docx: { extension: 'docx', mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' },
  xlsx: { extension: 'xlsx', mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' },
  pptx: { extension: 'pptx', mime: 'application/vnd.openxmlformats-officedocument.presentationml.presentation' },
  jpg: { extension: 'jpg', mime: 'image/jpeg' },
  png: { extension: 'png', mime: 'image/png' },
  webp: { extension: 'webp', mime: 'image/webp' },
}

export const TIPOS_ACEPTADOS = 'PDF, Word (.docx), Excel (.xlsx), PowerPoint (.pptx), JPG, PNG o WebP'

function raiz(): string {
  if (!environment.sitio.root) {
    throw new SitioError('El almacenamiento del sitio no está configurado en el servidor (STORAGE_SITIO).', 503)
  }
  return path.resolve(environment.sitio.root)
}

/** Impide que una ruta guardada (o manipulada) escape de la raíz. */
export function resolverDentroDeRaiz(rutaRelativa: string, base = raiz()): string {
  const destino = path.resolve(base, rutaRelativa)
  const relativo = path.relative(base, destino)
  if (relativo === '' || relativo.startsWith('..') || path.isAbsolute(relativo)) {
    throw new SitioError('Ruta de archivo inválida.', 400)
  }
  return destino
}

export function sha256(contenido: Buffer): string {
  return createHash('sha256').update(contenido).digest('hex')
}

const empiezaCon = (b: Buffer, firma: number[], desde = 0) => firma.every((byte, i) => b[desde + i] === byte)

/**
 * Formato por magic bytes. Los de Office moderno son ZIP: se distinguen por las rutas de su
 * directorio central (`word/`, `xl/`, `ppt/`), que van sin comprimir en el propio ZIP. Es lo
 * mismo que hace `file-type`, sin traer esa dependencia (es solo ESM y este servidor es CJS).
 */
export function formatoPorContenido(b: Buffer): string | null {
  if (b.length < 12) return null
  if (b.subarray(0, 5).toString('latin1') === '%PDF-') return 'pdf'
  if (empiezaCon(b, [0xff, 0xd8, 0xff])) return 'jpg'
  if (empiezaCon(b, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'png'
  if (b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP') return 'webp'
  if (empiezaCon(b, [0x50, 0x4b, 0x03, 0x04])) {
    const texto = b.toString('latin1')
    if (!texto.includes('[Content_Types].xml')) return null
    if (texto.includes('word/document.xml')) return 'docx'
    if (texto.includes('xl/workbook.xml')) return 'xlsx'
    if (texto.includes('ppt/presentation.xml')) return 'pptx'
  }
  return null
}

/**
 * Tipo real del archivo o error con un mensaje para el usuario. Un PDF además debe traer el
 * marcador de fin de archivo: un PDF truncado pasaría la carga para fallar después en el
 * navegador de quien lo consulta.
 */
export async function detectarTipo(contenido: Buffer, nombre: string): Promise<TipoDetectado> {
  const formato = formatoPorContenido(contenido)
  const tipo = formato ? PERMITIDOS[formato] : undefined
  if (!tipo) {
    const viejo = /\.(doc|xls|ppt)$/i.test(nombre)
    throw new SitioError(
      viejo
        ? `"${nombre}" está en un formato de Office antiguo. Guárdalo como .docx, .xlsx o .pptx (o expórtalo a PDF) y vuelve a subirlo.`
        : `"${nombre}" no es un tipo de archivo permitido. Se aceptan: ${TIPOS_ACEPTADOS}.`,
      415,
    )
  }
  if (tipo.extension === 'pdf') {
    const cola = contenido.subarray(Math.max(0, contenido.length - 2048)).toString('latin1')
    if (!cola.includes('%%EOF')) throw new SitioError(`"${nombre}" parece un PDF incompleto o dañado.`, 415)
  }
  return tipo
}

/**
 * Ancho y alto de una imagen (en px) o de la PRIMERA hoja de un PDF (en puntos, ya girada si la
 * hoja trae /Rotate). Del PDF solo importa la proporción: con ella el visor del micrositio mide
 * lo que mide la hoja. null si no aplica o no se pudo leer.
 */
export async function dimensiones(contenido: Buffer, tipo: TipoDetectado): Promise<{ ancho: number; alto: number } | null> {
  try {
    if (tipo.extension === 'pdf') {
      const pdf = await PDFDocument.load(contenido, { ignoreEncryption: true, updateMetadata: false })
      const hoja = pdf.getPages()[0]
      if (!hoja) return null
      const { width, height } = hoja.getSize()
      const girada = hoja.getRotation().angle % 180 !== 0
      const ancho = Math.round(girada ? height : width)
      const alto = Math.round(girada ? width : height)
      return ancho > 0 && alto > 0 ? { ancho, alto } : null
    }
    if (!tipo.mime.startsWith('image/')) return null
    const { width, height, orientation } = await sharp(contenido).metadata()
    if (!width || !height) return null
    // EXIF 5–8 = girada 90°: el navegador la pinta con los lados intercambiados.
    const girada = orientation !== undefined && orientation >= 5
    return girada ? { ancho: height, alto: width } : { ancho: width, alto: height }
  } catch {
    return null
  }
}

/* ── Biblioteca privada ─────────────────────────────────────────────────────────────────── */

export function rutaPrivada(sitioId: number, sha: string, extension: ExtensionArchivo): string {
  if (!/^[0-9a-f]{64}$/.test(sha)) throw new SitioError('Huella de archivo inválida.', 400)
  return path.posix.join('archivos', String(sitioId), sha.slice(0, 2), `${sha}.${extension}`)
}

async function escribirAtomico(destino: string, contenido: Buffer): Promise<void> {
  await mkdir(path.dirname(destino), { recursive: true })
  const temporal = `${destino}.${randomUUID()}.tmp`
  await writeFile(temporal, contenido, { flag: 'wx' })
  await rename(temporal, destino)
}

async function existe(ruta: string): Promise<boolean> {
  try {
    await stat(ruta)
    return true
  } catch {
    return false
  }
}

/** Guarda el binario (idempotente: si ya existe ese contenido, no lo reescribe). */
export async function guardarPrivado(rutaRelativa: string, contenido: Buffer): Promise<void> {
  const destino = resolverDentroDeRaiz(rutaRelativa)
  if (await existe(destino)) return
  await escribirAtomico(destino, contenido)
}

export async function abrirPrivado(rutaRelativa: string): Promise<{ stream: ReadStream; bytes: number }> {
  const origen = resolverDentroDeRaiz(rutaRelativa)
  let bytes: number
  try {
    bytes = (await stat(origen)).size
  } catch {
    throw new SitioError('El archivo no se encontró en el almacenamiento.', 404)
  }
  return { stream: createReadStream(origen), bytes }
}
