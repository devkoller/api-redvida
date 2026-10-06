import { NextFunction, Request, Response } from "express"

import { Responses, registrarAuditoria } from "@/core"
import { clientIp, userAgent } from "@/core/utils/helpers"

/**
 * Exige un permiso concreto.
 *
 * **Un intento denegado se audita.** Que alguien pida repetidamente un permiso
 * que no tiene es exactamente la señal que el oficial de privacidad necesita
 * ver, y sin registro esa señal no existe.
 *
 * El rol `admin` no se trata de forma especial aquí: sus permisos se resuelven
 * de la base como los de cualquier otro. Un atajo del tipo
 * `if (rol === "admin") return next()` haría que el catálogo de permisos dejara
 * de ser la única fuente de verdad.
 */
export const requirePermission =
	(...permisosRequeridos: string[]) =>
	(req: Request, res: Response, next: NextFunction): void => {
		const auth = req.auth

		if (!auth) {
			res
				.status(401)
				.send(
					new Responses({
						status: 401,
						message: "Es necesario iniciar sesión para realizar esta acción",
					}).getResponse(),
				)
			return
		}

		// Basta con uno de los permisos indicados: permite expresar
		// `requirePermission("donador:write", "admin:users")` sin anidar guardas.
		const autorizado = permisosRequeridos.some((permiso) => auth.permisos.includes(permiso))

		if (!autorizado) {
			void registrarAuditoria({
				usuario: auth,
				accion: "acceso_denegado",
				entidad: "permiso",
				entidadId: permisosRequeridos.join("|"),
				datosDespues: {
					requeridos: permisosRequeridos,
					roles: auth.roles,
					ruta: req.originalUrl,
				},
				ip: clientIp(req),
				userAgent: userAgent(req),
				ruta: req.originalUrl,
				metodoHttp: req.method,
			})

			console.warn("[rbac] acceso denegado", {
				usuario: auth.usuario,
				requeridos: permisosRequeridos,
				ruta: req.originalUrl,
			})

			res.status(403).send(
				new Responses({
					status: 403,
					message: "No cuenta con permisos para realizar esta acción",
					// Se dice QUÉ permiso falta, no quién lo tiene: ayuda a quien
					// opera a pedir el acceso correcto sin revelar el mapa de roles.
					cause: { permiso_requerido: permisosRequeridos },
				}).getResponse(),
			)
			return
		}

		next()
	}

export default requirePermission
