/**
 * Error de negocio con código HTTP asociado.
 *
 * Convención del plan: los *services* lanzan `Error` con mensajes técnicos
 * estables en inglés (`"Donador not found"`) y el *controller* los traduce a
 * código HTTP y mensaje en español. `ApiError` es para cuando el service ya
 * sabe el código correcto y no vale la pena el mapeo intermedio.
 */
class ApiError extends Error {
	public statusCode: number
	// `override` porque ES2022 ya define `Error.cause`; aquí solo se estrecha
	// su uso al contexto del error de negocio.
	public override cause?: unknown

	constructor(message: string, statusCode = 400, cause?: unknown) {
		super(message)
		this.statusCode = statusCode
		this.cause = cause
		this.name = "ApiError"

		if (Error.captureStackTrace) {
			Error.captureStackTrace(this, ApiError)
		}
	}
}

export default ApiError
