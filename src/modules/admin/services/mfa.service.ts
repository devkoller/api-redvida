import { createHash, randomBytes, timingSafeEqual } from "node:crypto"

import { generateSecret, generateURI, verifySync } from "otplib"
import QRCode from "qrcode"

import db from "@/config/db/redvida"
import { registrarAuditoria } from "@/core"
import { environment } from "@/config/environment"

/**
 * Segundo factor por TOTP (RV-8.3).
 *
 * Compatible con Google Authenticator, Authy, 1Password y cualquier app que
 * implemente RFC 6238.
 *
 * Todas las lecturas usan `scope("conCredenciales")`: el `defaultScope` del
 * modelo excluye `mfa_secret` y `mfa_codigos_respaldo`, y sobre una instancia
 * cargada sin esos atributos las escrituras se pierden en silencio —el `save()`
 * no falla, simplemente no persiste nada—.
 *
 * Se acepta un margen de ±30 s —un periodo—. Sin margen, un reloj de teléfono
 * desviado unos segundos, que es lo normal, haría fallar códigos correctos y la
 * gente acabaría desactivando el MFA. Ampliarlo más sí sería un problema:
 * alarga la vida útil de un código interceptado.
 */
const TOLERANCIA_SEGUNDOS = 30

/**
 * Comprueba un TOTP contra el secreto del usuario.
 *
 * `verifySync` **lanza** cuando el token no tiene seis dígitos, en vez de
 * devolver `valid: false`. Aquí eso no es una excepción sino el caso normal: por
 * esta función pasan también los códigos de respaldo (`P8CTV-3QV64`), que se
 * comprueban después. Sin este `catch`, presentar un código de respaldo hacía
 * caer la petición con un 500.
 */
const totpValido = (token: string, secreto: string): boolean => {
	try {
		return verifySync({ secret: secreto, token, epochTolerance: TOLERANCIA_SEGUNDOS }).valid
	} catch {
		return false
	}
}

/**
 * Roles a los que el segundo factor es obligatorio.
 *
 * Vacío a propósito: el MFA es **opcional** para todos los roles. Cada
 * persona lo activa por su cuenta desde "Mi cuenta" (`iniciarEnrolamiento` /
 * `confirmarEnrolamiento`); nadie queda forzado a configurarlo para poder
 * entrar. Si más adelante se decide volver a exigirlo para algún rol, basta
 * con agregar su clave aquí: el resto del mecanismo (login, enrolamiento
 * forzoso vía `mfa_token`, bloqueo de `desactivar()`) ya está listo para
 * ese caso y no requiere más cambios.
 */
export const ROLES_CON_MFA_OBLIGATORIO: string[] = []

const CODIGOS_RESPALDO = 10

/**
 * Los códigos de respaldo se guardan **hasheados**, igual que una contraseña.
 *
 * Son credenciales completas: cada uno abre la sesión sin necesitar el
 * teléfono. Guardarlos en claro los volvería tan sensibles como la propia
 * contraseña, con el agravante de que nadie los recuerda ni los rota.
 *
 * SHA-256 y no bcrypt a propósito: un código de 10 caracteres aleatorios de un
 * alfabeto de 32 tiene ~50 bits de entropía, muy por encima de lo que un ataque
 * de diccionario alcanza, así que el coste de bcrypt no compraría nada y sí
 * haría lento el login.
 */
const hashCodigo = (codigo: string): string =>
	createHash("sha256").update(codigo.toUpperCase().replace(/-/g, "")).digest("hex")

const ALFABETO = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"

const generarCodigosRespaldo = (): string[] =>
	Array.from({ length: CODIGOS_RESPALDO }, () => {
		const bytes = randomBytes(10)
		const codigo = Array.from(bytes, (b) => ALFABETO[b % ALFABETO.length]).join("")
		// Con guion en medio: se dictan y se teclean con menos errores.
		return `${codigo.slice(0, 5)}-${codigo.slice(5)}`
	})

/** Comparación en tiempo constante, para no filtrar cuántos caracteres coinciden. */
const igualSeguro = (a: string, b: string): boolean => {
	const bufferA = Buffer.from(a)
	const bufferB = Buffer.from(b)
	if (bufferA.length !== bufferB.length) return false
	return timingSafeEqual(bufferA, bufferB)
}

/**
 * Inicia el enrolamiento: genera un secreto y el QR, **sin activar nada**.
 *
 * El MFA no se habilita aquí sino en `confirmarEnrolamiento`, después de que la
 * persona demuestre que su aplicación ya genera códigos válidos. Activarlo
 * antes dejaría fuera de su propia cuenta a quien cerrara la pestaña a medias.
 */
export async function iniciarEnrolamiento(usuarioId: number) {
	const usuario = await db.RV_USUARIO.scope("conCredenciales").findByPk(usuarioId)
	if (!usuario) throw new Error("User not found")
	if (usuario.mfa_habilitado) throw new Error("MFA already enabled")

	const secreto = generateSecret()

	// El secreto se guarda pero `mfa_habilitado` sigue en FALSE: es un
	// enrolamiento a medias, no un segundo factor activo.
	usuario.mfa_secret = secreto
	await usuario.save()

	const etiqueta = `${environment.auth.issuer}:${usuario.usuario}`
	const uri = generateURI({
		strategy: "totp",
		issuer: environment.auth.issuer,
		label: usuario.usuario,
		secret: secreto,
	})

	return {
		secreto,
		uri,
		// El QR viaja como data URL para que el frontend lo pinte sin pedir otro
		// recurso; que un código de enrolamiento pase por una URL cacheable sería
		// justo lo que no queremos.
		qr: await QRCode.toDataURL(uri, { errorCorrectionLevel: "M", margin: 1, width: 240 }),
		etiqueta,
	}
}

/** Confirma el enrolamiento y devuelve los códigos de respaldo, una sola vez. */
export async function confirmarEnrolamiento(
	usuarioId: number,
	codigo: string,
	contexto: { ip?: string | null; usuarioNombre?: string | null } = {},
) {
	const usuario = await db.RV_USUARIO.scope("conCredenciales").findByPk(usuarioId)
	if (!usuario) throw new Error("User not found")
	if (usuario.mfa_habilitado) throw new Error("MFA already enabled")
	if (!usuario.mfa_secret) throw new Error("Enrollment not started")

	if (!totpValido(codigo.trim().replace(/\s/g, ""), usuario.mfa_secret)) {
		throw new Error("Invalid code")
	}

	const codigos = generarCodigosRespaldo()

	usuario.mfa_habilitado = true
	usuario.mfa_codigos_respaldo = codigos.map(hashCodigo)
	await usuario.save()

	await registrarAuditoria({
		usuarioId,
		usuarioNombre: contexto.usuarioNombre,
		accion: "mfa_habilitado",
		entidad: "rv_usuario",
		entidadId: usuarioId,
		ip: contexto.ip,
	})

	return {
		// Única vez que los códigos existen en claro. Después solo quedan sus
		// hashes, así que si se pierden hay que regenerarlos.
		codigos_respaldo: codigos,
		advertencia:
			"Guarde estos códigos en un lugar seguro. No se volverán a mostrar y cada uno sirve una sola vez.",
	}
}

/**
 * Verifica un código durante el inicio de sesión.
 *
 * Acepta tanto un TOTP como un código de respaldo. El de respaldo se consume:
 * se elimina de la lista en cuanto se usa, porque un código de un solo uso que
 * se puede reutilizar no es un código de un solo uso.
 */
export async function verificar(
	usuarioId: number,
	codigo: string,
	contexto: { ip?: string | null } = {},
): Promise<{ valido: boolean; usoRespaldo: boolean; respaldosRestantes: number }> {
	const usuario = await db.RV_USUARIO.scope("conCredenciales").findByPk(usuarioId)
	if (!usuario?.mfa_habilitado || !usuario.mfa_secret) {
		return { valido: false, usoRespaldo: false, respaldosRestantes: 0 }
	}

	const limpio = codigo.trim().replace(/\s/g, "")
	const respaldos: string[] = Array.isArray(usuario.mfa_codigos_respaldo)
		? (usuario.mfa_codigos_respaldo as string[])
		: []

	if (totpValido(limpio, usuario.mfa_secret)) {
		return { valido: true, usoRespaldo: false, respaldosRestantes: respaldos.length }
	}

	const hash = hashCodigo(limpio)
	const indice = respaldos.findIndex((guardado) => igualSeguro(guardado, hash))

	if (indice === -1) {
		return { valido: false, usoRespaldo: false, respaldosRestantes: respaldos.length }
	}

	const restantes = respaldos.filter((_, i) => i !== indice)
	usuario.mfa_codigos_respaldo = restantes
	await usuario.save()

	await registrarAuditoria({
		usuarioId,
		usuarioNombre: usuario.nombre,
		accion: "mfa_codigo_respaldo_usado",
		entidad: "rv_usuario",
		entidadId: usuarioId,
		// Cuántos quedan importa: quedarse sin códigos y sin teléfono deja a la
		// persona fuera de su cuenta, y conviene avisar antes de que ocurra.
		datosDespues: { restantes: restantes.length },
		ip: contexto.ip,
	})

	return { valido: true, usoRespaldo: true, respaldosRestantes: restantes.length }
}

/**
 * Desactiva el segundo factor.
 *
 * Exige un código válido: sin esa comprobación, quien robara una sesión abierta
 * podría quitar el MFA y quedarse con la cuenta. Los roles con MFA obligatorio
 * no pueden desactivarlo en absoluto.
 */
export async function desactivar(
	usuarioId: number,
	codigo: string,
	contexto: { ip?: string | null; roles?: string[] } = {},
) {
	const obligatorio = (contexto.roles ?? []).some((rol) => ROLES_CON_MFA_OBLIGATORIO.includes(rol))
	if (obligatorio) throw new Error("MFA required for role")

	const resultado = await verificar(usuarioId, codigo, contexto)
	if (!resultado.valido) throw new Error("Invalid code")

	const usuario = await db.RV_USUARIO.scope("conCredenciales").findByPk(usuarioId)
	if (!usuario) throw new Error("User not found")

	usuario.mfa_habilitado = false
	usuario.mfa_secret = null
	usuario.mfa_codigos_respaldo = null
	await usuario.save()

	await registrarAuditoria({
		usuarioId,
		usuarioNombre: usuario.nombre,
		accion: "mfa_deshabilitado",
		entidad: "rv_usuario",
		entidadId: usuarioId,
		ip: contexto.ip,
	})

	return { mfa_habilitado: false }
}

/** Regenera los códigos de respaldo. Invalida todos los anteriores. */
export async function regenerarCodigos(
	usuarioId: number,
	codigo: string,
	contexto: { ip?: string | null } = {},
) {
	const resultado = await verificar(usuarioId, codigo, contexto)
	if (!resultado.valido) throw new Error("Invalid code")

	const usuario = await db.RV_USUARIO.scope("conCredenciales").findByPk(usuarioId)
	if (!usuario) throw new Error("User not found")

	const codigos = generarCodigosRespaldo()
	usuario.mfa_codigos_respaldo = codigos.map(hashCodigo)
	await usuario.save()

	await registrarAuditoria({
		usuarioId,
		usuarioNombre: usuario.nombre,
		accion: "mfa_codigos_regenerados",
		entidad: "rv_usuario",
		entidadId: usuarioId,
		ip: contexto.ip,
	})

	return { codigos_respaldo: codigos }
}

/** Estado del segundo factor, para el panel de la propia cuenta. */
export async function estado(usuarioId: number, roles: string[]) {
	const usuario = await db.RV_USUARIO.scope("conCredenciales").findByPk(usuarioId, {
		attributes: ["mfa_habilitado", "mfa_codigos_respaldo"],
	})

	const respaldos = Array.isArray(usuario?.mfa_codigos_respaldo)
		? (usuario.mfa_codigos_respaldo as string[]).length
		: 0

	return {
		habilitado: !!usuario?.mfa_habilitado,
		obligatorio: roles.some((rol) => ROLES_CON_MFA_OBLIGATORIO.includes(rol)),
		codigos_respaldo_restantes: respaldos,
		/** El panel avisa cuando quedan pocos: sin códigos y sin teléfono no hay entrada. */
		pocos_codigos: !!usuario?.mfa_habilitado && respaldos <= 2,
	}
}

export default {
	iniciarEnrolamiento,
	confirmarEnrolamiento,
	verificar,
	desactivar,
	regenerarCodigos,
	estado,
}
