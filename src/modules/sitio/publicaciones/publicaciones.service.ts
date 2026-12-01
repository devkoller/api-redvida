import type { Request } from "express"
import { z } from "zod/v3"
import { esUrlExterna, TIPOS_PUBLICACION } from "@redvida/bloques"

import { assertAccesoSitio, tiene, userId } from "../sitio.access"
import { auditar } from "../sitio.audit"
import { consultar, consultarUno, ejecutar, enTransaccion, fechaIso, insertar } from "../sitio.db"
import { SitioError } from "../sitio.errors"
import { PERMISO_PUBLICAR } from "../sitio.permissions"
import type { Usuario } from "../sitio.types"
import { invalidarFoto } from "../publico/foto"

/**
 * Publicaciones del equipo (028): un catálogo de enlaces a artículos, capítulos, ponencias…
 * publicados fuera del sitio, ligados a los integrantes por su página de perfil. No se
 * versionan como las páginas: se editan y se muestran u ocultan (`visible`) al instante.
 * Mostrar u ocultar exige `cms:publish`, igual que publicar una página.
 */

type Fila = Record<string, unknown>
const str = (v: unknown) => (v === null || v === undefined || v === "" ? null : String(v))

export interface Publicacion {
	id: number
	titulo: string
	autores: string | null
	medio: string | null
	anio: number | null
	tipo: (typeof TIPOS_PUBLICACION)[number]
	url: string
	doi: string | null
	resumen: string | null
	visible: boolean
	/** Integrantes ligados, por su página de perfil. */
	miembros: Array<{ paginaId: number; titulo: string; ruta: string; publicada: boolean }>
	creadoPor: string
	updatedAt: string | null
}

const texto = (max: number) =>
	z
		.string()
		.trim()
		.max(max, `Máximo ${max} caracteres.`)
		.nullish()
		.transform((v) => v || null)

/** «https://doi.org/10.1/xyz», «doi:10.1/xyz» o «10.1/xyz» → «10.1/xyz». */
export function normalizarDoi(valor: string | null | undefined): string | null {
	if (!valor) return null
	const limpio = valor.trim().replace(/^https?:\/\/(dx\.)?doi\.org\//i, "").replace(/^doi:\s*/i, "")
	return /^10\.\d{4,9}\/\S+$/.test(limpio) ? limpio : null
}

export const publicacionSchema = z
	.object({
		titulo: z.string().trim().min(3, "Escriba el título.").max(500),
		autores: texto(1000),
		medio: texto(300),
		anio: z
			.number()
			.int()
			.min(1900, "Año inválido.")
			.max(2200, "Año inválido.")
			.nullish()
			.transform((v) => v ?? null),
		tipo: z.enum(TIPOS_PUBLICACION).default("articulo"),
		url: z.string().trim().max(2000).refine(esUrlExterna, "El enlace debe empezar con https:// o http://."),
		doi: z
			.string()
			.trim()
			.max(200)
			.nullish()
			.transform((v) => (v ? v : null))
			.refine((v) => v === null || normalizarDoi(v) !== null, "El DOI no parece válido (ej. 10.1016/j.xxx.2025.01.001).")
			.transform((v) => normalizarDoi(v)),
		resumen: texto(1000),
		visible: z.boolean().default(false),
		/** Páginas de perfil de los integrantes, en el orden en que firman. */
		miembros: z.array(z.number().int().positive()).max(30).default([]),
	})
	.strict()
export type DatosPublicacion = z.output<typeof publicacionSchema>

export const filtrosPublicacionesSchema = z.object({
	q: z.string().trim().max(100).optional(),
	miembro: z.coerce.number().int().positive().optional(),
	visible: z.enum(["si", "no"]).optional(),
	pagina: z.coerce.number().int().min(1).default(1),
	porPagina: z.coerce.number().int().min(1).max(100).default(25),
})

function aPublicacion(r: Fila, miembros: Publicacion["miembros"]): Publicacion {
	return {
		id: Number(r.id),
		titulo: String(r.titulo),
		autores: str(r.autores),
		medio: str(r.medio),
		anio: r.anio === null || r.anio === undefined ? null : Number(r.anio),
		tipo: r.tipo as Publicacion["tipo"],
		url: String(r.url),
		doi: str(r.doi),
		resumen: str(r.resumen),
		visible: r.visible === true || Number(r.visible) === 1,
		miembros,
		creadoPor: String(r.creado_por),
		updatedAt: fechaIso(r.updatedAt),
	}
}

async function miembrosDe(ids: number[]): Promise<Map<number, Publicacion["miembros"]>> {
	const m = new Map<number, Publicacion["miembros"]>()
	if (ids.length === 0) return m
	const filas = await consultar<Fila>(
		`SELECT aa.articulo_id, aa.pagina_id, p.titulo_menu, p.ruta, p.estado
       FROM dbo.rv_sitio_articulo_autor aa
       JOIN dbo.rv_sitio_pagina p ON p.id = aa.pagina_id AND p.deletedAt IS NULL
      WHERE aa.articulo_id IN (:ids)
      ORDER BY aa.articulo_id, aa.orden`,
		{ ids },
	)
	for (const f of filas) {
		const lista = m.get(Number(f.articulo_id)) ?? []
		lista.push({
			paginaId: Number(f.pagina_id),
			titulo: String(f.titulo_menu),
			ruta: String(f.ruta),
			publicada: f.estado === "publicada" || f.estado === "con_cambios",
		})
		m.set(Number(f.articulo_id), lista)
	}
	return m
}

function sinMigracion(error: unknown): never {
	const e = error as { original?: { message?: string; errors?: { message?: string }[] } }
	const mensajes = [e?.original?.message, ...(e?.original?.errors ?? []).map((x) => x?.message)].join(" ")
	if (/Invalid object name/i.test(mensajes)) throw new SitioError("Falta la migración 028 (publicaciones) en la base de datos.", 503)
	throw error
}

export async function listarPublicaciones(u: Usuario, sitioId: number, f: z.output<typeof filtrosPublicacionesSchema>) {
	await assertAccesoSitio(u, sitioId, "ver")
	const condiciones = ["a.sitio_id = :sitioId", "a.deletedAt IS NULL"]
	const valores: Record<string, unknown> = { sitioId }
	if (f.q) {
		condiciones.push(`(a.titulo LIKE '%' + :q + '%' OR a.autores LIKE '%' + :q + '%' OR a.medio LIKE '%' + :q + '%' OR a.doi LIKE '%' + :q + '%')`)
		valores.q = f.q
	}
	if (f.miembro) {
		condiciones.push(`EXISTS (SELECT 1 FROM dbo.rv_sitio_articulo_autor aa WHERE aa.articulo_id = a.id AND aa.pagina_id = :miembro)`)
		valores.miembro = f.miembro
	}
	if (f.visible) condiciones.push(f.visible === "si" ? "a.visible = 1" : "a.visible = 0")
	const desde = (f.pagina - 1) * f.porPagina
	const filas = await consultar<Fila>(
		`SELECT * FROM (
        SELECT a.*, ROW_NUMBER() OVER (ORDER BY ISNULL(a.anio, 0) DESC, a.id DESC) AS fila, COUNT(*) OVER () AS total
          FROM dbo.rv_sitio_articulo a WHERE ${condiciones.join(" AND ")}
     ) y WHERE y.fila > :desde AND y.fila <= :hasta ORDER BY y.fila`,
		{ ...valores, desde, hasta: desde + f.porPagina },
	).catch(sinMigracion)
	const miembros = await miembrosDe(filas.map((r) => Number(r.id)))
	return {
		total: Number(filas[0]?.total ?? 0),
		pagina: f.pagina,
		porPagina: f.porPagina,
		elementos: filas.map((r) => aPublicacion(r, miembros.get(Number(r.id)) ?? [])),
	}
}

export async function obtenerPublicacion(u: Usuario, sitioId: number, id: number): Promise<Publicacion> {
	await assertAccesoSitio(u, sitioId, "ver")
	const r = await consultarUno<Fila>(`SELECT * FROM dbo.rv_sitio_articulo WHERE id = :id AND sitio_id = :sitioId AND deletedAt IS NULL`, { id, sitioId }).catch(
		sinMigracion,
	)
	if (!r) throw new SitioError("La publicación no existe.", 404)
	return aPublicacion(r, (await miembrosDe([id])).get(id) ?? [])
}

/** Los integrantes deben ser páginas vivas del sitio (sus perfiles). */
async function validarMiembros(sitioId: number, ids: number[]): Promise<void> {
	if (ids.length === 0) return
	const vivas = await consultar<{ id: number }>(`SELECT id FROM dbo.rv_sitio_pagina WHERE id IN (:ids) AND sitio_id = :sitioId AND deletedAt IS NULL`, {
		ids,
		sitioId,
	})
	if (vivas.length !== new Set(ids).size) throw new SitioError("Uno de los integrantes elegidos ya no existe.", 400)
}

/** Sin `cms:publish`, una publicación se guarda oculta (no puede salir a internet sola). */
const visibleSegun = (u: Usuario, pedido: boolean) => pedido && tiene(u, PERMISO_PUBLICAR)

export async function guardarPublicacion(req: Request, u: Usuario, sitioId: number, id: number | null, d: DatosPublicacion): Promise<Publicacion> {
	await assertAccesoSitio(u, sitioId, "editar")
	await validarMiembros(sitioId, d.miembros)
	const valores = {
		sitioId,
		titulo: d.titulo,
		autores: d.autores,
		medio: d.medio,
		anio: d.anio,
		tipo: d.tipo,
		url: d.url,
		doi: d.doi,
		resumen: d.resumen,
		visible: visibleSegun(u, d.visible) ? 1 : 0,
	}
	const articuloId = await enTransaccion(async (t) => {
		let nuevo = id
		if (id === null) {
			nuevo = await insertar(
				`INSERT INTO dbo.rv_sitio_articulo (sitio_id, titulo, autores, medio, anio, tipo, url, doi, resumen, visible, creado_por_user_id, creado_por)
         OUTPUT INSERTED.id
         VALUES (:sitioId, :titulo, :autores, :medio, :anio, :tipo, :url, :doi, :resumen, :visible, :userId, :username)`,
				{ ...valores, userId: userId(u), username: u.username },
				t,
			)
		} else {
			const previa = await consultarUno<{ visible: boolean | number }>(
				`SELECT visible FROM dbo.rv_sitio_articulo WITH (UPDLOCK) WHERE id = :id AND sitio_id = :sitioId AND deletedAt IS NULL`,
				{ id, sitioId },
				t,
			)
			if (!previa) throw new SitioError("La publicación no existe.", 404)
			// Sin permiso de publicar no se cambia la visibilidad: se conserva la que tenía.
			const visible = tiene(u, PERMISO_PUBLICAR) ? valores.visible : Number(previa.visible) ? 1 : 0
			await ejecutar(
				`UPDATE dbo.rv_sitio_articulo
            SET titulo = :titulo, autores = :autores, medio = :medio, anio = :anio, tipo = :tipo, url = :url,
                doi = :doi, resumen = :resumen, visible = :visible, updatedAt = SYSDATETIMEOFFSET()
          WHERE id = :id`,
				{ ...valores, visible, id },
				t,
			)
			await ejecutar(`DELETE FROM dbo.rv_sitio_articulo_autor WHERE articulo_id = :id`, { id }, t)
		}
		for (const [orden, paginaId] of [...new Set(d.miembros)].entries()) {
			await ejecutar(`INSERT INTO dbo.rv_sitio_articulo_autor (articulo_id, pagina_id, orden) VALUES (:id, :paginaId, :orden)`, { id: nuevo, paginaId, orden }, t)
		}
		return nuevo as number
	})
	await auditar(req, u, "SITIO_CONFIGURAR", { sitioId, publicacion: articuloId, accion: id === null ? "crear" : "editar", titulo: d.titulo })
	invalidarFoto()
	return obtenerPublicacion(u, sitioId, articuloId)
}

export async function cambiarVisible(req: Request, u: Usuario, sitioId: number, id: number, visible: boolean): Promise<Publicacion> {
	await assertAccesoSitio(u, sitioId, "publicar")
	await ejecutar(`UPDATE dbo.rv_sitio_articulo SET visible = :v, updatedAt = SYSDATETIMEOFFSET() WHERE id = :id AND sitio_id = :sitioId AND deletedAt IS NULL`, {
		v: visible ? 1 : 0,
		id,
		sitioId,
	})
	await auditar(req, u, "SITIO_CONFIGURAR", { sitioId, publicacion: id, visible })
	invalidarFoto()
	return obtenerPublicacion(u, sitioId, id)
}

export async function eliminarPublicacion(req: Request, u: Usuario, sitioId: number, id: number): Promise<void> {
	await assertAccesoSitio(u, sitioId, "editar")
	const actual = await obtenerPublicacion(u, sitioId, id)
	if (actual.visible && !tiene(u, PERMISO_PUBLICAR)) throw new SitioError("Está visible en el sitio: pida a quien publica que la oculte o la elimine.", 403)
	await ejecutar(`UPDATE dbo.rv_sitio_articulo SET deletedAt = SYSDATETIMEOFFSET(), updatedAt = SYSDATETIMEOFFSET() WHERE id = :id AND sitio_id = :sitioId`, { id, sitioId })
	await auditar(req, u, "SITIO_CONFIGURAR", { sitioId, publicacion: id, accion: "eliminar", titulo: actual.titulo })
	invalidarFoto()
}

/** Datos de Crossref (api.crossref.org, pública) para autocompletar por DOI. */
export interface DatosDoi {
	doi: string
	titulo: string | null
	autores: string | null
	medio: string | null
	anio: number | null
	url: string
	tipo: (typeof TIPOS_PUBLICACION)[number]
}

const TIPO_CROSSREF: Record<string, DatosDoi["tipo"]> = {
	"journal-article": "articulo",
	"book-chapter": "capitulo",
	book: "libro",
	monograph: "libro",
	"proceedings-article": "ponencia",
	"posted-content": "divulgacion",
	dissertation: "tesis",
}

export async function buscarDoi(u: Usuario, sitioId: number, valor: string): Promise<DatosDoi> {
	await assertAccesoSitio(u, sitioId, "editar")
	const doi = normalizarDoi(valor)
	if (!doi) throw new SitioError("Escriba un DOI válido (ej. 10.1016/j.xxx.2025.01.001).", 400)
	let respuesta: Response
	try {
		respuesta = await fetch(`https://api.crossref.org/works/${encodeURIComponent(doi)}`, {
			headers: { Accept: "application/json", "User-Agent": "RedVida-CMS/1.0" },
			signal: AbortSignal.timeout(8000),
		})
	} catch {
		throw new SitioError("No se pudo consultar Crossref (sin conexión o tardó demasiado). Capture los datos a mano.", 502)
	}
	if (respuesta.status === 404) throw new SitioError("Crossref no conoce ese DOI. Revíselo o capture los datos a mano.", 404)
	if (!respuesta.ok) throw new SitioError("Crossref no respondió bien. Intente más tarde o capture los datos a mano.", 502)
	const m = ((await respuesta.json()) as { message?: Record<string, unknown> }).message ?? {}
	const primero = (v: unknown) => (Array.isArray(v) && typeof v[0] === "string" ? (v[0] as string) : null)
	const limpiar = (t: string | null) => (t ? t.replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim() : null)
	const autores = Array.isArray(m.author)
		? (m.author as Array<{ family?: string; given?: string; name?: string }>)
				.map((a) => (a.family ? `${a.family}${a.given ? ` ${a.given.split(/[\s-]+/).map((x) => x[0]).join("")}` : ""}` : (a.name ?? "")))
				.filter(Boolean)
				.join(", ")
		: null
	const fecha = (m.issued as { "date-parts"?: number[][] } | undefined)?.["date-parts"]?.[0]?.[0] ?? null
	return {
		doi,
		titulo: limpiar(primero(m.title)),
		autores: autores ? autores.slice(0, 1000) : null,
		medio: limpiar(primero(m["container-title"]) ?? (typeof m.publisher === "string" ? m.publisher : null)),
		anio: typeof fecha === "number" ? fecha : null,
		url: typeof m.URL === "string" && esUrlExterna(m.URL) ? m.URL : `https://doi.org/${doi}`,
		tipo: TIPO_CROSSREF[String(m.type)] ?? "otro",
	}
}
