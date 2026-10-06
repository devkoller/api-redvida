import { createHash, randomBytes } from "crypto"
import fs from "fs/promises"
import path from "path"
import sharp from "sharp"

import db from "@/config/db/redvida"
import { environment } from "@/config/environment"
import { registrarAuditoria } from "@/core"
import { sanitizarTexto } from "./sanitizar"

/**
 * Biblioteca de medios del CMS.
 *
 * Subir archivos es la parte más peligrosa de un CMS. Tres defensas, en este
 * orden:
 *
 * 1. **El tipo se determina por los magic bytes del contenido**, nunca por la
 *    extensión ni por el `Content-Type` que manda el cliente. Ambos los
 *    controla quien sube y son triviales de falsificar.
 * 2. **El nombre se descarta y se genera uno aleatorio.** Elimina de un golpe
 *    el path traversal, la sobrescritura de archivos ajenos y los nombres con
 *    doble extensión.
 * 3. **Se sirve desde una ruta que no ejecuta código** (`/public`, estático).
 */

const TAMANO_MAXIMO = 8 * 1024 * 1024

/**
 * Firmas de archivo admitidas.
 *
 * WebP y SVG necesitan comprobación adicional porque su firma inicial no es
 * suficiente: `RIFF` también lo usan otros formatos, y un SVG es texto.
 */
const FIRMAS: { mime: string; extension: string; comprobar: (buffer: Buffer) => boolean }[] = [
	{
		mime: "image/jpeg",
		extension: "jpg",
		comprobar: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
	},
	{
		mime: "image/png",
		extension: "png",
		comprobar: (b) =>
			b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 && b[4] === 0x0d,
	},
	{
		mime: "image/webp",
		extension: "webp",
		comprobar: (b) => b.subarray(0, 4).toString() === "RIFF" && b.subarray(8, 12).toString() === "WEBP",
	},
	{
		mime: "image/avif",
		extension: "avif",
		comprobar: (b) => b.subarray(4, 8).toString() === "ftyp" && b.subarray(8, 12).toString().startsWith("avif"),
	},
	{
		mime: "image/svg+xml",
		extension: "svg",
		comprobar: (b) => {
			const inicio = b.subarray(0, 1024).toString("utf8").trimStart().toLowerCase()
			return inicio.startsWith("<?xml") || inicio.startsWith("<svg")
		},
	},
]

/** Ancho de cada derivado responsive. */
const DERIVADOS = [
	{ nombre: "thumb", ancho: 320 },
	{ nombre: "medium", ancho: 800 },
	{ nombre: "large", ancho: 1600 },
] as const

export interface ArchivoSubido {
	data: Buffer
	name: string
	mimetype?: string
}

class MediaService {
	constructor() {
		this.subir = this.subir.bind(this)
		this.listar = this.listar.bind(this)
		this.eliminar = this.eliminar.bind(this)
	}

	/** Determina el tipo real leyendo el contenido. `null` si no es admitido. */
	private detectarTipo(buffer: Buffer): { mime: string; extension: string } | null {
		if (buffer.length < 16) return null
		const firma = FIRMAS.find((candidata) => candidata.comprobar(buffer))
		return firma ? { mime: firma.mime, extension: firma.extension } : null
	}

	async subir(entrada: {
		archivo: ArchivoSubido
		textoAlt: string
		usuarioId?: number | null
		permisos?: string[]
	}) {
		const { archivo } = entrada

		// `texto_alt` obligatorio: `ck_rv_media_alt` lo exige en la base, pero
		// fallar aquí da un mensaje que explica por qué.
		const textoAlt = sanitizarTexto(entrada.textoAlt)
		if (textoAlt.length < 3) throw new Error("Alt text required")

		if (archivo.data.length > TAMANO_MAXIMO) throw new Error("File too large")
		if (archivo.data.length === 0) throw new Error("File empty")

		const tipo = this.detectarTipo(archivo.data)
		if (!tipo) throw new Error("File type not allowed")

		// Un SVG es un documento XML: puede contener `<script>` y manejadores de
		// evento, así que es ejecutable en el navegador. Se restringe al rol que
		// también puede insertar HTML libre.
		if (tipo.mime === "image/svg+xml" && !(entrada.permisos ?? []).includes("cms:html")) {
			throw new Error("SVG restricted")
		}

		const hash = createHash("sha256").update(archivo.data).digest("hex")

		// Deduplicación: subir dos veces la misma imagen devuelve la existente.
		const existente = await db.RV_CMS_MEDIA.findOne({ where: { hash_archivo: hash }, raw: true })
		if (existente) return { ...existente, duplicado: true }

		// El nombre original se descarta por completo.
		const nombreArchivo = `${Date.now()}-${randomBytes(8).toString("hex")}.${tipo.extension}`
		const directorio = environment.storage.media
		await fs.mkdir(directorio, { recursive: true })
		await fs.writeFile(path.join(directorio, nombreArchivo), archivo.data)

		let ancho: number | null = null
		let alto: number | null = null
		const derivados: Record<string, string> = {}

		// Los derivados no aplican a SVG —es vectorial— y un fallo al generarlos
		// no debe impedir guardar el original.
		if (tipo.mime !== "image/svg+xml") {
			try {
				const imagen = sharp(archivo.data)
				const metadatos = await imagen.metadata()
				ancho = metadatos.width ?? null
				alto = metadatos.height ?? null

				for (const derivado of DERIVADOS) {
					if (ancho && ancho <= derivado.ancho) continue

					const nombreDerivado = nombreArchivo.replace(
						/\.[^.]+$/,
						`-${derivado.nombre}.webp`,
					)
					await sharp(archivo.data)
						.resize({ width: derivado.ancho, withoutEnlargement: true })
						.webp({ quality: 82 })
						.toFile(path.join(directorio, nombreDerivado))

					derivados[derivado.nombre] = `/public/uploads/${nombreDerivado}`
				}
			} catch (error) {
				console.warn("[media] no fue posible generar derivados", {
					nombreArchivo,
					error: error instanceof Error ? error.message : error,
				})
			}
		}

		const media = await db.RV_CMS_MEDIA.create({
			nombre_archivo: nombreArchivo,
			nombre_original: sanitizarTexto(archivo.name).slice(0, 255) || null,
			ruta: `/public/uploads/${nombreArchivo}`,
			mime_type: tipo.mime,
			tamano_bytes: String(archivo.data.length),
			ancho,
			alto,
			hash_archivo: hash,
			texto_alt: textoAlt,
			derivados,
			subido_por: entrada.usuarioId ?? null,
		})

		await registrarAuditoria({
			usuarioId: entrada.usuarioId ?? null,
			accion: "subir_medio",
			entidad: "rv_cms_media",
			entidadId: media.id,
			datosDespues: {
				nombre_archivo: nombreArchivo,
				mime_type: tipo.mime,
				tamano_bytes: archivo.data.length,
			},
		})

		return { ...media.get({ plain: true }), duplicado: false }
	}

	async listar(opciones: { page: number; limit: number }) {
		const { rows, count } = await db.RV_CMS_MEDIA.findAndCountAll({
			attributes: [
				"id",
				"nombre_archivo",
				"nombre_original",
				"ruta",
				"mime_type",
				"tamano_bytes",
				"ancho",
				"alto",
				"texto_alt",
				"derivados",
				"createdAt",
			],
			order: [["createdAt", "DESC"]],
			limit: opciones.limit,
			offset: (opciones.page - 1) * opciones.limit,
			raw: true,
		})

		return { medios: rows, total: count }
	}

	/**
	 * Baja lógica del medio.
	 *
	 * El archivo en disco **no se borra**: puede seguir referenciado desde un
	 * snapshot publicado, y romper una versión histórica del sitio para liberar
	 * unos kilobytes es un mal negocio. La limpieza de archivos huérfanos es
	 * tarea de una rutina de mantenimiento con su propia política.
	 */
	async eliminar(id: number, usuarioId?: number | null) {
		const media = await db.RV_CMS_MEDIA.findByPk(id)
		if (!media) throw new Error("Media not found")

		await db.RV_CMS_MEDIA.destroy({ where: { id } })

		await registrarAuditoria({
			usuarioId: usuarioId ?? null,
			accion: "eliminar_medio",
			entidad: "rv_cms_media",
			entidadId: id,
			datosAntes: { nombre_archivo: media.nombre_archivo, ruta: media.ruta },
		})

		return { id, nombre_archivo: media.nombre_archivo }
	}
}

export default new MediaService()
