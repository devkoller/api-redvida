import { Request, Response } from "express"

import { AnyDict, ControllerInput, ControllerResult } from "@/types/controller"
import callbackSend from "./callback"

/**
 * Constructores de `ControllerResult`. Existen para que un controller nunca
 * escriba `{ status: 404 }` a mano y el conjunto de códigos que emite la API
 * sea acotado y grepeable.
 */

export const ok = (data: any, meta?: AnyDict): ControllerResult => ({
	status: 200,
	data,
	...(meta ? { meta } : {}),
})

export const created = (data: any, meta?: AnyDict): ControllerResult => ({
	status: 201,
	data,
	...(meta ? { meta } : {}),
})

export const noContent = (): ControllerResult => ({ status: 204, data: null })

export const badRequest = (
	message = "La solicitud contiene datos inválidos",
	cause?: any,
): ControllerResult => ({ status: 400, message, data: null, cause })

export const unauthorized = (
	message = "Es necesario iniciar sesión para realizar esta acción",
): ControllerResult => ({ status: 401, message, data: null })

export const forbidden = (
	message = "No cuenta con permisos para realizar esta acción",
): ControllerResult => ({ status: 403, message, data: null })

export const notFound = (message = "El recurso solicitado no existe"): ControllerResult => ({
	status: 404,
	message,
	data: null,
})

export const conflict = (
	message = "El recurso ya existe o entra en conflicto con uno existente",
	cause?: any,
): ControllerResult => ({ status: 409, message, data: null, cause })

export const unprocessable = (
	message = "No fue posible procesar los datos enviados",
	cause?: any,
): ControllerResult => ({ status: 422, message, data: null, cause })

/** Atajo para rutas que responden un payload ya armado, sin controller. */
export const respond = (request: Request, response: Response, payload: ControllerResult) =>
	callbackSend({ request, response, callback: async () => payload })

/** Arma el `ControllerInput` a partir de la petición de Express. */
export const toControllerInput = (request: Request): ControllerInput => ({
	auth: request.auth ?? null,
	body: request.body ?? null,
	query: (request.query as AnyDict) ?? null,
	params: (request.params as AnyDict) ?? null,
	files: (request as any).files ?? null,
	req: request,
})

/** Id numérico positivo tomado de params, query o body — o `null`. */
export const parseNumericId = (input?: ControllerInput): number | null => {
	const { params, query, body } = input || {}
	const candidato = params?.id ?? query?.id ?? body?.id
	const id = Number(candidato)
	return Number.isInteger(id) && id > 0 ? id : null
}

export const isPositiveNumber = (value: unknown): boolean =>
	Number.isFinite(Number(value)) && Number(value) > 0

export function toBoolean(value: unknown): boolean | null {
	if (value === null || value === undefined || value === "") return null
	if (typeof value === "boolean") return value
	return ["1", "true", "t", "yes", "y", "si", "sí"].includes(String(value).trim().toLowerCase())
}

/** IP real del cliente. `trust proxy` ya la resuelve; esto solo la normaliza. */
export const clientIp = (request?: Request): string | null => {
	if (!request) return null
	const ip = request.ip || request.socket?.remoteAddress || null
	if (!ip) return null
	// Express devuelve ::ffff:10.0.0.1 para IPv4 sobre IPv6; la columna varchar(45) de IP
	// lo acepta, pero guardarlo así ensucia los reportes.
	return ip.startsWith("::ffff:") ? ip.slice(7) : ip
}

export const userAgent = (request?: Request): string | null =>
	request?.headers["user-agent"]?.slice(0, 500) ?? null

/** Paginación normalizada para los listados del panel administrativo. */
export const parsePagination = (query?: AnyDict | null) => {
	const page = Math.max(1, Number(query?.page) || 1)
	const rawLimit = Number(query?.limit) || 25
	const limit = Math.min(100, Math.max(1, rawLimit))
	return { page, limit, offset: (page - 1) * limit }
}
