import type { Request, Response } from "express"

/** Error con status HTTP y un mensaje que la pantalla puede mostrar tal cual. */
export class SitioError extends Error {
	constructor(
		message: string,
		public status: number = 400,
		/** Detalle estructurado opcional (p. ej. errores de validación por bloque). */
		public detalle?: unknown,
	) {
		super(message)
	}
}

const ETIQUETAS: Record<number, string> = {
	400: "Bad Request",
	401: "Unauthorized",
	403: "Forbidden",
	404: "Not Found",
	409: "Conflict",
	413: "Payload Too Large",
	415: "Unsupported Media Type",
	422: "Unprocessable Entity",
	503: "Service Unavailable",
}

/**
 * Respuesta con el shape uniforme de RedVida (`{ label, message, status, data,
 * cause }`), que es lo que desenvuelve `fetchApi` en el webapp. El detalle de
 * validación viaja en `cause`.
 */
export function responder(res: Response, status: number, data: unknown, message = "", cause: unknown = null): void {
	res.status(status).send({
		label: status < 400 ? "OK" : (ETIQUETAS[status] ?? "Error"),
		message,
		status,
		data,
		cause,
		name: "",
	})
}

/**
 * Envuelve un handler async: los SitioError salen con su status y mensaje;
 * cualquier otra cosa es un 500 con mensaje genérico (el detalle va al log).
 */
export function rutaAsync(handler: (req: Request, res: Response) => Promise<void>) {
	return (req: Request, res: Response) => {
		const inicio = Date.now()
		handler(req, res)
			.then(() => {
				const linea = `[audit] ${new Date().toISOString()} ${req.method} ${req.originalUrl} -> ${res.statusCode} (${Date.now() - inicio}ms) user=${req.auth?.usuario ?? "-"}`
				if (res.statusCode >= 400) console.warn(linea)
				else console.log(linea)
			})
			.catch((error: unknown) => {
				if (error instanceof SitioError) {
					console.warn(
						`[audit] ${new Date().toISOString()} ${req.method} ${req.originalUrl} -> ${error.status} user=${req.auth?.usuario ?? "-"} (${error.message})`,
					)
					if (!res.headersSent) responder(res, error.status, null, error.message, error.detalle ?? null)
					return
				}
				console.error("[sitio] error no controlado", error)
				if (!res.headersSent) responder(res, 500, null, "No pudimos completar la operación. Intenta de nuevo.")
			})
	}
}

/** Entero positivo de un parámetro de ruta; 400 si no lo es. */
export function idDeRuta(valor: unknown, nombre = "id"): number {
	const n = Number(valor)
	if (!Number.isInteger(n) || n <= 0) throw new SitioError(`El ${nombre} no es válido.`, 400)
	return n
}
