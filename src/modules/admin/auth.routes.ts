import { Router, type Request } from "express"
import rateLimit from "express-rate-limit"

import { environment } from "@/config/environment"
import { badRequest, callback, clientIp, forbidden, ok, unauthorized, userAgent } from "@/core"
import { optionalToken, verifyToken } from "@/middlewares"
import authService, { validarPassword, verificarDesafioMfa } from "./services/auth.service"
import mfaService from "./services/mfa.service"

const router = Router()

/**
 * Límite específico del login.
 *
 * Complementa al bloqueo por cuenta, no lo sustituye: el bloqueo protege a una
 * cuenta concreta de la fuerza bruta, este límite protege al sistema de que
 * alguien pruebe una contraseña común contra miles de cuentas distintas
 * —*password spraying*—, donde ninguna cuenta llega a cinco intentos.
 */
const limiteLogin = rateLimit({
	windowMs: 15 * 60 * 1000,
	limit: 10,
	standardHeaders: "draft-7",
	legacyHeaders: false,
	skip: (req) => environment.rateLimit.whitelist.includes(req.ip || ""),
	message: {
		label: "Too Many Requests",
		message: "Demasiados intentos de acceso. Intente de nuevo más tarde",
		status: 429,
		data: null,
	},
})

router.post("/login", limiteLogin, (request, response) =>
	callback({
		request,
		response,
		callback: async (req) => {
			const usuario = String(req.body?.usuario || "").trim()
			const password = String(req.body?.password || "")

			if (!usuario || !password) {
				return badRequest("Debe indicar usuario y contraseña")
			}

			try {
				return ok(
					await authService.login({
						usuario,
						password,
						ip: clientIp(req),
						userAgent: userAgent(req),
					}),
				)
			} catch (error) {
				const mensaje = error instanceof Error ? error.message : ""

				if (mensaje.startsWith("Account locked")) {
					const hasta = mensaje.split(":").slice(1).join(":")
					return {
						status: 423,
						message:
							"La cuenta está bloqueada temporalmente por intentos fallidos. Intente más tarde",
						data: null,
						cause: { bloqueado_hasta: hasta },
					}
				}
				if (mensaje === "Account disabled") {
					return forbidden("Esta cuenta está deshabilitada")
				}
				if (mensaje === "Invalid credentials") {
					// Mismo mensaje para usuario inexistente y contraseña
					// incorrecta: distinguirlos permitiría enumerar cuentas.
					return unauthorized("Usuario o contraseña incorrectos")
				}
				throw error
			}
		},
	}),
)

router.post("/refresh", (request, response) =>
	callback({
		request,
		response,
		callback: async (req) => {
			const refreshToken = String(req.body?.refresh_token || "")
			if (!refreshToken) return badRequest("Falta el token de refresco")

			try {
				return ok(await authService.refrescar({ refreshToken, ip: clientIp(req) }))
			} catch (error) {
				const mensaje = error instanceof Error ? error.message : ""
				switch (mensaje) {
					case "Refresh token reused":
						return unauthorized(
							"Se detectó un uso indebido de la sesión. Todas las sesiones fueron cerradas por seguridad; inicie sesión nuevamente",
						)
					case "Refresh token expired":
						return unauthorized("Su sesión expiró. Inicie sesión nuevamente")
					case "Invalid refresh token":
						return unauthorized("El token de refresco no es válido")
					case "Account disabled":
						return forbidden("Esta cuenta está deshabilitada")
					default:
						throw error
				}
			}
		},
	}),
)

router.post("/logout", (request, response) =>
	callback({
		request,
		response,
		callback: async (req) => {
			const refreshToken = String(req.body?.refresh_token || "")
			if (!refreshToken) return badRequest("Falta el token de refresco")
			return ok(await authService.cerrarSesion(refreshToken))
		},
	}),
)

router.get("/perfil", verifyToken, (request, response) =>
	callback({
		request,
		response,
		callback: async (req) => ok(await authService.perfil(req.auth!.id)),
	}),
)

router.post("/cambiar-password", verifyToken, (request, response) =>
	callback({
		request,
		response,
		callback: async (req) => {
			const actual = String(req.body?.password_actual || "")
			const nueva = String(req.body?.password_nueva || "")

			if (!actual || !nueva) {
				return badRequest("Debe indicar la contraseña actual y la nueva")
			}

			try {
				return ok(
					await authService.cambiarPassword({
						usuarioId: req.auth!.id,
						passwordActual: actual,
						passwordNueva: nueva,
						ip: clientIp(req),
					}),
				)
			} catch (error) {
				const mensaje = error instanceof Error ? error.message : ""
				const errores = (error as { errores?: string[] }).errores

				switch (mensaje) {
					case "Weak password":
						return badRequest("La contraseña no cumple la política de seguridad", errores)
					case "Password unchanged":
						return badRequest("La contraseña nueva debe ser distinta de la actual")
					case "Invalid credentials":
						return unauthorized("La contraseña actual no es correcta")
					default:
						throw error
				}
			}
		},
	}),
)

/** Reglas de contraseña, para que el formulario las muestre antes de enviar. */
router.get("/politica-password", (request, response) =>
	callback({
		request,
		response,
		callback: async () =>
			ok({
				longitud_minima: 12,
				requisitos: [
					"Al menos 12 caracteres",
					"Al menos una minúscula",
					"Al menos una mayúscula",
					"Al menos un número",
					"Al menos un símbolo",
					"Sin palabras comunes ni el nombre del sistema",
				],
			}),
	}),
)

/** Valida una contraseña sin cambiarla. Alimenta el medidor del formulario. */
router.post("/validar-password", (request, response) =>
	callback({
		request,
		response,
		callback: async (req) => {
			const errores = validarPassword(String(req.body?.password || ""))
			return ok({ valida: errores.length === 0, errores })
		},
	}),
)


// ---------------------------------------------------------------------------
// Segundo factor (RV-8.3)
// ---------------------------------------------------------------------------

/**
 * Segundo paso del inicio de sesión.
 *
 * Público como el login —todavía no hay sesión— pero exige el `mfa_token` que
 * solo se emite tras validar la contraseña. Lleva el mismo limitador: es una
 * superficie de fuerza bruta contra seis dígitos.
 */
router.post("/mfa/verificar", limiteLogin, (request, response) =>
	callback({
		request,
		response,
		callback: async (req) => {
			const mfaToken = String(req.body?.mfa_token || "")
			const codigo = String(req.body?.codigo || "").trim()

			if (!mfaToken || !codigo) return badRequest("Debe indicar el código de verificación")

			try {
				return ok(
					await authService.verificarMfa({
						mfaToken,
						codigo,
						ip: clientIp(req),
						userAgent: userAgent(req),
					}),
				)
			} catch (error) {
				const mensaje = error instanceof Error ? error.message : ""
				switch (mensaje) {
					case "Invalid MFA challenge":
						return unauthorized(
							"La verificación expiró o no es válida. Inicie sesión nuevamente",
						)
					case "Invalid code":
						// Mismo mensaje para un TOTP incorrecto y un código de
						// respaldo inexistente: distinguirlos diría al atacante qué
						// tipo de código está probando mal.
						return unauthorized("El código no es correcto")
					case "Account disabled":
						return forbidden("Esta cuenta está deshabilitada")
					default:
						throw error
				}
			}
		},
	}),
)

router.get("/mfa/estado", verifyToken, (request, response) =>
	callback({
		request,
		response,
		callback: async (req) => ok(await mfaService.estado(req.auth!.id, req.auth!.roles)),
	}),
)

/**
 * Identifica a quien se está enrolando.
 *
 * Acepta dos credenciales distintas, y las dos hacen falta:
 *
 * - Un **token de acceso**, para quien ya tiene sesión y activa el MFA por su
 *   cuenta.
 * - El **`mfa_token` del login**, para quien pertenece a un rol con MFA
 *   obligatorio y todavía no se ha enrolado. Sin esta segunda vía habría un
 *   bloqueo mutuo: el login le exige un segundo factor que no tiene, y
 *   configurarlo le exigiría el token que el login no le da.
 *
 * El `mfa_token` solo se emite tras validar la contraseña, así que esta vía no
 * abre nada que la contraseña no abriera ya.
 */
const identificarParaEnrolamiento = (req: Request): number | null => {
	if (req.auth?.id) return req.auth.id

	const mfaToken = String(req.body?.mfa_token || "")
	if (!mfaToken) return null

	try {
		return verificarDesafioMfa(mfaToken)
	} catch {
		return null
	}
}

/** Inicia el enrolamiento. Devuelve el QR; todavía no activa nada. */
router.post("/mfa/enrolar", optionalToken, (request, response) =>
	callback({
		request,
		response,
		callback: async (req) => {
			const usuarioId = identificarParaEnrolamiento(req)
			if (!usuarioId) return unauthorized("Es necesario iniciar sesión para realizar esta acción")

			try {
				return ok(await mfaService.iniciarEnrolamiento(usuarioId))
			} catch (error) {
				if (error instanceof Error && error.message === "MFA already enabled") {
					return badRequest("El segundo factor ya está activo en esta cuenta")
				}
				throw error
			}
		},
	}),
)

/**
 * Confirma el enrolamiento con un código de la app y entrega los respaldos.
 *
 * Cuando se llega por `mfa_token` —primer enrolamiento de un rol obligado— se
 * devuelve además la sesión completa: acabar de configurar el segundo factor y
 * tener que volver a escribir la contraseña sería gratuito.
 */
router.post("/mfa/confirmar", optionalToken, (request, response) =>
	callback({
		request,
		response,
		callback: async (req) => {
			const codigo = String(req.body?.codigo || "").trim()
			if (!codigo) return badRequest("Indique el código que muestra su aplicación")

			const usuarioId = identificarParaEnrolamiento(req)
			if (!usuarioId) return unauthorized("Es necesario iniciar sesión para realizar esta acción")

			const veniaDelLogin = !req.auth?.id

			try {
				const resultado = await mfaService.confirmarEnrolamiento(usuarioId, codigo, {
					ip: clientIp(req),
					usuarioNombre: req.auth?.nombre,
				})

				if (!veniaDelLogin) return ok(resultado)

				// Recién enrolado desde el login: se completa la sesión con el
				// mismo código, que acaba de demostrarse válido.
				const sesion = await authService.verificarMfa({
					mfaToken: String(req.body?.mfa_token || ""),
					codigo,
					ip: clientIp(req),
					userAgent: userAgent(req),
				})
				return ok({ ...resultado, ...sesion })
			} catch (error) {
				const mensaje = error instanceof Error ? error.message : ""
				switch (mensaje) {
					case "Enrollment not started":
						return badRequest("Genere primero el código QR")
					case "MFA already enabled":
						return badRequest("El segundo factor ya está activo en esta cuenta")
					case "Invalid code":
						return badRequest(
							"El código no coincide. Verifique que la hora de su dispositivo esté sincronizada",
						)
					default:
						throw error
				}
			}
		},
	}),
)

router.post("/mfa/desactivar", verifyToken, (request, response) =>
	callback({
		request,
		response,
		callback: async (req) => {
			const codigo = String(req.body?.codigo || "").trim()
			if (!codigo) return badRequest("Indique un código válido para desactivar el segundo factor")

			try {
				return ok(
					await mfaService.desactivar(req.auth!.id, codigo, {
						ip: clientIp(req),
						roles: req.auth!.roles,
					}),
				)
			} catch (error) {
				const mensaje = error instanceof Error ? error.message : ""
				switch (mensaje) {
					case "MFA required for role":
						return forbidden(
							"Su rol exige segundo factor. No es posible desactivarlo desde esta cuenta",
						)
					case "Invalid code":
						return badRequest("El código no es correcto")
					default:
						throw error
				}
			}
		},
	}),
)

/** Regenera los códigos de respaldo. Los anteriores dejan de servir. */
router.post("/mfa/codigos", verifyToken, (request, response) =>
	callback({
		request,
		response,
		callback: async (req) => {
			const codigo = String(req.body?.codigo || "").trim()
			if (!codigo) return badRequest("Indique un código válido para regenerar los respaldos")

			try {
				return ok(await mfaService.regenerarCodigos(req.auth!.id, codigo, { ip: clientIp(req) }))
			} catch (error) {
				if (error instanceof Error && error.message === "Invalid code") {
					return badRequest("El código no es correcto")
				}
				throw error
			}
		},
	}),
)

export default router
