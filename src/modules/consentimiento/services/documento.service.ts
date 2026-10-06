import { createHash } from "crypto"
import { Op } from "sequelize"
import fs from "fs"
import path from "path"

import db, { sequelize } from "@/config/db/redvida"
import { sanitizarDocumento } from "@/modules/cms/services/sanitizar"

/**
 * Documentos de consentimiento versionados.
 *
 * El texto vive en `rv_consentimiento_documento` y **cada versión es
 * inmutable**: cambiarlo exige publicar `vN+1`, nunca editar la anterior. El
 * hash de una versión es la evidencia de qué aceptó exactamente cada persona;
 * si el texto cambiara, todos los consentimientos firmados contra él dejarían
 * de ser verificables.
 *
 * `documentos/v1.md` es la **semilla**: se publica en la base al arrancar el
 * servidor si aún no está, y sigue sirviendo de respaldo si la tabla no la
 * tiene. Las versiones siguientes se crean desde el panel de contenido.
 */

const DIRECTORIO = path.resolve(__dirname, "../documentos")

/** Versión de la semilla en disco. La vigente real es la que marca la base. */
export const VERSION_VIGENTE = "v1"

export interface DocumentoConsentimiento {
	version: string
	/** Markdown (semilla) o HTML sanitizado (versiones editadas en el panel). */
	contenido: string
	/** SHA-256 del contenido exacto, en hexadecimal */
	hash: string
}

const RE_VERSION = /^v\d+$/
const MAX_CARACTERES = 300_000

export function calcularHash(contenido: string): string {
	return createHash("sha256").update(contenido, "utf8").digest("hex")
}

function leerArchivo(version: string): DocumentoConsentimiento | null {
	// La versión llega del cliente en `POST /aceptar`: sin esta validación, un
	// valor como `../../../etc/passwd` saldría del directorio.
	if (!RE_VERSION.test(version)) return null
	const archivo = path.join(DIRECTORIO, `${version}.md`)
	if (!fs.existsSync(archivo)) return null
	const contenido = fs.readFileSync(archivo, "utf8")
	return { version, contenido, hash: calcularHash(contenido) }
}

/**
 * Carga una versión del documento; sin argumento, la **vigente**. Lanza
 * `"Consent version not found"` si no existe.
 */
export async function obtenerDocumento(version?: string): Promise<DocumentoConsentimiento> {
	if (version !== undefined && !RE_VERSION.test(version)) throw new Error("Consent version not found")

	const fila = await db.RV_CONSENTIMIENTO_DOCUMENTO.findOne({
		where: version ? { version, activo: true } : { vigente_hasta: null, activo: true },
		attributes: ["version", "contenido", "hash_contenido"],
		// Si hubiera más de una abierta, vale la más reciente.
		order: [["vigente_desde", "DESC"], ["id", "DESC"]],
		raw: true,
	})
	if (fila) return { version: fila.version, contenido: fila.contenido, hash: fila.hash_contenido }

	// Sin fila (base recién creada, o versión que solo existe en disco).
	const respaldo = leerArchivo(version ?? VERSION_VIGENTE)
	if (!respaldo) throw new Error("Consent version not found")
	return respaldo
}

/**
 * Publica en la base la semilla `v1` si aún no está. Se llama al arrancar.
 * Idempotente. Si el archivo cambió sin subir de versión, avisa y **no**
 * sobrescribe: alterar un texto ya aceptado invalida los consentimientos.
 */
export async function sincronizarDocumentoVigente(): Promise<void> {
	try {
		const semilla = leerArchivo(VERSION_VIGENTE)
		if (!semilla) return
		const existente = await db.RV_CONSENTIMIENTO_DOCUMENTO.findOne({ where: { version: semilla.version } })
		if (!existente) {
			// Si ya hay una versión vigente más nueva, la semilla entra como histórica.
			const hayVigente = await db.RV_CONSENTIMIENTO_DOCUMENTO.count({ where: { vigente_hasta: null, activo: true } })
			await db.RV_CONSENTIMIENTO_DOCUMENTO.create({
				version: semilla.version,
				contenido: semilla.contenido,
				hash_contenido: semilla.hash,
				vigente_desde: new Date(),
				...(hayVigente ? { vigente_hasta: new Date() } : {}),
			})
			console.log("[consentimiento] publicada la versión", semilla.version)
			return
		}
		if (existente.hash_contenido !== semilla.hash) {
			console.error(
				`[consentimiento.error] ${semilla.version}.md cambió pero ya hay una versión publicada con otro hash. ` +
					"NO se sobrescribió. Publique una versión nueva desde el panel de contenido.",
			)
		}
	} catch (error) {
		console.error("[consentimiento.error] no fue posible sincronizar el documento", {
			message: error instanceof Error ? error.message : error,
		})
	}
}

/** Historial, de la más reciente a la más antigua. No incluye el texto. */
export async function listarVersiones() {
	const filas = await db.RV_CONSENTIMIENTO_DOCUMENTO.findAll({
		where: { activo: true },
		attributes: ["id", "version", "hash_contenido", "vigente_desde", "vigente_hasta"],
		order: [["vigente_desde", "DESC"], ["id", "DESC"]],
		raw: true,
	})
	return filas.map((f) => ({ ...f, vigente: f.vigente_hasta == null }))
}

/** Texto de una versión tal como se guardó. */
export async function obtenerVersion(version: string) {
	if (!RE_VERSION.test(version)) throw new Error("Consent version not found")
	const fila = await db.RV_CONSENTIMIENTO_DOCUMENTO.findOne({
		where: { version, activo: true },
		attributes: ["id", "version", "contenido", "hash_contenido", "vigente_desde", "vigente_hasta"],
		raw: true,
	})
	if (!fila) throw new Error("Consent version not found")
	return { ...fila, vigente: fila.vigente_hasta == null }
}

/**
 * Publica una versión **nueva**. Nunca modifica una existente. El HTML se
 * sanitiza al guardar. Las personas que ya firmaron conservan la versión (y el
 * hash) que firmaron; quien esté firmando en este momento verá un 409 y
 * recargará el texto nuevo.
 */
export async function publicarVersion(contenidoCrudo: unknown) {
	const contenido = sanitizarDocumento(contenidoCrudo)
	if (contenido.replace(/<[^>]*>/g, "").trim().length < 50) throw new Error("Consent too short")
	if (contenido.length > MAX_CARACTERES) throw new Error("Consent too long")
	const hash = calcularHash(contenido)

	return sequelize.transaction(async (transaction) => {
		const vigente = await db.RV_CONSENTIMIENTO_DOCUMENTO.findOne({
			where: { vigente_hasta: null, activo: true },
			attributes: ["hash_contenido"],
			transaction,
			raw: true,
		})
		if (vigente?.hash_contenido === hash) throw new Error("Consent unchanged")

		const versiones = await db.RV_CONSENTIMIENTO_DOCUMENTO.findAll({
			attributes: ["version"],
			paranoid: false,
			transaction,
			raw: true,
		})
		const siguiente =
			Math.max(1, ...versiones.map((v) => Number(/^v(\d+)$/.exec(v.version)?.[1] ?? 0))) + 1

		const creada = await db.RV_CONSENTIMIENTO_DOCUMENTO.create(
			{ version: `v${siguiente}`, contenido, hash_contenido: hash, vigente_desde: new Date() },
			{ transaction },
		)
		// No depender solo del trigger: una sola versión abierta a la vez.
		await db.RV_CONSENTIMIENTO_DOCUMENTO.update(
			{ vigente_hasta: creada.vigente_desde },
			{ where: { vigente_hasta: null, activo: true, id: { [Op.ne]: creada.id } }, transaction },
		)
		return { id: creada.id, version: creada.version, hash_contenido: hash }
	})
}
