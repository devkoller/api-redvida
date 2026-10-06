import { NextFunction, Request, Response } from "express"

import { Responses } from "@/core"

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

/** SHA-256 en hexadecimal. */
const RE_HASH = /^[a-f0-9]{64}$/i

export const validateAceptarConsentimiento = (
	req: Request,
	res: Response,
	next: NextFunction,
): void => {
	const errores: ErrorCampo[] = []
	const body = req.body ?? {}

	const donadorId = Number(body.donador_id)
	if (!Number.isInteger(donadorId) || donadorId <= 0) {
		errores.push({ campo: "donador_id", mensaje: "El identificador de donador no es válido" })
	}

	if (!/^v\d+$/.test(String(body.version || ""))) {
		errores.push({ campo: "version", mensaje: "La versión del documento no es válida" })
	}

	if (!RE_HASH.test(String(body.hash_documento || ""))) {
		errores.push({
			campo: "hash_documento",
			mensaje: "Falta la huella digital del documento que se está aceptando",
		})
	}

	// La aceptación se exige explícita: `!== true` rechaza `"true"`, `1` y
	// cualquier otro valor que "parezca" sí. El consentimiento expreso que la
	// ley pide para datos sensibles no admite interpretación.
	if (body.acepta !== true) {
		errores.push({
			campo: "acepta",
			mensaje: "Debe aceptar el consentimiento informado para continuar",
		})
	}

	if (body.acepta_aviso !== true) {
		errores.push({
			campo: "acepta_aviso",
			mensaje: "Debe aceptar el aviso de privacidad para continuar",
		})
	}

	if (body.firma_base64 !== undefined && body.firma_base64 !== null) {
		const firma = String(body.firma_base64)
		if (!firma.startsWith("data:image/png;base64,") && !/^[A-Za-z0-9+/=]+$/.test(firma)) {
			errores.push({ campo: "firma_base64", mensaje: "La firma no tiene un formato válido" })
		}
	}

	if (errores.length > 0) return responder400(res, errores)
	next()
}
