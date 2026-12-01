import type { Request } from 'express'
import type { Transaction } from 'sequelize'
import {
  ESQUEMA_VERSION,
  esImagen,
  extraerImagenIds,
  extraerPdfIds,
  extraerReferencias,
  serializarBloques,
  slugificar,
  validarBloques,
  type ArchivoPublico,
  type Bloque,
  type ErrorValidacion,
  type PaginaEnlace,
  type PaginaPublica,
  esPlantillaPagina,
  validarEstructuraPlantilla,
  type ClavePlantillaPagina,
} from '@redvida/bloques'
import { esSoloLectura } from '../archivos/archivos.service'
import { assertAccesoSitio, sitioDePagina, userId } from '../sitio.access'
import { auditar } from '../sitio.audit'
import { invalidarFoto, obtenerFoto, SitioNoDisponible } from '../publico/foto'
import { noticiasDe, origenesDeNoticias, publicacionesDe } from '../publico/construir'
import { consultar, consultarUno, ejecutar, enTransaccion, fechaIso, insertar } from '../sitio.db'
import { SitioError } from '../sitio.errors'
import { firmarSitio, type FirmaArchivos } from '../sitio.firma'
import type { EstadoPagina, Pagina, Usuario, Version, VersionResumen } from '../sitio.types'
import {
  ancestros as ancestrosDe,
  mensajeErrorArbol,
  nivelBajo,
  PROFUNDIDAD_MAXIMA,
  recalcularRutas,
  reordenar,
  rutaNueva,
  type CambioRuta,
  type NodoArbol,
} from './arbol'
import type { CrearPagina, Estructura, Guardar } from './paginas.types'

type Fila = Record<string, unknown>

const str = (v: unknown) => (v === null || v === undefined ? null : String(v))
const num = (v: unknown) => (v === null || v === undefined ? null : Number(v))

const SELECT_PAGINA = `
  SELECT p.*, vb.numero AS borrador_numero, vp.numero AS publicada_numero
    FROM dbo.rv_sitio_pagina p
    LEFT JOIN dbo.rv_sitio_version vb ON vb.id = p.version_borrador_id
    LEFT JOIN dbo.rv_sitio_version vp ON vp.id = p.version_publicada_id`

function aPagina(r: Fila): Pagina {
  return {
    id: Number(r.id),
    sitioId: Number(r.sitio_id),
    padreId: num(r.padre_id),
    slug: String(r.slug),
    ruta: String(r.ruta),
    tituloMenu: String(r.titulo_menu),
    orden: Number(r.orden),
    enMenu: Boolean(r.en_menu),
    esInicio: Boolean(r.es_inicio),
    plantilla: esPlantillaPagina(r.plantilla) ? r.plantilla : null,
    estado: r.estado as EstadoPagina,
    versionBorradorId: num(r.version_borrador_id),
    versionPublicadaId: num(r.version_publicada_id),
    borradorNumero: num(r.borrador_numero),
    publicadaNumero: num(r.publicada_numero),
    publicadaEn: fechaIso(r.publicada_en),
    publicadaPor: str(r.publicada_por),
    creadaPor: String(r.creada_por),
    updatedAt: fechaIso(r.updatedAt),
  }
}

function aVersionResumen(r: Fila, pagina?: Pick<Pagina, 'versionBorradorId' | 'versionPublicadaId' | 'estado'>): VersionResumen {
  const id = Number(r.id)
  const publicadaVigente = pagina && (pagina.estado === 'publicada' || pagina.estado === 'con_cambios')
  return {
    id,
    paginaId: Number(r.pagina_id),
    numero: Number(r.numero),
    titulo: String(r.titulo),
    origen: r.origen as VersionResumen['origen'],
    restauradaDeId: num(r.restaurada_de_id),
    nota: str(r.nota),
    autor: String(r.autor),
    createdAt: fechaIso(r.createdAt),
    esBorrador: pagina?.versionBorradorId === id,
    esPublicada: Boolean(publicadaVigente && pagina?.versionPublicadaId === id),
  }
}

/** Bloques guardados → validados. Si una versión vieja ya no valida, se reporta en lugar de romper. */
function bloquesDe(json: unknown): { bloques: Bloque[]; errores: ErrorValidacion[] } {
  const r = validarBloques(json)
  return r.ok ? { bloques: r.bloques, errores: [] } : { bloques: [], errores: r.errores }
}

function aVersion(r: Fila, pagina?: Pick<Pagina, 'versionBorradorId' | 'versionPublicadaId' | 'estado'>): Version & { erroresEsquema: ErrorValidacion[] } {
  const { bloques, errores } = bloquesDe(r.bloques)
  return {
    ...aVersionResumen(r, pagina),
    descripcion: str(r.descripcion),
    esquemaVersion: Number(r.esquema_version),
    bloques,
    erroresEsquema: errores,
    firma: str(r.firma),
    fechaNota: r.fecha_nota ? String(r.fecha_nota instanceof Date ? (r.fecha_nota as Date).toISOString() : r.fecha_nota).slice(0, 10) : null,
    imagenId: num(r.imagen_archivo_id),
  }
}

/* ── Lectura ──────────────────────────────────────────────────────────────────────────────── */

async function paginaPorId(paginaId: number, transaction?: Transaction, bloquear = false): Promise<Pagina> {
  const fila = await consultarUno<Fila>(
    bloquear
      ? `SELECT p.*, NULL AS borrador_numero, NULL AS publicada_numero
           FROM dbo.rv_sitio_pagina p WITH (UPDLOCK, ROWLOCK) WHERE p.id = :paginaId AND p.deletedAt IS NULL`
      : `${SELECT_PAGINA} WHERE p.id = :paginaId AND p.deletedAt IS NULL`,
    { paginaId },
    transaction,
  )
  if (!fila) throw new SitioError('La página no existe.', 404)
  return aPagina(fila)
}

async function paginasDeSitio(sitioId: number, transaction?: Transaction): Promise<Pagina[]> {
  const filas = await consultar<Fila>(
    `${SELECT_PAGINA} WHERE p.sitio_id = :sitioId AND p.deletedAt IS NULL ORDER BY p.orden, p.id`,
    { sitioId },
    transaction,
  )
  return filas.map(aPagina)
}

const aNodo = (p: Pagina): NodoArbol => ({ id: p.id, padreId: p.padreId, slug: p.slug, ruta: p.ruta, orden: p.orden })

export async function listarPaginas(u: Usuario, sitioId: number): Promise<Pagina[]> {
  await assertAccesoSitio(u, sitioId, 'ver')
  return paginasDeSitio(sitioId)
}

export async function obtenerPagina(u: Usuario, paginaId: number) {
  const sitioId = await sitioDePagina(paginaId)
  const rol = await assertAccesoSitio(u, sitioId, 'ver')
  const pagina = await paginaPorId(paginaId)
  const borrador = pagina.versionBorradorId ? await versionPorId(pagina.versionBorradorId, pagina) : null
  const publicada =
    pagina.versionPublicadaId && pagina.versionPublicadaId !== pagina.versionBorradorId
      ? aVersionResumen((await consultarUno<Fila>(`SELECT * FROM dbo.rv_sitio_version WHERE id = :id`, { id: pagina.versionPublicadaId })) as Fila, pagina)
      : null
  const todas = await paginasDeSitio(sitioId)
  const cadena = ancestrosDe(todas.map(aNodo), paginaId)
  const porId = new Map(todas.map((p) => [p.id, p]))
  return {
    pagina,
    miRol: rol,
    borrador,
    publicada,
    ancestros: Array.isArray(cadena) ? cadena.map((n) => porId.get(n.id)).filter((p): p is Pagina => Boolean(p)) : [],
  }
}

async function versionPorId(versionId: number, pagina?: Pagina) {
  const fila = await consultarUno<Fila>(`SELECT * FROM dbo.rv_sitio_version WHERE id = :versionId`, { versionId })
  if (!fila) throw new SitioError('La versión no existe.', 404)
  return aVersion(fila, pagina)
}

export async function listarVersiones(u: Usuario, paginaId: number): Promise<VersionResumen[]> {
  const sitioId = await sitioDePagina(paginaId)
  await assertAccesoSitio(u, sitioId, 'ver')
  const pagina = await paginaPorId(paginaId)
  const filas = await consultar<Fila>(
    `SELECT id, pagina_id, numero, titulo, origen, restaurada_de_id, nota, autor, createdAt
       FROM dbo.rv_sitio_version WHERE pagina_id = :paginaId ORDER BY numero DESC`,
    { paginaId },
  )
  return filas.map((r) => aVersionResumen(r, pagina))
}

export async function obtenerVersion(u: Usuario, paginaId: number, versionId: number) {
  const sitioId = await sitioDePagina(paginaId)
  await assertAccesoSitio(u, sitioId, 'ver')
  const pagina = await paginaPorId(paginaId)
  const version = await versionPorId(versionId, pagina)
  if (version.paginaId !== paginaId) throw new SitioError('La versión no es de esta página.', 404)
  return version
}

/* ── Árbol: crear, renombrar, mover, eliminar ─────────────────────────────────────────────── */

/**
 * Deja rastro de las rutas que cambian para que los enlaces viejos sigan llegando. Solo para
 * páginas que alguna vez fueron públicas: una página que nunca salió a internet no tiene
 * enlaces externos que cuidar.
 */
async function registrarRedirecciones(t: Transaction, sitioId: number, cambios: CambioRuta[], paginas: Pagina[], usuario: string): Promise<void> {
  const porId = new Map(paginas.map((p) => [p.id, p]))
  for (const c of cambios) {
    // La ruta nueva la ocupa una página real: cualquier redirección que la usara deja de aplicar.
    await ejecutar(
      `UPDATE dbo.rv_sitio_redireccion SET deletedAt = SYSDATETIMEOFFSET()
        WHERE sitio_id = :sitioId AND ruta_origen = :ruta AND deletedAt IS NULL`,
      { sitioId, ruta: c.rutaNueva },
      t,
    )
    if (porId.get(c.id)?.estado === 'borrador') continue
    await ejecutar(
      `UPDATE dbo.rv_sitio_redireccion SET deletedAt = SYSDATETIMEOFFSET()
        WHERE sitio_id = :sitioId AND ruta_origen = :ruta AND deletedAt IS NULL`,
      { sitioId, ruta: c.rutaAnterior },
      t,
    )
    await ejecutar(
      `INSERT INTO dbo.rv_sitio_redireccion (sitio_id, ruta_origen, pagina_id, origen, creada_por)
       VALUES (:sitioId, :ruta, :paginaId, 'renombre', :usuario)`,
      { sitioId, ruta: c.rutaAnterior, paginaId: c.id, usuario },
      t,
    )
  }
}

async function aplicarRutas(t: Transaction, cambios: CambioRuta[]): Promise<void> {
  for (const c of cambios) {
    await ejecutar(`UPDATE dbo.rv_sitio_pagina SET ruta = :ruta, updatedAt = SYSDATETIMEOFFSET() WHERE id = :id`, { ruta: c.rutaNueva, id: c.id }, t)
  }
}

async function marcarInicio(t: Transaction, sitioId: number, paginaId: number): Promise<void> {
  await ejecutar(
    `UPDATE dbo.rv_sitio_pagina SET es_inicio = 0, updatedAt = SYSDATETIMEOFFSET()
      WHERE sitio_id = :sitioId AND es_inicio = 1 AND id <> :paginaId AND deletedAt IS NULL`,
    { sitioId, paginaId },
    t,
  )
  await ejecutar(`UPDATE dbo.rv_sitio_pagina SET es_inicio = 1, updatedAt = SYSDATETIMEOFFSET() WHERE id = :paginaId`, { paginaId }, t)
}

/** Lo que se guarda en una versión. `firma`, `fechaNota` e `imagenId` son de la 026 (noticias). */
interface DatosVersion {
  titulo: string
  descripcion: string | null
  bloques: Bloque[]
  nota: string | null
  origen: Version['origen']
  restauradaDeId?: number | null
  firma?: string | null
  fechaNota?: string | null
  imagenId?: number | null
}

async function insertarVersion(
  t: Transaction,
  u: Usuario,
  paginaId: number,
  datos: DatosVersion,
): Promise<number> {
  const siguiente = await consultarUno<{ n: number }>(
    `SELECT ISNULL(MAX(numero), 0) + 1 AS n FROM dbo.rv_sitio_version WITH (UPDLOCK, HOLDLOCK) WHERE pagina_id = :paginaId`,
    { paginaId },
    t,
  )
  // Las columnas de la 026 solo se escriben si traen algo: así una página normal se sigue
  // pudiendo guardar en una base donde la 026 todavía no corre.
  const conNoticia = Boolean(datos.firma || datos.fechaNota || datos.imagenId)
  const versionId = await insertar(
    `INSERT INTO dbo.rv_sitio_version (pagina_id, numero, titulo, descripcion, bloques, esquema_version, origen,
        restaurada_de_id, nota, autor_user_id, autor${conNoticia ? ', firma, fecha_nota, imagen_archivo_id' : ''})
     OUTPUT INSERTED.id
     VALUES (:paginaId, :numero, :titulo, :descripcion, :bloques, :esquema, :origen, :restauradaDeId, :nota, :userId, :username${conNoticia ? ', :firma, :fechaNota, :imagenId' : ''})`,
    {
      firma: datos.firma ?? null,
      fechaNota: datos.fechaNota ?? null,
      imagenId: datos.imagenId ?? null,
      paginaId,
      numero: Number(siguiente?.n ?? 1),
      titulo: datos.titulo,
      descripcion: datos.descripcion,
      bloques: serializarBloques(datos.bloques),
      esquema: ESQUEMA_VERSION,
      origen: datos.origen,
      restauradaDeId: datos.restauradaDeId ?? null,
      nota: datos.nota,
      userId: userId(u),
      username: u.username,
    },
    t,
  )
  // La portada cuenta como archivo usado: así la vista pública la libera al publicar.
  const usados = new Set(extraerReferencias(datos.bloques).archivoIds)
  if (datos.imagenId) usados.add(datos.imagenId)
  for (const archivoId of usados) {
    await ejecutar(`INSERT INTO dbo.rv_sitio_version_archivo (version_id, archivo_id) VALUES (:versionId, :archivoId)`, { versionId, archivoId }, t)
  }
  return versionId
}

export async function crearPagina(u: Usuario, sitioId: number, input: CrearPagina): Promise<Pagina> {
  await assertAccesoSitio(u, sitioId, 'editar')
  const slug = input.slug ?? slugificar(input.titulo)
  const paginaId = await enTransaccion(async (t) => {
    const paginas = await paginasDeSitio(sitioId, t)
    const nodos = paginas.map(aNodo)
    if (input.padreId !== null && !paginas.some((p) => p.id === input.padreId)) {
      throw new SitioError('La página superior no existe en este sitio.', 400)
    }
    if (nivelBajo(nodos, input.padreId) > PROFUNDIDAD_MAXIMA) {
      throw new SitioError(`El menú admite como máximo ${PROFUNDIDAD_MAXIMA} niveles.`, 400)
    }
    const ruta = rutaNueva(nodos, input.padreId, slug)
    if (paginas.some((p) => p.ruta === ruta)) throw new SitioError(`Ya existe una página con la dirección /${ruta}. Cambia el título o la dirección.`, 409)
    if (ruta.length > 400) throw new SitioError('La dirección de la página quedaría demasiado larga.', 400)
    const orden = Math.max(0, ...paginas.filter((p) => p.padreId === input.padreId).map((p) => p.orden)) + 10

    const nueva = await insertar(
      `INSERT INTO dbo.rv_sitio_pagina (sitio_id, padre_id, slug, ruta, titulo_menu, orden, en_menu, es_inicio, estado,
          creada_por_user_id, creada_por)
       OUTPUT INSERTED.id
       VALUES (:sitioId, :padreId, :slug, :ruta, :tituloMenu, :orden, :enMenu, 0, 'borrador', :userId, :username)`,
      {
        sitioId,
        padreId: input.padreId,
        slug,
        ruta,
        tituloMenu: input.titulo.slice(0, 150),
        orden,
        enMenu: input.enMenu ? 1 : 0,
        userId: userId(u),
        username: u.username,
      },
      t,
    )
    // Una noticia nace con la fecha de hoy (se cambia en el editor).
    const hoy = input.plantilla === 'noticia' ? new Date().toLocaleDateString('sv-SE') : null
    const versionId = await insertarVersion(t, u, nueva, { titulo: input.titulo, descripcion: null, bloques: [], nota: null, origen: 'edicion', fechaNota: hoy })
    await ejecutar(`UPDATE dbo.rv_sitio_pagina SET version_borrador_id = :versionId WHERE id = :nueva`, { versionId, nueva }, t)
    if (input.plantilla) {
      await ejecutar(`UPDATE dbo.rv_sitio_pagina SET plantilla = :plantilla WHERE id = :nueva`, { plantilla: input.plantilla, nueva }, t)
    }
    if (input.esInicio || !paginas.some((p) => p.esInicio)) await marcarInicio(t, sitioId, nueva)
    // Una ruta nueva que coincida con una redirección vieja la reemplaza.
    await ejecutar(
      `UPDATE dbo.rv_sitio_redireccion SET deletedAt = SYSDATETIMEOFFSET() WHERE sitio_id = :sitioId AND ruta_origen = :ruta AND deletedAt IS NULL`,
      { sitioId, ruta },
      t,
    )
    return nueva
  })
  return paginaPorId(paginaId)
}

/** Etiqueta del menú, dirección, visibilidad en el menú y página de inicio. */
export async function actualizarEstructura(u: Usuario, paginaId: number, input: Estructura): Promise<Pagina> {
  const sitioId = await sitioDePagina(paginaId)
  await assertAccesoSitio(u, sitioId, 'editar')
  await enTransaccion(async (t) => {
    const paginas = await paginasDeSitio(sitioId, t)
    const actual = paginas.find((p) => p.id === paginaId)
    if (!actual) throw new SitioError('La página no existe.', 404)
    if (input.slug !== undefined && input.slug !== actual.slug) {
      const r = recalcularRutas(paginas.map(aNodo), paginaId, { slug: input.slug })
      if (!r.ok) throw new SitioError(mensajeErrorArbol(r.error), 409)
      await aplicarRutas(t, r.cambios)
      await registrarRedirecciones(t, sitioId, r.cambios, paginas, u.username)
      await ejecutar(`UPDATE dbo.rv_sitio_pagina SET slug = :slug WHERE id = :paginaId`, { slug: input.slug, paginaId }, t)
    }
    if (input.tituloMenu !== undefined || input.enMenu !== undefined) {
      await ejecutar(
        `UPDATE dbo.rv_sitio_pagina
            SET titulo_menu = COALESCE(:tituloMenu, titulo_menu),
                en_menu = COALESCE(:enMenu, en_menu),
                updatedAt = SYSDATETIMEOFFSET()
          WHERE id = :paginaId`,
        { tituloMenu: input.tituloMenu ?? null, enMenu: input.enMenu === undefined ? null : input.enMenu ? 1 : 0, paginaId },
        t,
      )
    }
    if (input.esInicio) await marcarInicio(t, sitioId, paginaId)
  })
  // La estructura (menú, dirección, inicio) se ve al instante en el sitio público.
  invalidarFoto()
  return paginaPorId(paginaId)
}

/** Mueve la página (y su subárbol) bajo otro padre y/o a otra posición entre sus hermanos. */
export async function moverPagina(u: Usuario, paginaId: number, input: { padreId: number | null; indice: number }): Promise<Pagina[]> {
  const sitioId = await sitioDePagina(paginaId)
  await assertAccesoSitio(u, sitioId, 'editar')
  await enTransaccion(async (t) => {
    const paginas = await paginasDeSitio(sitioId, t)
    const nodos = paginas.map(aNodo)
    const r = recalcularRutas(nodos, paginaId, { padreId: input.padreId })
    if (!r.ok) throw new SitioError(mensajeErrorArbol(r.error), 409)
    await ejecutar(`UPDATE dbo.rv_sitio_pagina SET padre_id = :padreId, updatedAt = SYSDATETIMEOFFSET() WHERE id = :paginaId`, { padreId: input.padreId, paginaId }, t)
    for (const [id, orden] of reordenar(nodos, paginaId, input.padreId, input.indice)) {
      await ejecutar(`UPDATE dbo.rv_sitio_pagina SET orden = :orden WHERE id = :id`, { orden, id }, t)
    }
    await aplicarRutas(t, r.cambios)
    await registrarRedirecciones(t, sitioId, r.cambios, paginas, u.username)
  })
  invalidarFoto()
  return paginasDeSitio(sitioId)
}

/**
 * Borrado lógico. Una página con subpáginas no se borra (primero se mueven o borran ellas), ni
 * la de inicio. Si está publicada, quitarla de internet exige `.publicar`, rol de publicador y
 * motivo, y queda en rv_sitio_publicacion como despublicación.
 */
export async function eliminarPagina(req: Request, u: Usuario, paginaId: number, motivo: string | undefined): Promise<void> {
  const sitioId = await sitioDePagina(paginaId)
  await assertAccesoSitio(u, sitioId, 'editar')
  const pagina = await paginaPorId(paginaId)
  const enLinea = pagina.estado === 'publicada' || pagina.estado === 'con_cambios'
  if (enLinea) {
    await assertAccesoSitio(u, sitioId, 'publicar')
    if (!motivo) throw new SitioError('La página está publicada: escribe el motivo para retirarla.', 400)
  }
  if (pagina.esInicio) throw new SitioError('No se puede eliminar la página de inicio. Marca otra como inicio primero.', 409)
  const hijas = await consultarUno<{ n: number }>(
    `SELECT COUNT(*) AS n FROM dbo.rv_sitio_pagina WHERE padre_id = :paginaId AND deletedAt IS NULL`,
    { paginaId },
  )
  if (Number(hijas?.n ?? 0) > 0) throw new SitioError('La página tiene subpáginas. Muévelas o elimínalas primero.', 409)

  await enTransaccion(async (t) => {
    if (enLinea) {
      await ejecutar(
        `INSERT INTO dbo.rv_sitio_publicacion (sitio_id, pagina_id, version_id, accion, motivo, user_id, usuario)
         VALUES (:sitioId, :paginaId, NULL, 'despublicar', :motivo, :userId, :username)`,
        { sitioId, paginaId, motivo, userId: userId(u), username: u.username },
        t,
      )
    }
    await ejecutar(
      `UPDATE dbo.rv_sitio_pagina SET deletedAt = SYSDATETIMEOFFSET(), updatedAt = SYSDATETIMEOFFSET(), estado = 'despublicada', version_publicada_id = NULL
        WHERE id = :paginaId`,
      { paginaId },
      t,
    )
    await ejecutar(`UPDATE dbo.rv_sitio_redireccion SET deletedAt = SYSDATETIMEOFFSET() WHERE pagina_id = :paginaId AND deletedAt IS NULL`, { paginaId }, t)
    await auditar(req, u, 'PAGINA_ELIMINAR', { sitioId, paginaId, ruta: pagina.ruta, estabaPublicada: enLinea, motivo: motivo ?? null }, t)
  })
  if (enLinea) invalidarFoto()
}

/* ── Contenido: guardar, restaurar, descartar ─────────────────────────────────────────────── */

/**
 * Comprueba que lo que referencian los bloques existe EN ESTE SITIO: archivos vivos de su
 * biblioteca (imágenes donde va una imagen, PDF en el visor de PDF) y páginas vivas. Devuelve errores legibles.
 */
async function verificarReferencias(sitioId: number, bloques: Bloque[]): Promise<string[]> {
  const { archivoIds, paginaIds } = extraerReferencias(bloques)
  const errores: string[] = []
  if (archivoIds.length > 0) {
    const filas = await consultar<{ id: number; extension: string; titulo: string }>(
      `SELECT id, extension, titulo FROM dbo.rv_sitio_archivo WHERE id IN (:ids) AND sitio_id = :sitioId AND deletedAt IS NULL`,
      { ids: archivoIds, sitioId },
    )
    const vivos = new Map(filas.map((f) => [Number(f.id), f]))
    const faltan = archivoIds.filter((id) => !vivos.has(id))
    if (faltan.length > 0) errores.push(`Hay ${faltan.length} archivo(s) que ya no están en la biblioteca (id ${faltan.join(', ')}). Quítalos o vuelve a subirlos.`)
    for (const id of extraerImagenIds(bloques)) {
      const f = vivos.get(id)
      if (f && !esImagen(f.extension)) errores.push(`"${f.titulo}" no es una imagen y está puesto donde va una imagen.`)
    }
    for (const id of extraerPdfIds(bloques)) {
      const f = vivos.get(id)
      if (f && f.extension !== 'pdf') errores.push(`"${f.titulo}" no es un PDF y está puesto en un visor de PDF.`)
    }
  }
  if (paginaIds.length > 0) {
    const filas = await consultar<{ id: number }>(
      `SELECT id FROM dbo.rv_sitio_pagina WHERE id IN (:ids) AND sitio_id = :sitioId AND deletedAt IS NULL`,
      { ids: paginaIds, sitioId },
    )
    const vivas = new Set(filas.map((f) => Number(f.id)))
    const faltan = paginaIds.filter((id) => !vivas.has(id))
    if (faltan.length > 0) errores.push(`Hay enlaces a ${faltan.length} página(s) que ya no existen. Corrígelos.`)
  }
  return errores
}

function estadoTrasGuardar(estado: EstadoPagina): EstadoPagina {
  return estado === 'publicada' ? 'con_cambios' : estado
}

async function guardarVersionNueva(
  u: Usuario,
  paginaId: number,
  basadaEnVersionId: number | null,
  datos: DatosVersion,
) {
  const sitioId = await sitioDePagina(paginaId)
  await assertAccesoSitio(u, sitioId, 'editar')
  const errores = await verificarReferencias(sitioId, datos.bloques)
  if (datos.imagenId) {
    const img = await consultarUno<{ extension: string }>(
      `SELECT extension FROM dbo.rv_sitio_archivo WHERE id = :id AND sitio_id = :sitioId AND deletedAt IS NULL`,
      { id: datos.imagenId, sitioId },
    )
    if (!img) errores.push('La imagen de portada ya no está en la biblioteca.')
    else if (!esImagen(img.extension)) errores.push('La portada debe ser una imagen.')
  }
  if (errores.length > 0) throw new SitioError(errores[0] as string, 400, { referencias: errores })
  await enTransaccion(async (t) => {
    const pagina = await paginaPorId(paginaId, t, true)
    // Página con plantilla (la landing con escena 3D): la estructura es fija; solo cambian los textos.
    if (pagina.plantilla) {
      const estructura = validarEstructuraPlantilla(pagina.plantilla, datos.bloques)
      if (estructura.length > 0) throw new SitioError(estructura[0] as string, 400, { estructura })
    }
    if (pagina.versionBorradorId !== basadaEnVersionId) {
      throw new SitioError(
        'Alguien más guardó cambios en esta página mientras la editabas. Copia lo que necesites, recarga y vuelve a aplicar tus cambios.',
        409,
        { versionActualId: pagina.versionBorradorId },
      )
    }
    const versionId = await insertarVersion(t, u, paginaId, datos)
    await ejecutar(
      `UPDATE dbo.rv_sitio_pagina SET version_borrador_id = :versionId, estado = :estado, updatedAt = SYSDATETIMEOFFSET() WHERE id = :paginaId`,
      { versionId, estado: estadoTrasGuardar(pagina.estado), paginaId },
      t,
    )
  })
  return obtenerPagina(u, paginaId)
}

/** "Guardar borrador": inserta una versión nueva (nunca modifica una existente). */
export async function guardarBorrador(u: Usuario, paginaId: number, input: Guardar) {
  const r = validarBloques(input.bloques)
  if (!r.ok) throw new SitioError('El contenido tiene errores. Revisa los bloques marcados.', 400, { bloques: r.errores })
  return guardarVersionNueva(u, paginaId, input.basadaEnVersionId, {
    titulo: input.titulo,
    descripcion: input.descripcion,
    bloques: r.bloques,
    nota: input.nota,
    origen: 'edicion',
    firma: input.firma,
    fechaNota: input.fechaNota,
    imagenId: input.imagenId,
  })
}

/**
 * Versión que crea el importador del Google Site (origen 'importacion'). Mismas validaciones que
 * un guardado normal; queda como BORRADOR, nunca publica.
 */
export async function guardarVersionImportada(
  u: Usuario,
  paginaId: number,
  datos: { titulo: string; descripcion: string | null; bloques: Bloque[]; nota: string | null },
) {
  const pagina = await paginaPorId(paginaId)
  return guardarVersionNueva(u, paginaId, pagina.versionBorradorId, { ...datos, origen: 'importacion' })
}

/** "Restaurar": copia una versión vieja a una versión NUEVA (la historia no se reescribe). */
export async function restaurarVersion(u: Usuario, paginaId: number, versionId: number, basadaEnVersionId: number | null, nota: string | null) {
  const vieja = await obtenerVersion(u, paginaId, versionId)
  if (vieja.erroresEsquema.length > 0) throw new SitioError('Esta versión ya no es compatible con el editor y no se puede restaurar.', 409)
  return guardarVersionNueva(u, paginaId, basadaEnVersionId, {
    titulo: vieja.titulo,
    descripcion: vieja.descripcion,
    bloques: vieja.bloques as Bloque[],
    nota: nota ?? `Restaurada de la versión ${vieja.numero}`,
    origen: 'restauracion',
    restauradaDeId: vieja.id,
    firma: vieja.firma,
    fechaNota: vieja.fechaNota,
    imagenId: vieja.imagenId,
  })
}

/** "Descartar cambios": el borrador vuelve a ser lo publicado. */
export async function descartarCambios(u: Usuario, paginaId: number) {
  const sitioId = await sitioDePagina(paginaId)
  await assertAccesoSitio(u, sitioId, 'editar')
  await enTransaccion(async (t) => {
    const pagina = await paginaPorId(paginaId, t, true)
    if (pagina.estado !== 'con_cambios' || !pagina.versionPublicadaId) throw new SitioError('No hay cambios sin publicar que descartar.', 409)
    await ejecutar(
      `UPDATE dbo.rv_sitio_pagina SET version_borrador_id = version_publicada_id, estado = 'publicada', updatedAt = SYSDATETIMEOFFSET() WHERE id = :paginaId`,
      { paginaId },
      t,
    )
  })
  return obtenerPagina(u, paginaId)
}

/* ── Publicación ──────────────────────────────────────────────────────────────────────────── */

export interface AvisoPublicacion {
  tipo: 'sitio_no_activo' | 'ancestro_no_publicado' | 'subpaginas_ocultas'
  mensaje: string
}

/**
 * Publica el borrador actual. `versionId` es la versión que la persona revisó: si el borrador
 * cambió desde entonces (otra persona guardó), 409 en lugar de publicar algo que nadie vio.
 */
export async function publicarPagina(req: Request, u: Usuario, paginaId: number, input: { motivo: string; versionId: number }) {
  const sitioId = await sitioDePagina(paginaId)
  await assertAccesoSitio(u, sitioId, 'publicar')
  const pagina = await paginaPorId(paginaId)
  if (pagina.versionBorradorId !== input.versionId) {
    throw new SitioError('El borrador cambió desde que lo revisaste. Recarga la página y revisa de nuevo antes de publicar.', 409)
  }
  if (pagina.estado === 'publicada' && pagina.versionPublicadaId === input.versionId) {
    throw new SitioError('Esta versión ya está publicada.', 409)
  }
  const version = await versionPorId(input.versionId, pagina)
  if (version.erroresEsquema.length > 0) throw new SitioError('El borrador tiene errores y no se puede publicar.', 400, { bloques: version.erroresEsquema })
  const errores = await verificarReferencias(sitioId, version.bloques as Bloque[])
  if (errores.length > 0) throw new SitioError(errores[0] as string, 400, { referencias: errores })

  // Puntero + bitácora, en una transacción. Los binarios no se copian a ningún lado: la API
  // pública los sirve desde la biblioteca en cuanto la vista los lista.
  await enTransaccion(async (t) => {
    const bloqueada = await paginaPorId(paginaId, t, true)
    if (bloqueada.versionBorradorId !== input.versionId) {
      throw new SitioError('El borrador cambió mientras publicabas. Recarga y revisa de nuevo.', 409)
    }
    await ejecutar(
      `UPDATE dbo.rv_sitio_pagina
          SET version_publicada_id = :versionId, estado = 'publicada', publicada_en = SYSDATETIMEOFFSET(),
              publicada_por = :username, updatedAt = SYSDATETIMEOFFSET()
        WHERE id = :paginaId`,
      { versionId: input.versionId, username: u.username, paginaId },
      t,
    )
    await ejecutar(
      `INSERT INTO dbo.rv_sitio_publicacion (sitio_id, pagina_id, version_id, accion, motivo, user_id, usuario)
       VALUES (:sitioId, :paginaId, :versionId, 'publicar', :motivo, :userId, :username)`,
      { sitioId, paginaId, versionId: input.versionId, motivo: input.motivo, userId: userId(u), username: u.username },
      t,
    )
    await auditar(req, u, 'PAGINA_PUBLICAR', { sitioId, paginaId, ruta: pagina.ruta, versionId: input.versionId, numero: version.numero, motivo: input.motivo }, t)
  })

  invalidarFoto()
  return { ...(await obtenerPagina(u, paginaId)), avisos: await avisosVisibilidad(sitioId, paginaId) }
}

export async function despublicarPagina(req: Request, u: Usuario, paginaId: number, motivo: string) {
  const sitioId = await sitioDePagina(paginaId)
  await assertAccesoSitio(u, sitioId, 'publicar')
  const pagina = await paginaPorId(paginaId)
  if (pagina.estado !== 'publicada' && pagina.estado !== 'con_cambios') throw new SitioError('La página no está publicada.', 409)
  await enTransaccion(async (t) => {
    await ejecutar(
      `UPDATE dbo.rv_sitio_pagina SET estado = 'despublicada', version_publicada_id = NULL, updatedAt = SYSDATETIMEOFFSET() WHERE id = :paginaId`,
      { paginaId },
      t,
    )
    await ejecutar(
      `INSERT INTO dbo.rv_sitio_publicacion (sitio_id, pagina_id, version_id, accion, motivo, user_id, usuario)
       VALUES (:sitioId, :paginaId, NULL, 'despublicar', :motivo, :userId, :username)`,
      { sitioId, paginaId, motivo, userId: userId(u), username: u.username },
      t,
    )
    await auditar(req, u, 'PAGINA_DESPUBLICAR', { sitioId, paginaId, ruta: pagina.ruta, motivo }, t)
  })
  invalidarFoto()
  const todas = await paginasDeSitio(sitioId)
  const ocultas = todas.filter((p) => (p.estado === 'publicada' || p.estado === 'con_cambios') && p.ruta.startsWith(`${pagina.ruta}/`)).length
  const avisos: AvisoPublicacion[] =
    ocultas > 0 ? [{ tipo: 'subpaginas_ocultas', mensaje: `${ocultas} subpágina(s) publicada(s) también dejaron de verse en internet.` }] : []
  return { ...(await obtenerPagina(u, paginaId)), avisos }
}

/** Por qué una página publicada podría no verse todavía en internet. */
async function avisosVisibilidad(sitioId: number, paginaId: number): Promise<AvisoPublicacion[]> {
  const avisos: AvisoPublicacion[] = []
  const sitio = await consultarUno<{ estado: string }>(`SELECT estado FROM dbo.rv_sitio WHERE id = :sitioId`, { sitioId })
  if (sitio?.estado !== 'activo') {
    avisos.push({ tipo: 'sitio_no_activo', mensaje: 'El sitio todavía no está activo: la página se verá en internet cuando un administrador lo active.' })
  }
  const todas = await paginasDeSitio(sitioId)
  const cadena = ancestrosDe(todas.map(aNodo), paginaId)
  if (Array.isArray(cadena)) {
    const porId = new Map(todas.map((p) => [p.id, p]))
    const sinPublicar = cadena.map((n) => porId.get(n.id)).filter((p) => p && p.estado !== 'publicada' && p.estado !== 'con_cambios')
    if (sinPublicar.length > 0) {
      avisos.push({
        tipo: 'ancestro_no_publicado',
        mensaje: `No se verá hasta que se publique: ${sinPublicar.map((p) => `"${p?.tituloMenu}"`).join(', ')}.`,
      })
    }
  }
  return avisos
}

/* ── Vista previa ─────────────────────────────────────────────────────────────────────────── */

/**
 * La página como la vería el ciudadano, pero con el BORRADOR (o una versión del historial):
 * mismo contrato `PaginaPublica` que responde api-sia, para que el CMS use el mismo renderer
 * (`PaginaMicrositio` de @redvida/bloques). Incluye la firma para pedir los archivos.
 */
export async function vistaPrevia(u: Usuario, paginaId: number, versionId?: number): Promise<{ pagina: PaginaPublica; firma: FirmaArchivos; erroresEsquema: ErrorValidacion[] }> {
  const sitioId = await sitioDePagina(paginaId)
  await assertAccesoSitio(u, sitioId, 'ver')
  const pagina = await paginaPorId(paginaId)
  const id = versionId ?? pagina.versionBorradorId
  if (!id) throw new SitioError('La página no tiene contenido todavía.', 404)
  const version = await versionPorId(id, pagina)
  if (version.paginaId !== paginaId) throw new SitioError('La versión no es de esta página.', 404)
  const bloques = version.bloques as Bloque[]
  const { paginaIds } = extraerReferencias(bloques)
  // La portada de la noticia cuenta como archivo de la página.
  const archivoIds = [...new Set([...extraerReferencias(bloques).archivoIds, ...(version.imagenId ? [version.imagenId] : [])])]

  const archivos: Record<number, ArchivoPublico> = {}
  if (archivoIds.length > 0) {
    const filas = await consultar<Fila>(
      `SELECT * FROM dbo.rv_sitio_archivo WHERE id IN (:ids) AND sitio_id = :sitioId AND deletedAt IS NULL`,
      { ids: archivoIds, sitioId },
    )
    for (const r of filas) {
      archivos[Number(r.id)] = {
        id: Number(r.id),
        sha256: String(r.sha256),
        extension: String(r.extension) as ArchivoPublico['extension'],
        mime: String(r.mime),
        bytes: Number(r.bytes),
        nombreDescarga: String(r.nombre_descarga),
        titulo: String(r.titulo),
        descripcion: str(r.descripcion),
        anio: num(r.anio),
        altTexto: str(r.alt_texto),
        ancho: num(r.ancho),
        alto: num(r.alto),
        ...(esSoloLectura(r) ? { soloLectura: true } : {}),
      }
    }
  }

  const todas = await paginasDeSitio(sitioId)
  const porId = new Map(todas.map((p) => [p.id, p]))
  const enlace = (p: Pagina): PaginaEnlace => ({ id: p.id, ruta: p.ruta, titulo: p.tituloMenu })
  const paginas: Record<number, PaginaEnlace> = {}
  for (const pid of paginaIds) {
    const p = porId.get(pid)
    if (p) paginas[pid] = enlace(p)
  }
  const cadena = ancestrosDe(todas.map(aNodo), paginaId)

  // Bloques «Noticias»: la vista previa muestra las noticias YA publicadas, como el sitio.
  let listas: ReturnType<typeof noticiasDe> = { noticias: {}, archivos: {} }
  let pubs: ReturnType<typeof publicacionesDe> = { publicaciones: {}, conteo: {} }
  const origenes = origenesDeNoticias(bloques)
  const conPubs = JSON.stringify(bloques).includes('"publicaciones"') || bloques.some((b) => b.tipo === 'personas')
  if (origenes.length > 0 || conPubs) {
    try {
      const foto = await obtenerFoto()
      if (origenes.length > 0) listas = noticiasDe(foto, origenes)
      pubs = publicacionesDe(foto, bloques)
    } catch (error) {
      if (!(error instanceof SitioNoDisponible)) throw error
    }
  }

  return {
    pagina: {
      id: pagina.id,
      ruta: pagina.ruta,
      titulo: version.titulo,
      descripcion: version.descripcion,
      plantilla: pagina.plantilla,
      firma: version.firma,
      fechaNota: version.fechaNota,
      imagenId: version.imagenId,
      publicadaEn: pagina.publicadaEn,
      ancestros: Array.isArray(cadena) ? cadena.map((n) => porId.get(n.id)).filter((p): p is Pagina => Boolean(p)).map(enlace) : [],
      bloques,
      archivos: { ...listas.archivos, ...archivos },
      paginas,
      ...(origenes.length ? { noticias: listas.noticias } : {}),
      ...(Object.keys(pubs.publicaciones).length ? { publicaciones: pubs.publicaciones } : {}),
      ...(Object.keys(pubs.conteo).length ? { conteoPublicaciones: pubs.conteo } : {}),
    },
    firma: firmarSitio(sitioId),
    erroresEsquema: version.erroresEsquema,
  }
}

/** Bitácora de publicación de una página (rv_sitio_publicacion), la más reciente primero. */
export async function historialPublicacion(u: Usuario, paginaId: number) {
  const sitioId = await sitioDePagina(paginaId)
  await assertAccesoSitio(u, sitioId, 'ver')
  const filas = await consultar<Fila>(
    `SELECT pu.id, pu.accion, pu.motivo, pu.usuario, pu.createdAt, pu.version_id, v.numero
       FROM dbo.rv_sitio_publicacion pu
       LEFT JOIN dbo.rv_sitio_version v ON v.id = pu.version_id
      WHERE pu.pagina_id = :paginaId
      ORDER BY pu.createdAt DESC, pu.id DESC`,
    { paginaId },
  )
  return filas.map((r) => ({
    id: Number(r.id),
    accion: r.accion as 'publicar' | 'despublicar',
    motivo: String(r.motivo),
    usuario: String(r.usuario),
    fecha: fechaIso(r.createdAt),
    versionId: num(r.version_id),
    versionNumero: num(r.numero),
  }))
}
