import { NextFunction, Request, Response } from "express"
import jwt from "jsonwebtoken"

import { environment } from "@/config/environment"
import { Responses } from "@/core"

/**
 * Sesión del portal del donador.
 *
 * Los donadores **no son usuarios del panel**: su token se firma con otra
 * audiencia, así que `verifyToken` lo rechaza y este rechaza el del panel. Un
 * donador autenticado por OTP no puede llegar a ninguna ruta administrativa.
 */
export const AUDIENCIA_DONADOR = `${environment.auth.audience}:donador`

/** Vida de la sesión del donador: lo justo para un trámite, no una sesión de trabajo. */
export const SESION_MINUTOS = 60

export const emitirSesionDonador = (donadorId: number): string =>
	jwt.sign({ tipo: "donador" }, environment.auth.secret, {
		subject: String(donadorId),
		issuer: environment.auth.issuer,
		audience: AUDIENCIA_DONADOR,
		expiresIn: `${SESION_MINUTOS}m`,
	})

/**
 * Sustituye el `donador_id` que mande el cliente por el de la sesión. El
 * identificador de un donador es consecutivo y adivinable: jamás se confía en
 * el que viene en el cuerpo o la URL.
 */
export const donadorDeSesion = (req: Request, _res: Response, next: NextFunction): void => {
	req.body = { ...(req.body ?? {}), donador_id: req.donador!.id }
	if (req.query) req.query.donador_id = String(req.donador!.id)
	next()
}

export const verifyDonador = (req: Request, res: Response, next: NextFunction): void => {
	const [esquema, token] = (req.headers.authorization ?? "").split(" ")
	if (esquema?.toLowerCase() !== "bearer" || !token) {
		res.status(401).send(new Responses({ status: 401, message: "Inicie sesión para continuar" }).getResponse())
		return
	}

	try {
		const payload = jwt.verify(token, environment.auth.secret, {
			issuer: environment.auth.issuer,
			audience: AUDIENCIA_DONADOR,
		}) as jwt.JwtPayload
		req.donador = { id: Number(payload.sub) }
		next()
	} catch (error) {
		const expirado = error instanceof jwt.TokenExpiredError
		res.status(401).send(
			new Responses({
				status: 401,
				message: expirado ? "Su sesión expiró. Inicie sesión de nuevo" : "Sesión no válida",
			}).getResponse(),
		)
	}
}
