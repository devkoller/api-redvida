import { createReadStream } from "node:fs"
import { stat } from "node:fs/promises"
import { Router, type NextFunction, type Request, type Response } from "express"
import type { ArchivoPublico } from "@redvida/bloques"

import { resolverDentroDeRaiz } from "../archivos/storage.service"
import { responder } from "../sitio.errors"
import { environment } from "@/config/environment"
import { buscar, resolverRuta, sitemap } from "./construir"
import { obtenerFoto, SitioNoDisponible } from "./foto"

/**
 * `/v1/sitio/publico` — lo que ve cualquiera, sin sesión. Portado de `sia/api-sia`.
 *
 * Solo consulta. Dos candados impiden que esto escriba o filtre borradores:
 *   1. Aquí: el guardia responde 405 a todo lo que no sea GET/HEAD/OPTIONS, y no existe ni una
 *      ruta de otro método (lo verifica `publico.routes.test.ts`).
 *   2. Los datos salen SOLO de la foto armada con las vistas rv_sitio_v_* (024), que ya filtran
 *      lo publicado. Un archivo se sirve solo si su sha256 está en la foto: un borrador es
 *      inalcanzable aunque alguien adivine su huella.
 *
 *   GET /sitio                     configuración pública y menú (árbol de páginas en menú)
 *   GET /pagina?ruta=…             versión publicada ('' = inicio) · { redirect } · 404
 *   GET /buscar?q=…                páginas y archivos
 *   GET /sitemap.xml
 *   GET /archivos/:sha/:nombre     binario (?modo=ver|descargar), caché inmutable
 *   GET /compartir/<ruta>          HTML con Open Graph para redes; manda a la página real
 */
export const publicoRouter = Router()

export const METODOS_PERMITIDOS = new Set(["GET", "HEAD", "OPTIONS"])

publicoRouter.use((req: Request, res: Response, next: NextFunction) => {
	if (METODOS_PERMITIDOS.has(req.method)) return next()
	res.setHeader("Allow", "GET, HEAD, OPTIONS")
	responder(res, 405, null, "El sitio público es de solo consulta.")
})

/** Respuestas JSON: caché corta en el navegador/proxy, alineada con la de la foto. */
function cacheCorta(res: Response) {
	res.setHeader("Cache-Control", "public, max-age=30, stale-while-revalidate=60")
}

const asincrono =
	(fn: (req: Request, res: Response) => Promise<void>) => (req: Request, res: Response) => {
		fn(req, res).catch((error: unknown) => {
			if (res.headersSent) return
			if (error instanceof SitioNoDisponible) {
				responder(res, 503, null, "El sitio no está disponible en este momento.")
				return
			}
			console.error("[sitio] error en la API pública", error)
			responder(res, 500, null, "No pudimos cargar la información. Intenta más tarde.")
		})
	}

publicoRouter.get(
	"/sitio",
	asincrono(async (_req, res) => {
		const foto = await obtenerFoto()
		cacheCorta(res)
		responder(res, 200, { sitio: foto.sitio, menu: foto.menu })
	}),
)

publicoRouter.get(
	"/pagina",
	asincrono(async (req, res) => {
		const ruta = typeof req.query.ruta === "string" ? req.query.ruta.slice(0, 500) : ""
		const r = resolverRuta(await obtenerFoto(), ruta)
		cacheCorta(res)
		if (r.tipo === "pagina") responder(res, 200, r.pagina)
		else if (r.tipo === "redireccion") responder(res, 200, { redirect: r.destino })
		else responder(res, 404, null, "La página no existe.")
	}),
)

publicoRouter.get(
	"/buscar",
	asincrono(async (req, res) => {
		const q = typeof req.query.q === "string" ? req.query.q.slice(0, 100) : ""
		cacheCorta(res)
		responder(res, 200, buscar(await obtenerFoto(), q))
	}),
)

publicoRouter.get(
	"/sitemap.xml",
	asincrono(async (req, res) => {
		const foto = await obtenerFoto()
		const base = foto.sitio.dominio ? `https://${foto.sitio.dominio}` : `${req.protocol}://${req.get("host") ?? ""}`
		res.setHeader("Content-Type", "application/xml; charset=utf-8")
		res.setHeader("Cache-Control", "public, max-age=3600")
		res.send(sitemap(foto, base))
	}),
)

/** Content-Disposition con nombre UTF-8 (RFC 6266/5987) y respaldo ASCII. */
export function disposicion(modo: "inline" | "attachment", nombre: string): string {
	const ascii = nombre
		.normalize("NFD")
		.replace(/[\u0300-\u036f]/g, "")
		.replace(/[^\x20-\x7e]/g, "_")
		.replace(/["\\]/g, "_")
	return `${modo}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(nombre)}`
}

async function enviarArchivo(req: Request, res: Response, archivo: ArchivoPublico, rutaRelativa: string): Promise<void> {
	// Solo consulta: se ve en el visor del sitio, pero no se entrega como descarga. Es un freno,
	// no una protección: el modo `ver` manda el mismo contenido (el visor lo necesita).
	if (archivo.soloLectura && req.query.modo === "descargar") {
		responder(res, 403, null, "Este documento es solo de consulta: se puede ver en el sitio, pero no descargar.")
		return
	}
	let ruta: string
	let bytes: number
	try {
		ruta = resolverDentroDeRaiz(rutaRelativa)
		bytes = (await stat(ruta)).size
	} catch {
		console.error(`[sitio] falta en la biblioteca el archivo ${archivo.sha256}.${archivo.extension}`)
		responder(res, 404, null, "El archivo no está disponible por ahora.")
		return
	}
	const etag = `"${archivo.sha256}"`
	// El contenido de una URL con sha256 no cambia nunca: caché larga e inmutable.
	res.setHeader("Cache-Control", "public, max-age=31536000, immutable")
	res.setHeader("ETag", etag)
	if (req.headers["if-none-match"] === etag) {
		res.status(304).end()
		return
	}
	res.setHeader("Content-Type", archivo.mime)
	res.setHeader("Content-Length", String(bytes))
	res.setHeader("X-Content-Type-Options", "nosniff")
	res.setHeader(
		"Content-Disposition",
		disposicion(req.query.modo === "descargar" ? "attachment" : "inline", archivo.nombreDescarga),
	)
	if (req.method === "HEAD") {
		res.end()
		return
	}
	const stream = createReadStream(ruta)
	stream.on("error", (error) => {
		console.error("[sitio] error leyendo archivo público", error)
		if (!res.headersSent) res.status(500).end()
		else res.destroy(error)
	})
	stream.pipe(res)
}

publicoRouter.get(
	"/archivos/:sha/:nombre",
	asincrono(async (req, res) => {
		const sha = String(req.params.sha ?? "").toLowerCase()
		const foto = await obtenerFoto()
		const archivo = /^[0-9a-f]{64}$/.test(sha) ? foto.archivosPorSha.get(sha) : undefined
		const ruta = archivo ? foto.rutaPorSha.get(sha) : undefined
		if (!archivo || !ruta) {
			responder(res, 404, null, "El archivo no existe.")
			return
		}
		await enviarArchivo(req, res, archivo, ruta)
	}),
)

/* ── Compartir en redes ─────────────────────────────────────────────────────────────────────── */

const escaparHtml = (t: string) =>
	t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;")

/**
 * Enlace para redes sociales: `/v1/sitio/publico/compartir/noticias/jornada-de-registro`.
 *
 * Facebook, WhatsApp, X o LinkedIn no ejecutan JavaScript: leen las etiquetas Open Graph del HTML
 * que reciben. El sitio es una SPA, así que esas etiquetas no existen en su `index.html`. Esta
 * ruta las entrega (título, descripción breve, portada) y, a una persona, la manda de inmediato
 * a la página real. Solo funciona con páginas publicadas: sale de la misma foto que el resto.
 */
publicoRouter.get(
	/^\/compartir(?:\/(.*))?$/,
	asincrono(async (req, res) => {
		const foto = await obtenerFoto()
		const pedida = String((req.params as Record<string, string | undefined>)[0] ?? "").slice(0, 500)
		let r = resolverRuta(foto, pedida)
		if (r.tipo === "redireccion") r = resolverRuta(foto, r.destino)
		if (r.tipo !== "pagina") {
			responder(res, 404, null, "La página no existe.")
			return
		}
		const pagina = r.pagina
		const base =
			environment.sitio.urlPublica ||
			(foto.sitio.dominio ? `https://${foto.sitio.dominio}` : environment.production ? "" : "http://localhost:5183")
		const destino = `${base}/${pagina.ruta.split("/").filter(Boolean).map(encodeURIComponent).join("/")}`
		const imagen = pagina.imagenId ? pagina.archivos[pagina.imagenId] : (foto.sitio.logo ?? undefined)
		const urlImagen = imagen
			? `${req.protocol}://${req.get("host")}/v1/sitio/publico/archivos/${imagen.sha256}/${encodeURIComponent(imagen.nombreDescarga)}`
			: null
		const titulo = pagina.ruta === "" ? pagina.titulo : `${pagina.titulo} · ${foto.sitio.nombre}`
		const descripcion = pagina.descripcion ?? foto.sitio.descripcion ?? foto.sitio.nombre
		const meta = [
			["og:type", pagina.plantilla === "noticia" ? "article" : "website"],
			["og:site_name", foto.sitio.nombre],
			["og:title", pagina.titulo],
			["og:description", descripcion],
			["og:url", destino],
			["og:locale", "es_MX"],
			...(urlImagen ? [["og:image", urlImagen]] : []),
			...(imagen?.ancho ? [["og:image:width", String(imagen.ancho)]] : []),
			...(imagen?.alto ? [["og:image:height", String(imagen.alto)]] : []),
			...(pagina.fechaNota ? [["article:published_time", pagina.fechaNota]] : []),
		]
			.map(([k, v]) => `<meta property="${k}" content="${escaparHtml(String(v))}">`)
			.join("\n    ")
		const html = `<!doctype html>
<html lang="es">
  <head>
    <meta charset="utf-8">
    <title>${escaparHtml(titulo)}</title>
    <meta name="description" content="${escaparHtml(descripcion)}">
    ${meta}
    <meta name="twitter:card" content="${urlImagen ? "summary_large_image" : "summary"}">
    <link rel="canonical" href="${escaparHtml(destino)}">
    <meta http-equiv="refresh" content="0; url=${escaparHtml(destino)}">
  </head>
  <body>
    <p><a href="${escaparHtml(destino)}">${escaparHtml(pagina.titulo)}</a></p>
  </body>
</html>`
		res.setHeader("Content-Type", "text/html; charset=utf-8")
		res.setHeader("Cache-Control", "public, max-age=300")
		// La CSP de la API no deja nada: aquí solo hace falta el meta refresh y el enlace.
		res.setHeader("Content-Security-Policy", "default-src 'none'; img-src *; style-src 'unsafe-inline'")
		res.send(html)
	}),
)
