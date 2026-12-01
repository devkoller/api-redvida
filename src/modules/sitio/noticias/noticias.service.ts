import type { Request } from "express"
import { z } from "zod/v3"
import { slugificar } from "@redvida/bloques"

import { assertAccesoSitio, sitioDePagina } from "../sitio.access"
import { consultar, consultarUno, fechaIso } from "../sitio.db"
import { SitioError } from "../sitio.errors"
import type { Pagina, Usuario } from "../sitio.types"
import { bloquesPaginaNoticias } from "../migracion/noticias-ejemplo"
import {
	crearPagina,
	despublicarPagina,
	guardarBorrador,
	listarPaginas,
	obtenerPagina,
	publicarPagina,
} from "../paginas/paginas.service"

/**
 * Administrador de noticias. Una noticia ES una página del constructor (plantilla `noticia`,
 * hija de «Noticias»), pero no se administra desde el árbol de páginas: con cientos de noticias
 * el árbol sería interminable. Aquí se listan, se crean (la página se genera sola, con la
 * dirección del título) y se activan o desactivan con un interruptor (= publicar/despublicar).
 *
 * Requiere las migraciones 026 (datos de noticia) y 027 (vistas).
 */

/** Dirección de la sección de noticias: la página padre de todas. */
export const RUTA_NOTICIAS = "noticias"

type Fila = Record<string, unknown>
const str = (v: unknown) => (v === null || v === undefined || v === "" ? null : String(v))
const num = (v: unknown) => (v === null || v === undefined ? null : Number(v))
const dia = (v: unknown): string | null => {
	if (!v) return null
	if (v instanceof Date) return Number.isNaN(v.getTime()) ? null : v.toISOString().slice(0, 10)
	return String(v).slice(0, 10)
}

export interface NoticiaResumen {
	id: number
	ruta: string
	titulo: string
	resumen: string | null
	firma: string | null
	fechaNota: string | null
	imagenId: number | null
	estado: Pagina["estado"]
	/** Se ve en el sitio (publicada o con cambios sin publicar). */
	activa: boolean
	/** Hay un borrador más nuevo que lo publicado. */
	conCambios: boolean
	/** El borrador no tiene bloques: no se puede activar todavía. */
	vacia: boolean
	vistas: number
	vistas30: number
	publicadaEn: string | null
	updatedAt: string | null
}

export const filtrosNoticiasSchema = z.object({
	q: z.string().trim().max(100).optional(),
	estado: z.enum(["activas", "inactivas", "cambios"]).optional(),
	pagina: z.coerce.number().int().min(1).default(1),
	porPagina: z.coerce.number().int().min(1).max(100).default(25),
})

export const crearNoticiaSchema = z.object({
	titulo: z.string().trim().min(3, "Escriba el título de la noticia.").max(300),
})

/** La página «Noticias». Si no existe y se pide, se crea (en borrador, en el menú, con su lista). */
async function seccion(u: Usuario, sitioId: number, crear: boolean): Promise<Pagina | null> {
	const paginas = await listarPaginas(u, sitioId)
	const existente = paginas.find((p) => p.ruta === RUTA_NOTICIAS)
	if (existente || !crear) return existente ?? null
	const nueva = await crearPagina(u, sitioId, { titulo: "Noticias", slug: RUTA_NOTICIAS, padreId: null, enMenu: true, esInicio: false })
	await guardarBorrador(u, nueva.id, {
		titulo: "Noticias",
		descripcion: "Noticias, boletines y actividades de RedVida.",
		bloques: bloquesPaginaNoticias(nueva.id),
		nota: "Sección de noticias (se creó con la primera noticia)",
		basadaEnVersionId: nueva.versionBorradorId,
	})
	return nueva
}

export async function listarNoticias(u: Usuario, sitioId: number, f: z.output<typeof filtrosNoticiasSchema>) {
	await assertAccesoSitio(u, sitioId, "ver")
	const condiciones = ["p.sitio_id = :sitioId", "p.deletedAt IS NULL", "p.plantilla = 'noticia'"]
	const valores: Record<string, unknown> = { sitioId }
	if (f.q) {
		condiciones.push(`(v.titulo LIKE '%' + :q + '%' OR v.firma LIKE '%' + :q + '%' OR v.descripcion LIKE '%' + :q + '%')`)
		valores.q = f.q
	}
	if (f.estado === "activas") condiciones.push(`p.estado IN ('publicada', 'con_cambios')`)
	if (f.estado === "inactivas") condiciones.push(`p.estado IN ('borrador', 'despublicada')`)
	if (f.estado === "cambios") condiciones.push(`p.estado = 'con_cambios'`)
	const desde = (f.pagina - 1) * f.porPagina
	let filas: Fila[]
	try {
		filas = await consultar<Fila>(
			`SELECT * FROM (
          SELECT p.id, p.ruta, p.estado, p.publicada_en, p.updatedAt, p.createdAt,
                 v.titulo, v.descripcion, v.firma, v.fecha_nota, v.imagen_archivo_id,
                 CASE WHEN v.bloques IS NULL OR LTRIM(RTRIM(v.bloques)) = '[]' THEN 1 ELSE 0 END AS vacia,
                 ISNULL((SELECT SUM(x.vistas) FROM dbo.rv_sitio_vista x WHERE x.pagina_id = p.id), 0) AS vistas,
                 ISNULL((SELECT SUM(x.vistas) FROM dbo.rv_sitio_vista x
                          WHERE x.pagina_id = p.id AND x.dia >= DATEADD(day, -29, CAST(SYSDATETIMEOFFSET() AS date))), 0) AS vistas30,
                 ROW_NUMBER() OVER (ORDER BY COALESCE(v.fecha_nota, CAST(p.createdAt AS date)) DESC, p.id DESC) AS fila,
                 COUNT(*) OVER () AS total
            FROM dbo.rv_sitio_pagina p
            JOIN dbo.rv_sitio_version v ON v.id = p.version_borrador_id
           WHERE ${condiciones.join(" AND ")}
       ) y WHERE y.fila > :desde AND y.fila <= :hasta ORDER BY y.fila`,
			{ ...valores, desde, hasta: desde + f.porPagina },
		)
	} catch (error) {
		const e = error as { original?: { message?: string; errors?: { message?: string }[] } }
		const mensajes = [e?.original?.message, ...(e?.original?.errors ?? []).map((x) => x?.message)].join(" ")
		if (/Invalid (column|object) name/i.test(mensajes)) {
			throw new SitioError("Faltan las migraciones de noticias (026 y 027) en la base de datos.", 503)
		}
		throw error
	}
	const seccionNoticias = await seccion(u, sitioId, false)
	return {
		total: Number(filas[0]?.total ?? 0),
		pagina: f.pagina,
		porPagina: f.porPagina,
		seccion: seccionNoticias ? { id: seccionNoticias.id, ruta: seccionNoticias.ruta, estado: seccionNoticias.estado } : null,
		elementos: filas.map(
			(r): NoticiaResumen => ({
				id: Number(r.id),
				ruta: String(r.ruta),
				titulo: String(r.titulo),
				resumen: str(r.descripcion),
				firma: str(r.firma),
				fechaNota: dia(r.fecha_nota),
				imagenId: num(r.imagen_archivo_id),
				estado: r.estado as Pagina["estado"],
				activa: r.estado === "publicada" || r.estado === "con_cambios",
				conCambios: r.estado === "con_cambios",
				vacia: Number(r.vacia) === 1,
				vistas: Number(r.vistas ?? 0),
				vistas30: Number(r.vistas30 ?? 0),
				publicadaEn: fechaIso(r.publicada_en),
				updatedAt: fechaIso(r.updatedAt),
			}),
		),
	}
}

/** Dirección libre dentro de «Noticias»: el título hecho slug y, si ya existe, «-2», «-3»… */
async function slugLibre(sitioId: number, padreId: number, titulo: string): Promise<string> {
	const base = (slugificar(titulo) || "noticia").slice(0, 100).replace(/-+$/, "")
	const usados = new Set(
		(
			await consultar<{ slug: string }>(
				`SELECT slug FROM dbo.rv_sitio_pagina WHERE sitio_id = :sitioId AND padre_id = :padreId AND deletedAt IS NULL AND slug LIKE :prefijo`,
				{ sitioId, padreId, prefijo: `${base}%` },
			)
		).map((f) => f.slug),
	)
	if (!usados.has(base)) return base
	for (let n = 2; ; n++) if (!usados.has(`${base}-${n}`)) return `${base}-${n}`
}

/** Nueva noticia: genera su página dentro de «Noticias» (y la sección, si aún no existe). */
export async function crearNoticia(u: Usuario, sitioId: number, input: z.output<typeof crearNoticiaSchema>): Promise<Pagina> {
	await assertAccesoSitio(u, sitioId, "editar")
	const padre = await seccion(u, sitioId, true)
	if (!padre) throw new SitioError("No se pudo preparar la sección de noticias.", 500)
	return crearPagina(u, sitioId, {
		titulo: input.titulo,
		slug: await slugLibre(sitioId, padre.id, input.titulo),
		padreId: padre.id,
		enMenu: false,
		esInicio: false,
		plantilla: "noticia",
	})
}

async function noticia(u: Usuario, paginaId: number) {
	const d = await obtenerPagina(u, paginaId)
	if (d.pagina.plantilla !== "noticia") throw new SitioError("Esa página no es una noticia.", 404)
	return d
}

/**
 * Activar = publicar el borrador vigente. Si la sección «Noticias» aún no está publicada, se
 * publica también: una página solo se ve si sus ancestros lo están.
 */
export async function activarNoticia(req: Request, u: Usuario, paginaId: number) {
	const d = await noticia(u, paginaId)
	if (!d.borrador) throw new SitioError("La noticia no tiene contenido.", 409)
	if ((d.borrador.bloques?.length ?? 0) === 0) {
		throw new SitioError("La noticia está vacía: escriba su contenido antes de activarla.", 409)
	}
	const sitioId = await sitioDePagina(paginaId)
	const padre = await seccion(u, sitioId, false)
	if (padre && padre.estado !== "publicada" && padre.estado !== "con_cambios" && padre.versionBorradorId) {
		await publicarPagina(req, u, padre.id, { versionId: padre.versionBorradorId, motivo: "Sección de noticias (se publicó al activar una noticia)" })
	}
	await publicarPagina(req, u, paginaId, { versionId: d.borrador.id, motivo: d.pagina.estado === "con_cambios" ? "Noticia: cambios publicados" : "Noticia activada" })
	return (await consultarUno<{ estado: string }>(`SELECT estado FROM dbo.rv_sitio_pagina WHERE id = :paginaId`, { paginaId }))?.estado
}

/** Desactivar = despublicar (la noticia y su historial se conservan; se reactiva con un clic). */
export async function desactivarNoticia(req: Request, u: Usuario, paginaId: number) {
	await noticia(u, paginaId)
	await despublicarPagina(req, u, paginaId, "Noticia desactivada")
	return "despublicada"
}
