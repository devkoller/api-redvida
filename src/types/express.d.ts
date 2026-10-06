import { AuthPayload } from "./controller"

declare global {
	namespace Express {
		interface Request {
			/** Lo llena `verifyToken`. Ausente en las rutas públicas. */
			auth?: AuthPayload | null
			/** Lo llena `verifyDonador`: sesión del portal del donador (no es un usuario del panel). */
			donador?: { id: number } | null
			/** Identificador de la petición, para correlacionar logs y auditoría. */
			requestId?: string
		}
	}
}

export {}
