import { Request } from "express"

export type AnyDict = Record<string, any>

/** Identidad ya resuelta por el middleware de auth. Los donadores NO son usuarios. */
export interface AuthPayload {
	id: number
	usuario: string
	nombre?: string
	email?: string
	roles: string[]
	permisos: string[]
}

/**
 * Lo que recibe un controller. Deliberadamente NO es `Request`: el contrato de
 * capas del plan dice que el controller no conoce Express. `req` se expone solo
 * para lo que no tiene otra forma de obtenerse (IP, user-agent) y su uso debe
 * ser la excepción.
 */
export interface ControllerInput {
	auth?: AuthPayload | null
	body?: AnyDict | null
	query?: AnyDict | null
	params?: AnyDict | null
	files?: AnyDict | null
	req?: Request & { auth?: AuthPayload | null }
	config?: AnyDict | null
}

/** Lo que devuelve un controller. `callback()` lo traduce a una respuesta HTTP. */
export interface ControllerResult {
	status?: number
	message?: string
	data?: any
	cause?: any
	html?: string
	files?: string
	meta?: AnyDict
}
