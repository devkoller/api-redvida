import { NextFunction, Request, Response } from "express"

type AsyncController = (
	req: Request,
	res: Response,
	next: NextFunction,
) => Promise<unknown>

/**
 * Envuelve un handler asíncrono para que un rechazo de promesa llegue al
 * manejador de errores de Express en vez de quedar como unhandled rejection.
 */
const asyncHandler =
	(fn: AsyncController) => (req: Request, res: Response, next: NextFunction) => {
		Promise.resolve(fn(req, res, next)).catch(next)
	}

export default asyncHandler
