import { environment } from "@/config/environment"
import { consultar } from "../sitio.db"
import { CLAVE_SITIO } from "../sitios/sitio.clave"
import {
	conPublicaciones,
	construirFoto,
	type FilaArchivo,
	type FilaArticulo,
	type FilaArticuloAutor,
	type FilaPagina,
	type FilaRedireccion,
	type FilaSitio,
	type Foto,
} from "./construir"

/**
 * Carga la foto del sitio publicado desde las vistas rv_sitio_v_* (lo ÚNICO que leen las rutas
 * públicas) y la reutiliza SITIO_CACHE_SEGUNDOS. Portado de `sia/api-sia/src/servicio.ts`.
 *
 * - Una sola carga en vuelo a la vez: si llegan 200 peticiones juntas al caducar, se hace UNA
 *   consulta, no 200.
 * - Si la BD falla y ya había una foto, se sigue sirviendo la anterior (mejor contenido de hace
 *   un minuto que un sitio caído) y se reintenta en la siguiente petición.
 * - A diferencia de api-sia, aquí el panel vive en el mismo proceso: publicar, despublicar o
 *   mover una página llama a `invalidarFoto()` y el cambio se ve en la siguiente petición.
 */
export class SitioNoDisponible extends Error {}

let foto: Foto | null = null
let enVuelo: Promise<Foto> | null = null
/** Sube con cada invalidación: una carga que empezó antes no puede pisar a una posterior. */
let generacion = 0

const COLUMNAS_PAGINA =
	"pagina_id, padre_id, slug, ruta, titulo_menu, orden, en_menu, es_inicio, version_id, titulo, descripcion, bloques, publicada_en"

/** Páginas publicadas (ver la tolerancia a migraciones pendientes abajo). */
/**
 * ¿El error es «Invalid column name»? Con varias columnas faltantes, tedious entrega un
 * AggregateError (sin mensaje propio) con un error por columna: hay que revisar todos.
 */
export function faltaColumna(error: unknown): boolean {
	const e = error as { message?: string; original?: { message?: string; errors?: { message?: string }[] }; parent?: { errors?: { message?: string }[] } }
	const mensajes = [e?.message, e?.original?.message, ...(e?.original?.errors ?? []).map((x) => x?.message), ...(e?.parent?.errors ?? []).map((x) => x?.message)]
	return mensajes.some((m) => typeof m === "string" && /Invalid column name/i.test(m))
}

async function paginasPublicadas(sitioId: number): Promise<FilaPagina[]> {
	// De la más completa a la más básica: 026 (noticias) → 025 (plantilla) → 024. Si una
	// migración todavía no corre, se consulta sin sus columnas en lugar de tumbar el sitio.
	const variantes = [`, plantilla, firma, fecha_nota, imagen_archivo_id`, `, plantilla`, ``]
	for (const [i, extra] of variantes.entries()) {
		try {
			return await consultar<FilaPagina>(
				`SELECT ${COLUMNAS_PAGINA}${extra} FROM dbo.rv_sitio_v_pagina_publicada WHERE sitio_id = :sitioId`,
				{ sitioId },
			)
		} catch (error) {
			if (i === variantes.length - 1 || !faltaColumna(error)) throw error
			console.warn(`[sitio] la vista pública no tiene ${extra.replace(/^, /, "")}: falta una migración (025/026); se sirve sin esos datos.`)
		}
	}
	return []
}

/** Publicaciones visibles y sus autores (028). Sin la migración, simplemente no hay. */
async function publicacionesPublicas(sitioId: number): Promise<[FilaArticulo[], FilaArticuloAutor[]]> {
	try {
		return await Promise.all([
			consultar<FilaArticulo>(
				`SELECT articulo_id, titulo, autores, medio, anio, tipo, url, doi, resumen FROM dbo.rv_sitio_v_articulo WHERE sitio_id = :sitioId`,
				{ sitioId },
			),
			consultar<FilaArticuloAutor>(`SELECT articulo_id, pagina_id, orden FROM dbo.rv_sitio_v_articulo_autor`),
		])
	} catch (error) {
		const e = error as { original?: { message?: string; errors?: { message?: string }[] } }
		const mensajes = [e?.original?.message, ...(e?.original?.errors ?? []).map((x) => x?.message)].join(" ")
		if (!/Invalid object name/i.test(mensajes)) throw error
		return [[], []]
	}
}

async function cargar(): Promise<Foto> {
	const sitios = await consultar<FilaSitio>(`SELECT * FROM dbo.rv_sitio_v_publico WHERE clave = :clave`, { clave: CLAVE_SITIO })
	const sitio = sitios[0]
	if (!sitio) throw new SitioNoDisponible(`El sitio "${CLAVE_SITIO}" no existe o no está activo.`)
	const [paginas, archivos, redirecciones] = await Promise.all([
		paginasPublicadas(sitio.sitio_id),
		consultar<FilaArchivo>(
			`SELECT archivo_id, sha256, ruta_relativa, extension, mime, bytes, nombre_descarga, titulo, descripcion, anio, alt_texto, ancho, alto, solo_lectura
         FROM dbo.rv_sitio_v_archivo_publico WHERE sitio_id = :sitioId`,
			{ sitioId: sitio.sitio_id },
		),
		consultar<FilaRedireccion>(`SELECT ruta_origen, ruta_destino FROM dbo.rv_sitio_v_redireccion WHERE sitio_id = :sitioId`, {
			sitioId: sitio.sitio_id,
		}),
	])
	const nueva = conPublicaciones(construirFoto(sitio, paginas, archivos, redirecciones), ...(await publicacionesPublicas(sitio.sitio_id)))
	for (const p of nueva.paginasPorId.values()) {
		if (p.descartados > 0) console.warn(`[sitio] /${p.ruta}: ${p.descartados} bloque(s) no validaron y no se sirven.`)
	}
	return nueva
}

export async function obtenerFoto(): Promise<Foto> {
	const ttl = environment.sitio.cacheSegundos * 1000
	if (foto && Date.now() - foto.cargadaEn < ttl) return foto
	if (!enVuelo) {
		const mia = generacion
		const carga: Promise<Foto> = cargar()
			.then((f) => {
				if (mia === generacion) foto = f
				return f
			})
			.finally(() => {
				if (enVuelo === carga) enVuelo = null
			})
		enVuelo = carga
	}
	try {
		return await enVuelo
	} catch (error) {
		// Un sitio desactivado se retira YA, aunque haya foto vieja.
		if (error instanceof SitioNoDisponible) {
			foto = null
			throw error
		}
		if (foto) {
			console.error("[sitio] no se pudo recargar la foto pública; se sirve la anterior", error)
			return foto
		}
		throw error
	}
}

/** Lo llama el panel tras publicar, despublicar, mover o configurar: la próxima petición recarga. */
export function invalidarFoto(): void {
	generacion++
	foto = null
	enVuelo = null
}
