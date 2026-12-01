import type { Request } from 'express'
import { z } from 'zod/v3'
import { limpiarNombreArchivo, type ExtensionArchivo } from '@redvida/bloques'
import { assertAccesoSitio, sitioDeArchivo, userId } from '../sitio.access'
import { auditar } from '../sitio.audit'
import { consultar, consultarUno, ejecutar, enTransaccion, esDuplicado, fechaIso, insertar } from '../sitio.db'
import { SitioError } from '../sitio.errors'
import type { Archivo, UsoArchivo, Usuario } from '../sitio.types'
import { abrirPrivado, detectarTipo, dimensiones, guardarPrivado, rutaPrivada, sha256 } from './storage.service'

type Fila = Record<string, unknown>

const str = (v: unknown) => (v === null || v === undefined || v === '' ? null : String(v))
const num = (v: unknown) => (v === null || v === undefined ? null : Number(v))

/** Columnas calculadas: si es público hoy y cuántas páginas vivas lo usan. */
const CALCULADAS = `
  CASE WHEN EXISTS (SELECT 1 FROM dbo.rv_sitio_v_archivo_publico v WHERE v.archivo_id = a.id) THEN 1 ELSE 0 END AS es_publico,
  (SELECT COUNT(*) FROM dbo.rv_sitio_pagina p
    WHERE p.sitio_id = a.sitio_id AND p.deletedAt IS NULL
      AND EXISTS (SELECT 1 FROM dbo.rv_sitio_version_archivo va
                   WHERE va.archivo_id = a.id
                     AND (va.version_id = p.version_borrador_id OR va.version_id = p.version_publicada_id))) AS n_usos`

/** `solo_lectura` (bit, 080): tedious lo entrega como boolean; solo cuenta en un PDF. */
export const esSoloLectura = (r: Fila): boolean => String(r.extension) === 'pdf' && (r.solo_lectura === true || Number(r.solo_lectura) === 1)

export function aArchivo(r: Fila): Archivo {
  return {
    id: Number(r.id),
    sitioId: Number(r.sitio_id),
    sha256: String(r.sha256),
    nombreOriginal: String(r.nombre_original),
    nombreDescarga: String(r.nombre_descarga),
    titulo: String(r.titulo),
    descripcion: str(r.descripcion),
    mime: String(r.mime),
    extension: String(r.extension) as ExtensionArchivo,
    bytes: Number(r.bytes),
    anio: num(r.anio),
    etiquetas: str(r.etiquetas)?.split(',').map((e) => e.trim()).filter(Boolean) ?? [],
    altTexto: str(r.alt_texto),
    ancho: num(r.ancho),
    alto: num(r.alto),
    soloLectura: esSoloLectura(r),
    driveIdOrigen: str(r.drive_id_origen),
    subidoPor: String(r.subido_por),
    createdAt: fechaIso(r.createdAt),
    updatedAt: fechaIso(r.updatedAt),
    publico: Number(r.es_publico ?? 0) === 1,
    usos: Number(r.n_usos ?? 0),
  }
}

/* ── Listado ──────────────────────────────────────────────────────────────────────────────── */

export const filtrosSchema = z.object({
  q: z.string().trim().max(100).optional(),
  tipo: z.enum(['pdf', 'imagen', 'office']).optional(),
  anio: z.coerce.number().int().min(1500).max(2200).optional(),
  etiqueta: z.string().trim().max(60).optional(),
  uso: z.enum(['sin_uso', 'publicos']).optional(),
  pagina: z.coerce.number().int().min(1).default(1),
  porPagina: z.coerce.number().int().min(1).max(200).default(50),
})
export type FiltrosArchivos = z.output<typeof filtrosSchema>

export async function listarArchivos(
  u: Usuario,
  sitioId: number,
  f: FiltrosArchivos,
): Promise<{ total: number; pagina: number; porPagina: number; elementos: Archivo[]; anios: number[]; etiquetas: string[] }> {
  await assertAccesoSitio(u, sitioId, 'ver')
  const condiciones = ['a.sitio_id = :sitioId', 'a.deletedAt IS NULL']
  const valores: Record<string, unknown> = { sitioId }
  if (f.q) {
    condiciones.push(`(a.titulo LIKE '%' + :q + '%' OR a.nombre_descarga LIKE '%' + :q + '%' OR a.nombre_original LIKE '%' + :q + '%')`)
    valores.q = f.q
  }
  if (f.tipo === 'pdf') condiciones.push(`a.extension = 'pdf'`)
  if (f.tipo === 'imagen') condiciones.push(`a.extension IN ('jpg', 'png', 'webp')`)
  if (f.tipo === 'office') condiciones.push(`a.extension IN ('docx', 'xlsx', 'pptx')`)
  if (f.anio) {
    condiciones.push('a.anio = :anio')
    valores.anio = f.anio
  }
  if (f.etiqueta) {
    // Etiquetas en texto plano separado por comas (sin STRING_SPLIT: SQL Server viejo).
    condiciones.push(`(',' + REPLACE(ISNULL(a.etiquetas, ''), ', ', ',') + ',') LIKE '%,' + :etiqueta + ',%'`)
    valores.etiqueta = f.etiqueta
  }
  const where = condiciones.join(' AND ')
  const filtroUso =
    f.uso === 'sin_uso' ? 'WHERE x.n_usos = 0' : f.uso === 'publicos' ? 'WHERE x.es_publico = 1' : ''

  // ROW_NUMBER en lugar de OFFSET/FETCH: funciona también en instancias viejas.
  const base = `SELECT a.*, ${CALCULADAS} FROM dbo.rv_sitio_archivo a WHERE ${where}`
  const desde = (f.pagina - 1) * f.porPagina
  const filas = await consultar<Fila>(
    `SELECT * FROM (
        SELECT x.*, ROW_NUMBER() OVER (ORDER BY x.createdAt DESC, x.id DESC) AS fila, COUNT(*) OVER () AS total
          FROM (${base}) x ${filtroUso}
     ) y WHERE y.fila > :desde AND y.fila <= :hasta ORDER BY y.fila`,
    { ...valores, desde, hasta: desde + f.porPagina },
  )
  const facetas = await consultar<{ anio: number | null; etiquetas: string | null }>(
    `SELECT DISTINCT anio, etiquetas FROM dbo.rv_sitio_archivo WHERE sitio_id = :sitioId AND deletedAt IS NULL`,
    { sitioId },
  )
  const anios = [...new Set(facetas.map((x) => x.anio).filter((a): a is number => a !== null))].sort((a, b) => b - a)
  const etiquetas = [...new Set(facetas.flatMap((x) => x.etiquetas?.split(',').map((e) => e.trim()).filter(Boolean) ?? []))].sort((a, b) =>
    a.localeCompare(b, 'es'),
  )
  return {
    total: Number(filas[0]?.total ?? 0),
    pagina: f.pagina,
    porPagina: f.porPagina,
    elementos: filas.map(aArchivo),
    anios,
    etiquetas,
  }
}

export async function obtenerArchivo(u: Usuario, archivoId: number): Promise<Archivo & { usosDetalle: UsoArchivo[] }> {
  const sitioId = await sitioDeArchivo(archivoId)
  await assertAccesoSitio(u, sitioId, 'ver')
  const fila = await consultarUno<Fila>(`SELECT a.*, ${CALCULADAS} FROM dbo.rv_sitio_archivo a WHERE a.id = :archivoId AND a.deletedAt IS NULL`, { archivoId })
  if (!fila) throw new SitioError('El archivo no existe.', 404)
  return { ...aArchivo(fila), usosDetalle: await usosDeArchivo(archivoId) }
}

/** Páginas vivas cuyo borrador o versión publicada usan el archivo. */
export async function usosDeArchivo(archivoId: number): Promise<UsoArchivo[]> {
  const filas = await consultar<Fila>(
    `SELECT p.id, p.ruta, p.titulo_menu,
            CASE WHEN EXISTS (SELECT 1 FROM dbo.rv_sitio_version_archivo va
                               WHERE va.archivo_id = :archivoId AND va.version_id = p.version_borrador_id) THEN 1 ELSE 0 END AS en_borrador,
            CASE WHEN p.estado IN ('publicada', 'con_cambios') AND EXISTS (SELECT 1 FROM dbo.rv_sitio_version_archivo va
                               WHERE va.archivo_id = :archivoId AND va.version_id = p.version_publicada_id) THEN 1 ELSE 0 END AS en_publicada
       FROM dbo.rv_sitio_pagina p
      WHERE p.deletedAt IS NULL
        AND EXISTS (SELECT 1 FROM dbo.rv_sitio_version_archivo va
                     WHERE va.archivo_id = :archivoId
                       AND (va.version_id = p.version_borrador_id OR va.version_id = p.version_publicada_id))
      ORDER BY p.ruta`,
    { archivoId },
  )
  return filas.map((r) => ({
    paginaId: Number(r.id),
    ruta: String(r.ruta),
    tituloMenu: String(r.titulo_menu),
    enBorrador: Number(r.en_borrador) === 1,
    enPublicada: Number(r.en_publicada) === 1,
  }))
}

/* ── Carga ────────────────────────────────────────────────────────────────────────────────── */

/** Campos de texto del multipart: un campo vacío del formulario cuenta como "no lo mandó". */
const vacioAUndefined = (v: unknown) => (v === '' || v === null ? undefined : v)

export const metaCargaSchema = z.object({
  anio: z.preprocess(vacioAUndefined, z.coerce.number().int().min(1500).max(2200).optional()),
  etiquetas: z.preprocess(vacioAUndefined, z.string().trim().max(500).optional()),
})

export type ResultadoCarga =
  | { ok: true; nombre: string; duplicado: boolean; archivo: Archivo }
  | { ok: false; nombre: string; error: string }

/** "CGCA_2024..pdf" → título "CGCA 2024". */
export function tituloDesdeNombre(nombre: string): string {
  const sinExt = nombre.replace(/(\.[a-z0-9]{2,10})+$/i, '').replace(/(\s*\(\d+\))+$/g, '')
  const limpio = sinExt.replace(/[_]+/g, ' ').replace(/\s{2,}/g, ' ').replace(/[.\s]+$/g, '').trim()
  return (limpio || 'Documento').slice(0, 300)
}

/** Año que aparece en el nombre (el último 19xx/20xx), para agrupar por año sin capturarlo. */
export function anioDesdeNombre(nombre: string): number | null {
  const encontrados = nombre.match(/(?<!\d)(19|20)\d{2}(?!\d)/g)
  return encontrados ? Number(encontrados[encontrados.length - 1]) : null
}

/**
 * Los nombres que vienen de multer en latin1: el navegador manda UTF-8 en el multipart y multer
 * (busboy) lo decodifica como latin1. "TrÃ¡mite" → "Trámite".
 */
export function nombreUtf8(original: string): string {
  const reinterpretado = Buffer.from(original, 'latin1').toString('utf8')
  return reinterpretado.includes('�') ? original : reinterpretado
}

async function existentePorSha(sitioId: number, sha: string): Promise<Fila | undefined> {
  return consultarUno<Fila>(
    `SELECT a.*, ${CALCULADAS} FROM dbo.rv_sitio_archivo a WHERE a.sitio_id = :sitioId AND a.sha256 = :sha AND a.deletedAt IS NULL`,
    { sitioId, sha },
  )
}

export async function subirUno(
  u: Usuario,
  sitioId: number,
  archivo: { originalname: string; buffer: Buffer },
  meta: z.output<typeof metaCargaSchema> & { driveIdOrigen?: string | null; titulo?: string | null },
): Promise<ResultadoCarga> {
  const nombre = nombreUtf8(archivo.originalname).slice(0, 260)
  try {
    if (archivo.buffer.length === 0) throw new SitioError(`"${nombre}" está vacío.`, 400)
    const tipo = await detectarTipo(archivo.buffer, nombre)
    const sha = sha256(archivo.buffer)
    const previo = await existentePorSha(sitioId, sha)
    if (previo) return { ok: true, nombre, duplicado: true, archivo: aArchivo(previo) }

    const ruta = rutaPrivada(sitioId, sha, tipo.extension)
    await guardarPrivado(ruta, archivo.buffer)
    const dims = await dimensiones(archivo.buffer, tipo)
    try {
      const id = await insertar(
        `INSERT INTO dbo.rv_sitio_archivo (sitio_id, sha256, ruta_relativa, nombre_original, nombre_descarga, titulo, mime,
            extension, bytes, anio, etiquetas, ancho, alto, drive_id_origen, subido_por_user_id, subido_por)
         OUTPUT INSERTED.id
         VALUES (:sitioId, :sha, :ruta, :nombreOriginal, :nombreDescarga, :titulo, :mime,
            :extension, :bytes, :anio, :etiquetas, :ancho, :alto, :driveId, :userId, :username)`,
        {
          sitioId,
          sha,
          ruta,
          nombreOriginal: nombre,
          nombreDescarga: limpiarNombreArchivo(nombre, tipo.extension).slice(0, 260),
          titulo: meta.titulo?.trim() || tituloDesdeNombre(nombre),
          mime: tipo.mime,
          extension: tipo.extension,
          bytes: archivo.buffer.length,
          anio: meta.anio ?? anioDesdeNombre(nombre),
          etiquetas: meta.etiquetas?.trim() || null,
          ancho: dims?.ancho ?? null,
          alto: dims?.alto ?? null,
          driveId: meta.driveIdOrigen ?? null,
          userId: userId(u),
          username: u.username,
        },
      )
      const fila = await consultarUno<Fila>(`SELECT a.*, ${CALCULADAS} FROM dbo.rv_sitio_archivo a WHERE a.id = :id`, { id })
      return { ok: true, nombre, duplicado: false, archivo: aArchivo(fila as Fila) }
    } catch (error) {
      // Dos cargas simultáneas del mismo contenido: gana una y la otra devuelve la existente.
      if (esDuplicado(error)) {
        const ganador = await existentePorSha(sitioId, sha)
        if (ganador) return { ok: true, nombre, duplicado: true, archivo: aArchivo(ganador) }
      }
      throw error
    }
  } catch (error) {
    if (error instanceof SitioError) return { ok: false, nombre, error: error.message }
    console.error('[sitio] carga fallida', nombre, error)
    return { ok: false, nombre, error: `No se pudo guardar "${nombre}".` }
  }
}

/** Carga múltiple: cada archivo se resuelve por separado; uno malo no tumba a los demás. */
export async function subirArchivos(
  u: Usuario,
  sitioId: number,
  archivos: Array<{ originalname: string; buffer: Buffer }>,
  meta: z.output<typeof metaCargaSchema>,
): Promise<ResultadoCarga[]> {
  await assertAccesoSitio(u, sitioId, 'editar')
  if (archivos.length === 0) throw new SitioError('No se recibió ningún archivo.', 400)
  const resultados: ResultadoCarga[] = []
  for (const a of archivos) resultados.push(await subirUno(u, sitioId, a, meta))
  return resultados
}

/* ── Edición y borrado ────────────────────────────────────────────────────────────────────── */

export const actualizarArchivoSchema = z.object({
  titulo: z.string().trim().min(1, 'El título es obligatorio.').max(300),
  nombreDescarga: z
    .string()
    .trim()
    .min(1)
    .max(260)
    .regex(/^[^\\/:*?"<>|]+$/, 'El nombre de descarga no puede tener \\ / : * ? " < > |'),
  descripcion: z.string().trim().max(1000).nullish().transform((v) => v || null),
  anio: z.number().int().min(1500).max(2200).nullish().transform((v) => v ?? null),
  etiquetas: z
    .array(z.string().trim().min(1).max(60).regex(/^[^,]+$/, 'Una etiqueta no puede llevar comas.'))
    .max(20)
    .default([]),
  altTexto: z.string().trim().max(300).nullish().transform((v) => v || null),
  /** Solo PDF. Si no viene, no se toca (un cliente viejo no debe quitar la marca sin querer). */
  soloLectura: z.boolean().optional(),
})

export async function actualizarArchivo(u: Usuario, archivoId: number, input: z.output<typeof actualizarArchivoSchema>): Promise<Archivo> {
  const sitioId = await sitioDeArchivo(archivoId)
  await assertAccesoSitio(u, sitioId, 'editar')
  const actual = await consultarUno<{ extension: string }>(`SELECT extension FROM dbo.rv_sitio_archivo WHERE id = :archivoId`, { archivoId })
  // La extensión de descarga es la REAL (detectada al subir), aunque el usuario la cambie.
  const base = input.nombreDescarga.replace(/\.[a-z0-9]{2,5}$/i, '')
  await ejecutar(
    `UPDATE dbo.rv_sitio_archivo
        SET titulo = :titulo, nombre_descarga = :nombreDescarga, descripcion = :descripcion, anio = :anio,
            etiquetas = :etiquetas, alt_texto = :altTexto,
            solo_lectura = CASE WHEN extension = 'pdf' THEN COALESCE(:soloLectura, solo_lectura) ELSE 0 END,
            updatedAt = SYSDATETIMEOFFSET()
      WHERE id = :archivoId AND deletedAt IS NULL`,
    {
      ...input,
      soloLectura: input.soloLectura === undefined ? null : input.soloLectura ? 1 : 0,
      nombreDescarga: `${base}.${actual?.extension ?? 'pdf'}`,
      etiquetas: input.etiquetas.length > 0 ? [...new Set(input.etiquetas)].join(', ') : null,
      archivoId,
    },
  )
  return obtenerArchivo(u, archivoId)
}

/**
 * Borrado lógico. Bloqueado mientras lo use el borrador o la versión publicada de una página viva,
 * o sea el logo del sitio: primero hay que quitarlo de ahí. El binario NO se borra: las versiones
 * viejas lo siguen referenciando y "Restaurar" debe poder traerlo de vuelta.
 */
export async function eliminarArchivo(req: Request, u: Usuario, archivoId: number): Promise<void> {
  const sitioId = await sitioDeArchivo(archivoId)
  await assertAccesoSitio(u, sitioId, 'editar')
  const usos = await usosDeArchivo(archivoId)
  if (usos.length > 0) {
    throw new SitioError(
      `No se puede eliminar: lo usa${usos.length === 1 ? ' la página' : 'n las páginas'} ${usos.map((x) => `"${x.tituloMenu}"`).join(', ')}. Quítalo de ahí primero.`,
      409,
      { usos },
    )
  }
  const logo = await consultarUno<{ n: number }>(
    `SELECT COUNT(*) AS n FROM dbo.rv_sitio WHERE logo_archivo_id = :archivoId AND deletedAt IS NULL`,
    { archivoId },
  )
  if (Number(logo?.n ?? 0) > 0) throw new SitioError('No se puede eliminar: es el logo del sitio.', 409)
  await enTransaccion(async (t) => {
    await ejecutar(`UPDATE dbo.rv_sitio_archivo SET deletedAt = SYSDATETIMEOFFSET(), updatedAt = SYSDATETIMEOFFSET() WHERE id = :archivoId`, { archivoId }, t)
    await auditar(req, u, 'ARCHIVO_ELIMINAR', { sitioId, archivoId }, t)
  })
}

/* ── Contenido ────────────────────────────────────────────────────────────────────────────── */

export async function abrirContenido(archivoId: number) {
  const fila = await consultarUno<{ sitio_id: number; ruta_relativa: string; mime: string; nombre_descarga: string; sha256: string }>(
    `SELECT sitio_id, ruta_relativa, mime, nombre_descarga, sha256 FROM dbo.rv_sitio_archivo WHERE id = :archivoId AND deletedAt IS NULL`,
    { archivoId },
  )
  if (!fila) throw new SitioError('El archivo no existe.', 404)
  const { stream, bytes } = await abrirPrivado(fila.ruta_relativa)
  return { sitioId: Number(fila.sitio_id), mime: fila.mime, nombre: fila.nombre_descarga, sha256: fila.sha256, stream, bytes }
}
