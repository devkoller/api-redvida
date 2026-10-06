import { Router } from "express"

import { badRequest, callback, clientIp, conflict, notFound, ok } from "@/core"
import { requirePermission, verifyToken } from "@/middlewares"
import rolesService from "./services/roles.service"

const router = Router()

/**
 * Gestión de roles y del catálogo de permisos (RV-10). Ver el porqué del
 * diseño en `services/roles.service.ts`.
 */

router.get("/roles", verifyToken, requirePermission("admin:users"), (request, response) =>
	callback({ request, response, callback: async () => ok(await rolesService.listar()) }),
)

router.get("/permisos", verifyToken, requirePermission("admin:users"), (request, response) =>
	callback({ request, response, callback: async () => ok(await rolesService.catalogoPermisos()) }),
)

router.get("/roles/:id", verifyToken, requirePermission("admin:users"), (request, response) =>
	callback({
		request,
		response,
		callback: async (req) => {
			try {
				return ok(await rolesService.detalle(Number(req.params.id)))
			} catch (error) {
				if (error instanceof Error && error.message === "Role not found") {
					return notFound("No existe ese rol")
				}
				throw error
			}
		},
	}),
)

router.post("/roles", verifyToken, requirePermission("admin:users"), (request, response) =>
	callback({
		request,
		response,
		callback: async (req) => {
			const { clave, nombre } = req.body ?? {}
			if (!clave || !nombre) return badRequest("La clave y el nombre del rol son obligatorios")

			try {
				const resultado = await rolesService.crear(
					{ clave: String(clave), nombre: String(nombre), descripcion: req.body?.descripcion ?? null },
					{ id: req.auth!.id, nombre: req.auth!.nombre, ip: clientIp(req) },
				)
				return ok(resultado)
			} catch (error) {
				const mensaje = error instanceof Error ? error.message : ""
				switch (mensaje) {
					case "Invalid clave":
						return badRequest(
							"La clave debe empezar con una letra minúscula y usar solo minúsculas, números y guion bajo",
						)
					case "Invalid name":
						return badRequest("El nombre debe tener al menos 3 caracteres")
					case "Role already exists":
						return conflict("Ya existe un rol con esa clave")
					default:
						throw error
				}
			}
		},
	}),
)

router.patch("/roles/:id", verifyToken, requirePermission("admin:users"), (request, response) =>
	callback({
		request,
		response,
		callback: async (req) => {
			const { nombre, descripcion, activo } = req.body ?? {}
			try {
				const resultado = await rolesService.actualizar(
					Number(req.params.id),
					{
						nombre: nombre !== undefined ? String(nombre) : undefined,
						descripcion: descripcion !== undefined ? descripcion : undefined,
						activo: typeof activo === "boolean" ? activo : undefined,
					},
					{ id: req.auth!.id, nombre: req.auth!.nombre, ip: clientIp(req) },
				)
				return ok(resultado)
			} catch (error) {
				const mensaje = error instanceof Error ? error.message : ""
				switch (mensaje) {
					case "Role not found":
						return notFound("No existe ese rol")
					case "Invalid name":
						return badRequest("El nombre debe tener al menos 3 caracteres")
					case "Cannot deactivate system role":
						return badRequest(
							"Un rol de sistema no se puede desactivar entero. Quítele permisos en vez de apagarlo",
						)
					default:
						throw error
				}
			}
		},
	}),
)

router.put("/roles/:id/permisos", verifyToken, requirePermission("admin:users"), (request, response) =>
	callback({
		request,
		response,
		callback: async (req) => {
			const permisos = Array.isArray(req.body?.permisos) ? req.body.permisos.map(String) : []
			try {
				return ok(
					await rolesService.actualizarPermisos(Number(req.params.id), permisos, {
						id: req.auth!.id,
						nombre: req.auth!.nombre,
						ip: clientIp(req),
					}),
				)
			} catch (error) {
				const mensaje = error instanceof Error ? error.message : ""
				switch (mensaje) {
					case "Role not found":
						return notFound("No existe ese rol")
					case "Invalid permission":
						return badRequest("Alguno de los permisos indicados no existe en el catálogo")
					default:
						throw error
				}
			}
		},
	}),
)

router.delete("/roles/:id", verifyToken, requirePermission("admin:users"), (request, response) =>
	callback({
		request,
		response,
		callback: async (req) => {
			try {
				return ok(
					await rolesService.eliminar(Number(req.params.id), {
						id: req.auth!.id,
						nombre: req.auth!.nombre,
						ip: clientIp(req),
					}),
				)
			} catch (error) {
				const mensaje = error instanceof Error ? error.message : ""
				switch (mensaje) {
					case "Role not found":
						return notFound("No existe ese rol")
					case "Cannot delete system role":
						return badRequest("Los roles de sistema no se pueden eliminar")
					case "Role in use":
						return conflict("Este rol sigue asignado a una o más personas: reasígnelas antes de eliminarlo")
					default:
						throw error
				}
			}
		},
	}),
)

export default router
