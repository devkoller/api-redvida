import {
	createCipheriv,
	createDecipheriv,
	createHmac,
	randomBytes,
	timingSafeEqual,
} from "node:crypto"

import { environment } from "@/config/environment"

/**
 * Cifrado de datos sensibles en reposo (RV-8.4).
 *
 * AES-256-GCM para los valores y HMAC-SHA256 para los índices. Son dos
 * operaciones con propósitos opuestos y por eso usan **llaves distintas**:
 *
 * - El **cifrado** debe ser no determinista: dos donadores con el mismo teléfono
 *   producen textos cifrados diferentes, así que nadie puede deducir que
 *   coinciden mirando la base.
 * - El **índice ciego** debe ser determinista, justo para poder buscar. Eso lo
 *   hace vulnerable a un ataque de diccionario —el espacio de CURP es
 *   enumerable— y por eso lleva su propia llave secreta: sin ella, el hash no se
 *   puede recalcular ni siquiera teniendo la lista completa de CURP posibles.
 *
 * Usar la misma llave para ambas cosas anularía esa separación.
 *
 * **Rotación.** Cada valor cifrado lleva delante la versión de llave que lo
 * produjo (`v1:…`). Rotar consiste en añadir la llave nueva como activa dejando
 * la anterior en la lista de descifrado, y volver a cifrar en segundo plano. Sin
 * ese prefijo habría que reescribir toda la tabla en un solo golpe, que es lo
 * que hace que las rotaciones se pospongan para siempre.
 */

const ALGORITMO = "aes-256-gcm"
/** GCM recomienda 96 bits: es el tamaño para el que está diseñado. */
const BYTES_IV = 12
const BYTES_TAG = 16

export class ErrorCifrado extends Error {
	constructor(mensaje: string) {
		super(mensaje)
		this.name = "ErrorCifrado"
	}
}

interface Llave {
	version: string
	material: Buffer
}

/**
 * Llaves disponibles.
 *
 * La primera es la activa —con la que se cifra—; las demás solo sirven para
 * descifrar valores antiguos durante una rotación.
 */
function cargarLlaves(): Llave[] {
	const crudas = environment.cifrado.llaves
	if (!crudas.length) return []

	return crudas.map((entrada, indice) => {
		// Formato `v1:<base64>`; sin versión explícita se asume la posición.
		const separador = entrada.indexOf(":")
		const version = separador > 0 ? entrada.slice(0, separador) : `v${indice + 1}`
		const base64 = separador > 0 ? entrada.slice(separador + 1) : entrada

		const material = Buffer.from(base64, "base64")
		if (material.length !== 32) {
			throw new ErrorCifrado(
				`La llave ${version} debe tener 32 bytes (256 bits) en base64; tiene ${material.length}`,
			)
		}
		return { version, material }
	})
}

let llavesCache: Llave[] | null = null

const llaves = (): Llave[] => {
	llavesCache ??= cargarLlaves()
	return llavesCache
}

/** Solo para pruebas: obliga a releer la configuración. */
export const reiniciarLlaves = (): void => {
	llavesCache = null
}

/** TRUE cuando hay llave configurada. Sin ella el sistema guarda en claro. */
export const cifradoDisponible = (): boolean => llaves().length > 0

const llaveActiva = (): Llave => {
	const disponibles = llaves()
	if (!disponibles[0]) {
		throw new ErrorCifrado(
			"No hay llave de cifrado configurada. Defina DATA_ENCRYPTION_KEYS antes de guardar datos sensibles",
		)
	}
	return disponibles[0]
}

/**
 * Cifra un valor. Devuelve `version:iv:tag:datos`, todo en base64.
 *
 * Los cuatro campos van en el propio texto porque el descifrado los necesita y
 * guardarlos en columnas aparte multiplicaría por cuatro el esquema sin ganar
 * nada.
 */
export function cifrar(valor: string | null | undefined): string | null {
	if (valor === null || valor === undefined || valor === "") return null

	const llave = llaveActiva()
	const iv = randomBytes(BYTES_IV)
	const cipher = createCipheriv(ALGORITMO, llave.material, iv)

	const datos = Buffer.concat([cipher.update(valor, "utf8"), cipher.final()])
	const tag = cipher.getAuthTag()

	return [llave.version, iv.toString("base64"), tag.toString("base64"), datos.toString("base64")].join(
		":",
	)
}

/**
 * Descifra un valor producido por `cifrar`.
 *
 * Un valor que no tenga el formato esperado se devuelve tal cual: durante la
 * migración conviven filas cifradas y filas en claro, y fallar ante las
 * segundas dejaría el padrón inaccesible a mitad del proceso.
 */
export function descifrar(valor: string | null | undefined): string | null {
	if (valor === null || valor === undefined || valor === "") return null

	const partes = valor.split(":")
	if (partes.length !== 4) return valor

	const [version, ivB64, tagB64, datosB64] = partes as [string, string, string, string]
	const llave = llaves().find((candidata) => candidata.version === version)

	if (!llave) {
		throw new ErrorCifrado(
			`No hay llave para la versión ${version}. Si rotó las llaves, conserve la anterior en DATA_ENCRYPTION_KEYS hasta terminar el recifrado`,
		)
	}

	try {
		const decipher = createDecipheriv(ALGORITMO, llave.material, Buffer.from(ivB64, "base64"))
		decipher.setAuthTag(Buffer.from(tagB64, "base64"))
		return Buffer.concat([
			decipher.update(Buffer.from(datosB64, "base64")),
			decipher.final(),
		]).toString("utf8")
	} catch {
		// GCM falla al autenticar cuando el texto fue alterado. Es un dato
		// corrupto o manipulado, no un fallo transitorio: hay que enterarse.
		throw new ErrorCifrado(
			"El valor cifrado no superó la verificación de integridad: fue alterado o la llave no corresponde",
		)
	}
}

/** TRUE si el valor tiene la forma de un texto cifrado por este módulo. */
export const estaCifrado = (valor: string | null | undefined): boolean =>
	typeof valor === "string" && /^v\d+:[A-Za-z0-9+/=]+:[A-Za-z0-9+/=]+:[A-Za-z0-9+/=]*$/.test(valor)

/**
 * Índice ciego: HMAC determinista para poder buscar sin descifrar.
 *
 * El valor se normaliza antes —mayúsculas y sin espacios— porque `curp` y
 * ` CURP ` tienen que producir el mismo índice o la búsqueda por CURP fallaría
 * de forma intermitente según cómo se hubiera tecleado el dato.
 */
export function indice(valor: string | null | undefined): string | null {
	if (valor === null || valor === undefined || valor === "") return null

	const secreto = environment.cifrado.llaveIndice
	if (!secreto) {
		throw new ErrorCifrado(
			"No hay llave de índice configurada. Defina DATA_INDEX_KEY para poder buscar por datos cifrados",
		)
	}

	return createHmac("sha256", secreto).update(valor.trim().toUpperCase()).digest("hex")
}

/** Compara dos índices en tiempo constante. */
export function indicesIguales(a: string | null, b: string | null): boolean {
	if (!a || !b || a.length !== b.length) return false
	return timingSafeEqual(Buffer.from(a), Buffer.from(b))
}

/** Genera una llave nueva, lista para pegar en el archivo de entorno. */
export const generarLlave = (): string => randomBytes(32).toString("base64")
