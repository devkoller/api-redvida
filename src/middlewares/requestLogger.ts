import { randomUUID } from "crypto"
import { NextFunction, Request, Response } from "express"

/**
 * Asigna un identificador a cada petición y lo devuelve en `X-Request-Id`.
 *
 * El log de acceso lo emite `callback()` con la duración y el estatus reales;
 * aquí solo se genera la correlación, para que una línea de `rv_auditoria`, una
 * de consola y lo que ve el frontend se puedan cruzar cuando algo falla.
 */
const requestLogger = (req: Request, res: Response, next: NextFunction) => {
	const entrante = req.headers["x-request-id"]
	req.requestId = typeof entrante === "string" && entrante.length <= 64 ? entrante : randomUUID()
	res.setHeader("X-Request-Id", req.requestId)
	next()
}

export default requestLogger
