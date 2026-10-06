import { Request, Response } from "express"

import ApiError from "@/core/errors/apiError"
import { Responses } from "./Responses"

interface CallbackProps {
	request: Request
	response: Response
	callback: (request: Request) => Promise<any>
}

/**
 * El wrapper central de la API.
 *
 * Ejecuta el controller, mide la duración, emite la línea de auditoría en
 * consola y traduce el `ControllerResult` a una respuesta HTTP con el shape
 * uniforme de `Responses`. Toda excepción no capturada termina en un 500
 * controlado: el proceso nunca se cae por un error de ruta.
 *
 * Que exista este único punto es lo que hace que los controllers puedan
 * ignorar Express por completo (ver contrato de capas del plan, §2.1).
 */

const resolveLogUsername = (request: Request): string => {
	const auth = request.auth
	return String(auth?.usuario || "-").trim() || "-"
}

const callback = async ({ request, response, callback: controller }: CallbackProps) => {
	const startedAt = Date.now()
	const method = request.method
	const path = request.originalUrl || request.url

	try {
		const result = await controller(request)
		const resp = new Responses({ ...result })
		const durationMs = Date.now() - startedAt

		const logLine = `[audit] ${new Date().toISOString()} ${method} ${path} -> ${resp.status} (${durationMs}ms) user=${resolveLogUsername(request)}`
		// Un controller puede responder 401/403/404 sin lanzar excepción; desde la
		// consola eso también es "algo que salió mal en la ruta", así que se
		// distingue por nivel en vez de perderlo entre los 200.
		if (resp.status >= 500) console.error(logLine)
		else if (resp.status >= 400) console.warn(logLine)
		else console.log(logLine)

		if (resp.files) {
			response.status(resp.status).sendFile(resp.getResponse() as string)
			return
		}
		response.status(resp.status).send(resp.getResponse())
	} catch (error) {
		const durationMs = Date.now() - startedAt
		const status = error instanceof ApiError ? error.statusCode : 500
		const mensaje = error instanceof Error ? error.message : String(error)

		console.error(
			`[audit] ${new Date().toISOString()} ${method} ${path} -> ${status} (${durationMs}ms) user=${resolveLogUsername(request)}`,
		)
		console.error("[api.error] la solicitud falló", {
			method,
			path,
			message: mensaje,
			name: error instanceof Error ? error.name : undefined,
			stack: error instanceof Error ? error.stack : undefined,
		})

		const resp = new Responses({
			status,
			name: error instanceof Error ? error.name : "Error",
			// Un ApiError trae un mensaje pensado para el usuario; cualquier otra
			// excepción es un fallo interno y su texto no se expone hacia afuera.
			message: error instanceof ApiError ? error.message : undefined,
		})
		response.status(resp.status).send(resp.getResponse())
	}
}

export default callback
