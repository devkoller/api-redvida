import { createHash } from "crypto"
import { Op } from "sequelize"
import fs from "fs"
import path from "path"

import db, { sequelize } from "@/config/db/redvida"
import { sanitizarDocumento } from "@/modules/cms/services/sanitizar"
import { obtenerResponsable } from "./config-cumplimiento.service"

/**
 * Sustituye los marcadores del aviso con los datos del responsable vigente.
 *
 * El texto conserva `[POR DEFINIR]` mientras la configuración no tenga valor,
 * para que la omisión sea visible en la página en vez de quedar como un hueco
 * silencioso. Es lo que convierte el bloqueante B-1 en un cambio de datos.
 */
async function sustituirMarcadores(contenido: string): Promise<string> {
	const responsable = await obtenerResponsable()

	const sustituciones: Record<string, string> = {
		"[RAZÓN SOCIAL / INSTITUCIÓN]": responsable.nombre,
		"[DOMICILIO FISCAL]": responsable.domicilio,
		"[CORREO ELECTRÓNICO]": responsable.email,
		"[TELÉFONO]": responsable.telefono,
	}

	let salida = contenido
	for (const [marcador, valor] of Object.entries(sustituciones)) {
		// Un valor vacío o que sigue siendo el propio marcador no se sustituye.
		if (!valor || valor.startsWith("[POR DEFINIR")) continue
		salida = salida.split(marcador).join(valor)
	}
	return salida
}

/**
 * Aviso de privacidad versionado.
 *
 * El texto vive en `documentos/` y su versión vigente se sincroniza a
 * `rv_aviso_privacidad` al arrancar. Que esté en la base y no solo en disco es
 * lo que permite a `rv_donador.aviso_privacidad_id` apuntar a la versión exacta
 * que estaba vigente cuando cada persona entregó sus datos.
 *
 * Un índice único parcial más el trigger `tg_rv_aviso_vigencia` garantizan que
 * solo exista un aviso vigente a la vez: publicar uno nuevo cierra el anterior.
 */

const DIRECTORIO = path.resolve(__dirname, "../documentos")
export const VERSION_VIGENTE = "v1"

const rutaDe = (version: string) => path.join(DIRECTORIO, `aviso-privacidad-${version}.md`)

export function leerDocumento(version: string = VERSION_VIGENTE) {
	if (!/^v\d+$/.test(version)) throw new Error("Privacy notice version not found")

	const archivo = rutaDe(version)
	if (!fs.existsSync(archivo)) throw new Error("Privacy notice version not found")

	const contenido = fs.readFileSync(archivo, "utf8")
	return {
		version,
		contenido,
		hash: createHash("sha256").update(contenido, "utf8").digest("hex"),
	}
}

/**
 * Publica en base de datos la versión vigente si aún no está.
 *
 * Se llama al arrancar el servidor. Es idempotente: si el hash coincide con lo
 * ya publicado, no hace nada. Si el archivo cambió sin subir de versión, avisa
 * fuerte y **no** sobrescribe: alterar el texto de una versión ya aceptada
 * invalidaría los consentimientos firmados contra ella.
 */
export async function sincronizarVigente(): Promise<void> {
	try {
		const documento = leerDocumento(VERSION_VIGENTE)

		const existente = await db.RV_AVISO_PRIVACIDAD.findOne({
			where: { version: documento.version },
		})

		if (!existente) {
			await db.RV_AVISO_PRIVACIDAD.create({
				version: documento.version,
				contenido: documento.contenido,
				hash_contenido: documento.hash,
				vigente_desde: new Date(),
			})
			console.log("[aviso] publicada la versión", documento.version)
			return
		}

		if (existente.hash_contenido !== documento.hash) {
			console.error(
				`[aviso.error] el archivo de ${documento.version} cambió pero ya hay una versión publicada con otro hash. ` +
					"NO se sobrescribió: alterar un aviso ya aceptado invalida la trazabilidad. " +
					"Cree una versión nueva (v2) en vez de editar la existente.",
			)
		}
	} catch (error) {
		console.error("[aviso.error] no fue posible sincronizar el aviso de privacidad", {
			message: error instanceof Error ? error.message : error,
		})
	}
}

/** El texto de una versión puede ser Markdown (las anteriores) o HTML (las que se editan desde el panel). */
const MAX_CARACTERES = 300_000

class AvisoPrivacidadService {
	constructor() {
		this.obtenerVigente = this.obtenerVigente.bind(this)
		this.listarVersiones = this.listarVersiones.bind(this)
		this.obtenerVersion = this.obtenerVersion.bind(this)
		this.publicarVersion = this.publicarVersion.bind(this)
	}

	/** Historial completo, de la más reciente a la más antigua. No incluye el texto. */
	async listarVersiones() {
		const filas = await db.RV_AVISO_PRIVACIDAD.findAll({
			where: { activo: true },
			attributes: ["id", "version", "hash_contenido", "vigente_desde", "vigente_hasta"],
			order: [["vigente_desde", "DESC"], ["id", "DESC"]],
			raw: true,
		})
		return filas.map((f) => ({ ...f, vigente: f.vigente_hasta == null }))
	}

	/** Texto de una versión **tal como se guardó** (plantilla, con sus marcadores sin sustituir). */
	async obtenerVersion(version: string) {
		const fila = await db.RV_AVISO_PRIVACIDAD.findOne({
			where: { version, activo: true },
			attributes: ["id", "version", "contenido", "hash_contenido", "vigente_desde", "vigente_hasta"],
			raw: true,
		})
		if (!fila) throw new Error("Privacy notice version not found")
		return { ...fila, vigente: fila.vigente_hasta == null }
	}

	/**
	 * Publica una versión **nueva** del aviso.
	 *
	 * Nunca modifica una versión existente: cada consentimiento firmado apunta a
	 * la versión (y al hash) que la persona vio. Editar el aviso es, por diseño,
	 * crear `vN+1`; el trigger `tg_rv_aviso_vigencia` cierra la vigencia de la
	 * anterior. Las personas ya registradas conservan su versión.
	 *
	 * El HTML se sanitiza al guardar, como todo el contenido del CMS.
	 */
	async publicarVersion(contenidoCrudo: unknown) {
		const contenido = sanitizarDocumento(contenidoCrudo)
		if (contenido.replace(/<[^>]*>/g, "").trim().length < 50) throw new Error("Privacy notice too short")
		if (contenido.length > MAX_CARACTERES) throw new Error("Privacy notice too long")

		const hash = createHash("sha256").update(contenido, "utf8").digest("hex")

		return sequelize.transaction(async (transaction) => {
			const vigente = await db.RV_AVISO_PRIVACIDAD.findOne({
				where: { vigente_hasta: null, activo: true },
				attributes: ["hash_contenido"],
				transaction,
				raw: true,
			})
			if (vigente?.hash_contenido === hash) throw new Error("Privacy notice unchanged")

			const versiones = await db.RV_AVISO_PRIVACIDAD.findAll({
				attributes: ["version"],
				paranoid: false,
				transaction,
				raw: true,
			})
			const siguiente =
				Math.max(0, ...versiones.map((v) => Number(/^v(\d+)$/.exec(v.version)?.[1] ?? 0))) + 1

			const creada = await db.RV_AVISO_PRIVACIDAD.create(
				{
					version: `v${siguiente}`,
					contenido,
					hash_contenido: hash,
					vigente_desde: new Date(),
				},
				{ transaction },
			)
			// El trigger `tg_rv_aviso_vigencia` ya cierra la anterior; se repite aquí
			// para no depender de él: dos versiones abiertas a la vez es justo lo que
			// haría que el sitio muestre una vieja.
			await db.RV_AVISO_PRIVACIDAD.update(
				{ vigente_hasta: creada.vigente_desde },
				{ where: { vigente_hasta: null, activo: true, id: { [Op.ne]: creada.id } }, transaction },
			)
			return { id: creada.id, version: creada.version, hash_contenido: hash }
		})
	}

	/** Aviso vigente, leído de la base para reflejar lo realmente publicado. */
	async obtenerVigente() {
		// Si por cualquier razón hubiera más de una abierta (el trigger no corrió,
		// un alta manual), vale la más reciente: sin `order`, la base devolvía
		// una cualquiera y la página pública podía mostrar una versión vieja.
		const fila = await db.RV_AVISO_PRIVACIDAD.findOne({
			where: { vigente_hasta: null, activo: true },
			attributes: ["id", "version", "contenido", "hash_contenido", "vigente_desde"],
			order: [["vigente_desde", "DESC"], ["id", "DESC"]],
			raw: true,
		})

		// Sin nada publicado —base recién creada— se sirve el archivo para que
		// la página pública no quede vacía.
		if (!fila) {
			const documento = leerDocumento(VERSION_VIGENTE)
			return {
				id: null,
				version: documento.version,
				contenido: await sustituirMarcadores(documento.contenido),
				hash: documento.hash,
				vigente_desde: null,
			}
		}

		return {
			id: fila.id,
			version: fila.version,
			// Se sustituye al servir, no al publicar: el hash guardado
			// corresponde a la PLANTILLA, así que actualizar los datos del
			// responsable no invalida los consentimientos ya firmados.
			contenido: await sustituirMarcadores(fila.contenido),
			hash: fila.hash_contenido,
			vigente_desde: fila.vigente_desde,
		}
	}
}

export default new AvisoPrivacidadService()
