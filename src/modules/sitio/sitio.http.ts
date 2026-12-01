import type { Request } from "express"
import type { z } from "zod/v3"

import { SitioError } from "./sitio.errors"
import type { Usuario } from "./sitio.types"

/** El usuario autenticado (lo deja `verifyToken` en `req.auth`). */
export function usuario(req: Request): Usuario {
	const a = req.auth
	if (!a?.id || !a.usuario) throw new SitioError("Es necesario iniciar sesión.", 401)
	return { sub: String(a.id), username: a.usuario, displayName: a.nombre, permissionCodes: a.permisos ?? [] }
}

/** Errores de zod como `{ campo: mensaje }` para que el formulario los pinte en su lugar. */
export function erroresPorCampo(error: z.ZodError): Record<string, string> {
	const salida: Record<string, string> = {}
	for (const issue of error.issues) {
		const campo = issue.path.join(".") || "_"
		if (!salida[campo]) salida[campo] = issue.message
	}
	return salida
}

/** Valida el body con zod; 400 con `cause: { campo: mensaje }` si no pasa. */
export function cuerpo<S extends z.ZodTypeAny>(req: Request, schema: S): z.output<S> {
	const r = schema.safeParse(req.body ?? {})
	if (!r.success) throw new SitioError("Revisa los datos marcados.", 400, erroresPorCampo(r.error))
	return r.data
}
