interface ResponsesProps {
	name?: string
	message?: string
	status?: number
	data?: any
	cause?: any
	files?: string
	html?: string
	meta?: Record<string, any>
}

/** Etiqueta HTTP canónica. Se envía tal cual en `label`. */
const CODE_LABEL: Record<number, string> = {
	200: "OK",
	201: "Created",
	202: "Accepted",
	204: "No Content",
	301: "Moved Permanently",
	302: "Found",
	304: "Not Modified",
	400: "Bad Request",
	401: "Unauthorized",
	403: "Forbidden",
	404: "Not Found",
	405: "Method Not Allowed",
	408: "Request Timeout",
	409: "Conflict",
	410: "Gone",
	413: "Payload Too Large",
	415: "Unsupported Media Type",
	422: "Unprocessable Entity",
	429: "Too Many Requests",
	500: "Internal Server Error",
	501: "Not Implemented",
	502: "Bad Gateway",
	503: "Service Unavailable",
	504: "Gateway Timeout",
}

/**
 * Mensaje por omisión cuando el controller no manda uno. En español: es lo que
 * termina viendo la persona usuaria del registro público.
 */
const CODE_MESSAGE: Record<number, string> = {
	200: "",
	201: "Recurso creado correctamente",
	202: "La solicitud fue aceptada y se está procesando",
	204: "Sin contenido",
	400: "La solicitud contiene datos inválidos",
	401: "Es necesario iniciar sesión para realizar esta acción",
	403: "No cuenta con permisos para realizar esta acción",
	404: "El recurso solicitado no existe",
	405: "Método no permitido para esta ruta",
	408: "La solicitud tardó demasiado",
	409: "El recurso ya existe o entra en conflicto con uno existente",
	410: "El recurso ya no está disponible",
	413: "El archivo excede el tamaño máximo permitido",
	415: "Tipo de archivo no admitido",
	422: "No fue posible procesar los datos enviados",
	429: "Demasiadas solicitudes. Intente de nuevo más tarde",
	500: "Ocurrió un error interno al procesar la solicitud",
	501: "Esta funcionalidad aún no está disponible",
	502: "Error de comunicación con un servicio dependiente",
	503: "El servicio no está disponible temporalmente",
	504: "Tiempo de espera agotado",
}

/**
 * Normaliza toda respuesta de la API a un mismo shape:
 * `{ label, message, status, data, cause, name, meta }`.
 *
 * Que el contrato sea uno solo es lo que permite al frontend tener un único
 * `fetchApi` y un único manejo de error.
 */
export class Responses {
	name: string
	message: string
	status: number
	data: any
	cause: any
	files: string | null
	html: string | null
	meta: Record<string, any> | null

	constructor({ name, message, status, data, cause, files, html, meta }: ResponsesProps) {
		this.name = name || ""
		this.message = message || ""
		this.status = status || 200
		this.data = data ?? null
		this.cause = cause ?? null
		this.files = files || null
		this.html = html || null
		this.meta = meta || null

		this.getResponse = this.getResponse.bind(this)
	}

	getResponse() {
		// Una caída de conexión a la base no es un 500 del negocio: es un timeout
		// contra un servicio dependiente, y el frontend debe poder reintentar.
		if (this.name === "SequelizeConnectionError" || this.name === "SequelizeConnectionRefusedError") {
			this.status = 503
		}

		if (this.files) return this.files
		if (this.html) return this.html

		return {
			label: CODE_LABEL[this.status] || "Unknown",
			message: this.message || CODE_MESSAGE[this.status] || "",
			status: this.status,
			data: this.data,
			cause: this.cause,
			name: this.name,
			...(this.meta ? { meta: this.meta } : {}),
		}
	}
}

export default Responses
