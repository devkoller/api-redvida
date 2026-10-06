import { NextFunction, Request, Response } from "express"
import jwt from "jsonwebtoken"

import { environment } from "@/config/environment"
import { Responses } from "@/core"
import { AuthPayload } from "@/types/controller"

/**
 * Valida el JWT y puebla `req.auth`.
 *
 * Verifica firma, expiración, **issuer y audience**. Los dos últimos importan:
 * sin ellos, un token emitido por otro sistema que compartiera el secreto —o
 * uno emitido para otra audiencia— sería aceptado aquí.
 *
 * Los permisos viajan **dentro del token**. Es una decisión con consecuencia
 * conocida: revocar un permiso no surte efecto hasta que el token expire. Por
 * eso el token de acceso vive poco (8 h por omisión, configurable) y el refresh
 * relee los permisos de la base en cada rotación. La alternativa —consultar la
 * base en cada petición— cambia latencia por una ventana de revocación que en
 * este sistema no es crítica.
 */

const responder401 = (res: Response, mensaje: string): void => {
	res.status(401).send(new Responses({ status: 401, message: mensaje }).getResponse())
}

const extraerToken = (req: Request): string | null => {
	const cabecera = req.headers.authorization
	if (!cabecera) return null

	const [esquema, token] = cabecera.split(" ")
	if (esquema?.toLowerCase() !== "bearer" || !token) return null
	return token
}

export const verifyToken = (req: Request, res: Response, next: NextFunction): void => {
	const token = extraerToken(req)
	if (!token) {
		responder401(res, "Es necesario iniciar sesión para realizar esta acción")
		return
	}

	try {
		const payload = jwt.verify(token, environment.auth.secret, {
			issuer: environment.auth.issuer,
			audience: environment.auth.audience,
		}) as jwt.JwtPayload

		req.auth = {
			id: Number(payload.sub),
			usuario: String(payload.usuario ?? ""),
			nombre: payload.nombre ? String(payload.nombre) : undefined,
			email: payload.email ? String(payload.email) : undefined,
			roles: Array.isArray(payload.roles) ? payload.roles : [],
			permisos: Array.isArray(payload.permisos) ? payload.permisos : [],
		} satisfies AuthPayload

		next()
	} catch (error) {
		const expirado = error instanceof jwt.TokenExpiredError
		responder401(
			res,
			expirado
				? "Su sesión expiró. Inicie sesión nuevamente"
				: "El token de acceso no es válido",
		)
	}
}

/**
 * Autenticación opcional: puebla `req.auth` si hay token válido, y continúa
 * igual si no lo hay.
 *
 * Se usa en rutas públicas que **registran quién actuó cuando se sabe** —el
 * contenido del CMS, por ejemplo— sin exigir sesión.
 */
export const optionalToken = (req: Request, _res: Response, next: NextFunction): void => {
	const token = extraerToken(req)
	if (!token) return next()

	try {
		const payload = jwt.verify(token, environment.auth.secret, {
			issuer: environment.auth.issuer,
			audience: environment.auth.audience,
		}) as jwt.JwtPayload

		req.auth = {
			id: Number(payload.sub),
			usuario: String(payload.usuario ?? ""),
			nombre: payload.nombre ? String(payload.nombre) : undefined,
			email: payload.email ? String(payload.email) : undefined,
			roles: Array.isArray(payload.roles) ? payload.roles : [],
			permisos: Array.isArray(payload.permisos) ? payload.permisos : [],
		}
	} catch {
		// Un token inválido en una ruta pública se ignora: la petición sigue
		// siendo legítima como anónima.
	}
	next()
}

export default verifyToken
