import { NextFunction, Request, Response } from "express"

import { Responses, asyncHandler } from "@/core"
import { clavesVigentes } from "./services/elegibilidad-catalogo.service"
import {
	EDAD_MAXIMA,
	EDAD_MINIMA,
	calcularEdad,
	isValidCurp,
	normalizeText,
	parseDateOnly,
} from "./donadores.format"

/**
 * Validación de payload.
 *
 * **Acumulan todos los errores y responden 400 con la lista completa**, no con
 * el primero que falla. Un formulario de 15 campos que devuelve los errores de
 * uno en uno obliga a la persona a reenviar quince veces; es la diferencia
 * entre corregir el registro y abandonarlo.
 *
 * Aquí solo se valida la *forma* del payload. Las reglas de negocio —unicidad,
 * coherencia de la CURP contra la persona— viven en el servicio, que es quien
 * puede consultar la base.
 */

interface ErrorCampo {
	campo: string
	mensaje: string
}

const responder400 = (res: Response, errores: ErrorCampo[]): void => {
	res.status(400).send(
		new Responses({
			status: 400,
			message:
				errores.length === 1
					? errores[0]!.mensaje
					: `La solicitud contiene ${errores.length} errores`,
			cause: errores,
		}).getResponse(),
	)
}

const RE_EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/

/**
 * `mensajeFaltante` se recibe completo en vez de componerse con un sufijo fijo:
 * "La fecha de nacimiento es obligatorio" no concuerda en género, y estos
 * textos los lee la persona que se está registrando.
 */
const requerido = (
	errores: ErrorCampo[],
	valor: unknown,
	campo: string,
	mensajeFaltante: string,
): boolean => {
	if (normalizeText(valor).length === 0) {
		errores.push({ campo, mensaje: mensajeFaltante })
		return false
	}
	return true
}

const longitudMaxima = (
	errores: ErrorCampo[],
	valor: unknown,
	campo: string,
	etiqueta: string,
	max: number,
): void => {
	if (normalizeText(valor).length > max) {
		errores.push({ campo, mensaje: `${etiqueta} no puede exceder ${max} caracteres` })
	}
}

const enteroPositivoOpcional = (
	errores: ErrorCampo[],
	valor: unknown,
	campo: string,
	etiqueta: string,
): void => {
	if (valor === undefined || valor === null || valor === "") return
	const numero = Number(valor)
	if (!Number.isInteger(numero) || numero <= 0) {
		errores.push({ campo, mensaje: `${etiqueta} no es válido` })
	}
}

export const validateCreateDonador = (req: Request, res: Response, next: NextFunction): void => {
	const errores: ErrorCampo[] = []
	const body = req.body ?? {}

	if (requerido(errores, body.nombre, "nombre", "El nombre es obligatorio")) {
		longitudMaxima(errores, body.nombre, "nombre", "El nombre", 50)
	}
	if (requerido(errores, body.apellido_pat, "apellido_pat", "El apellido paterno es obligatorio")) {
		longitudMaxima(errores, body.apellido_pat, "apellido_pat", "El apellido paterno", 50)
	}
	longitudMaxima(errores, body.apellido_mat, "apellido_mat", "El apellido materno", 50)

	// Fecha de nacimiento y edad
	if (requerido(errores, body.fecha_nacimiento, "fecha_nacimiento", "La fecha de nacimiento es obligatoria")) {
		if (!parseDateOnly(body.fecha_nacimiento)) {
			errores.push({
				campo: "fecha_nacimiento",
				mensaje: "La fecha de nacimiento debe tener el formato AAAA-MM-DD",
			})
		} else {
			const edad = calcularEdad(body.fecha_nacimiento)
			if (edad === null || edad < EDAD_MINIMA || edad > EDAD_MAXIMA) {
				errores.push({
					campo: "fecha_nacimiento",
					mensaje: `La donación de células madre requiere tener entre ${EDAD_MINIMA} y ${EDAD_MAXIMA} años. Su edad registrada es de ${edad ?? "—"} años`,
				})
			}
		}
	}

	// Disposición a donar (sección 1 del cuestionario de elegibilidad).
	//
	// No basta con que venga: tiene que ser `true`. Es la declaración de voluntad
	// sobre la que descansa todo lo demás, y un registro sin ella no significa
	// nada el día que se llame a esta persona para una donación real.
	if (body.acepta_donar !== true) {
		errores.push({
			campo: "acepta_donar",
			mensaje:
				"Para registrarse debe declarar que está dispuesto a donar a cualquier paciente compatible",
		})
	}

	// Sexo
	const sexoId = Number(body.sexo_id)
	if (!Number.isInteger(sexoId) || sexoId <= 0) {
		errores.push({ campo: "sexo_id", mensaje: "Debe seleccionar el sexo" })
	}

	// CURP: aquí solo estructura y dígito verificador. La coherencia contra
	// nombre, fecha y sexo la valida el servicio.
	if (requerido(errores, body.curp, "curp", "La CURP es obligatoria")) {
		if (!isValidCurp(body.curp)) {
			errores.push({
				campo: "curp",
				mensaje: "La CURP no es válida. Verifique que esté completa y correctamente capturada",
			})
		}
	}

	// Correo
	if (requerido(errores, body.email, "email", "El correo electrónico es obligatorio")) {
		const email = normalizeText(body.email)
		if (!RE_EMAIL.test(email)) {
			errores.push({ campo: "email", mensaje: "El correo electrónico no tiene un formato válido" })
		}
		longitudMaxima(errores, email, "email", "El correo electrónico", 150)
	}

	// Opcionales
	longitudMaxima(errores, body.telefono, "telefono", "El teléfono", 30)
	longitudMaxima(errores, body.celular, "celular", "El celular", 30)
	longitudMaxima(errores, body.direccion, "direccion", "La dirección", 255)
	longitudMaxima(errores, body.codigo_postal, "codigo_postal", "El código postal", 10)

	enteroPositivoOpcional(errores, body.pais_id, "pais_id", "El país")
	enteroPositivoOpcional(errores, body.estado_id, "estado_id", "El estado")
	enteroPositivoOpcional(errores, body.municipio_id, "municipio_id", "El municipio")
	enteroPositivoOpcional(errores, body.estado_civil_id, "estado_civil_id", "El estado civil")
	enteroPositivoOpcional(errores, body.escolaridad_id, "escolaridad_id", "La escolaridad")
	enteroPositivoOpcional(errores, body.ocupacion_id, "ocupacion_id", "La ocupación")

	if (errores.length > 0) return responder400(res, errores)
	next()
}

export const validateRequestOtp = (req: Request, res: Response, next: NextFunction): void => {
	const errores: ErrorCampo[] = []
	const email = normalizeText(req.body?.email)

	if (email.length === 0) {
		errores.push({ campo: "email", mensaje: "El correo electrónico es obligatorio" })
	} else if (!RE_EMAIL.test(email)) {
		errores.push({ campo: "email", mensaje: "El correo electrónico no tiene un formato válido" })
	}

	if (errores.length > 0) return responder400(res, errores)
	next()
}

export const validateVerifyOtp = (req: Request, res: Response, next: NextFunction): void => {
	const errores: ErrorCampo[] = []
	const email = normalizeText(req.body?.email)
	const otp = normalizeText(req.body?.otp)

	if (email.length === 0) {
		errores.push({ campo: "email", mensaje: "El correo electrónico es obligatorio" })
	} else if (!RE_EMAIL.test(email)) {
		errores.push({ campo: "email", mensaje: "El correo electrónico no tiene un formato válido" })
	}

	if (otp.length === 0) {
		errores.push({ campo: "otp", mensaje: "El código de verificación es obligatorio" })
	} else if (!/^\d{6}$/.test(otp)) {
		errores.push({ campo: "otp", mensaje: "El código de verificación debe tener 6 dígitos" })
	}

	if (errores.length > 0) return responder400(res, errores)
	next()
}

/**
 * Async porque las claves vigentes ya no son una constante en memoria: salen
 * de `rv_cat_pregunta_elegibilidad` (con una caché corta, ver
 * `elegibilidad-catalogo.service.ts`). `asyncHandler` reenvía cualquier
 * rechazo al manejador de errores de Express en vez de perderlo.
 */
export const validateEligibility = asyncHandler(async (req: Request, res: Response, next: NextFunction) => {
	const errores: ErrorCampo[] = []
	const body = req.body ?? {}

	const donadorId = Number(body.donador_id)
	if (!Number.isInteger(donadorId) || donadorId <= 0) {
		errores.push({ campo: "donador_id", mensaje: "El identificador de donador no es válido" })
	}

	const respuestas = body.respuestas
	if (!respuestas || typeof respuestas !== "object" || Array.isArray(respuestas)) {
		errores.push({ campo: "respuestas", mensaje: "Debe enviar las respuestas del cuestionario" })
	} else {
		const claves = await clavesVigentes()
		for (const clave of claves) {
			if (typeof respuestas[clave] !== "boolean") {
				errores.push({
					campo: `respuestas.${clave}`,
					mensaje: "Debe responder esta pregunta",
				})
			}
		}
		// Claves que no pertenecen al cuestionario: se rechazan en vez de
		// ignorarse en silencio, porque casi siempre son una errata del cliente.
		for (const clave of Object.keys(respuestas)) {
			if (!claves.includes(clave)) {
				errores.push({
					campo: `respuestas.${clave}`,
					mensaje: "Esta pregunta no forma parte del cuestionario vigente",
				})
			}
		}
	}

	const fechas = body.fechas_evento
	if (fechas !== undefined && fechas !== null) {
		if (typeof fechas !== "object" || Array.isArray(fechas)) {
			errores.push({ campo: "fechas_evento", mensaje: "El formato de las fechas no es válido" })
		} else {
			for (const [clave, valor] of Object.entries(fechas)) {
				if (!parseDateOnly(valor)) {
					errores.push({
						campo: `fechas_evento.${clave}`,
						mensaje: "La fecha debe tener el formato AAAA-MM-DD",
					})
				}
			}
		}
	}

	if (errores.length > 0) return responder400(res, errores)
	next()
})
