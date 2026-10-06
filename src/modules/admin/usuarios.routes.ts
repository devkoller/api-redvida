import { Router } from "express"

import { badRequest, callback, clientIp, conflict, created, notFound, ok, parsePagination } from "@/core"
import { requirePermission, verifyToken } from "@/middlewares"
import usuariosService from "./services/usuarios.service"

const router = Router()

/**
 * Gestión de usuarios administrativos (RV-10).
 *
 * Todo bajo `admin:users`, el mismo permiso que el catálogo sembrado en
 * `migrations/011_seeds.sql` ya describía como "Administrar usuarios y
 * roles" — hasta ahora sin ningún endpoint que lo usara.
 */

const aBooleano = (valor: unknown): boolean | null => {
	if (valor === "true") return true
	if (valor === "false") return false
	return null
}

const aRoles = (valor: unknown): string[] =>
	Array.isArray(valor) ? valor.map(String).filter(Boolean) : []

router.get("/usuarios", verifyToken, requirePermission("admin:users"), (request, response) =>
	callback({
		request,
		response,
		callback: async (req) => {
			const { page, limit } = parsePagination(req.query)
			const { usuarios, total } = await usuariosService.listar({
				page,
				limit,
				busqueda: (req.query.busqueda as string) || null,
				rol: (req.query.rol as string) || null,
				activo: aBooleano(req.query.activo),
			})
			return ok(usuarios, { page, limit, total, paginas: Math.ceil(total / limit) })
		},
	}),
)

router.get("/usuarios/:id", verifyToken, requirePermission("admin:users"), (request, response) =>
	callback({
		request,
		response,
		callback: async (req) => {
			try {
				return ok(await usuariosService.detalle(Number(req.params.id)))
			} catch (error) {
				if (error instanceof Error && error.message === "User not found") {
					return notFound("No existe ese usuario")
				}
				throw error
			}
		},
	}),
)

router.post("/usuarios", verifyToken, requirePermission("admin:users"), (request, response) =>
	callback({
		request,
		response,
		callback: async (req) => {
			const { usuario, email, nombre } = req.body ?? {}
			if (!usuario || !email || !nombre) {
				return badRequest("Usuario, correo electrónico y nombre son obligatorios")
			}

			try {
				const resultado = await usuariosService.crear(
					{
						usuario: String(usuario),
						email: String(email),
						nombre: String(nombre),
						roles: aRoles(req.body?.roles),
					},
					{ id: req.auth!.id, nombre: req.auth!.nombre, ip: clientIp(req) },
				)
				return created(resultado)
			} catch (error) {
				const mensaje = error instanceof Error ? error.message : ""
				switch (mensaje) {
					case "Invalid username":
						return badRequest(
							"El usuario debe tener entre 3 y 50 caracteres: minúsculas, números, puntos, guiones o guion bajo",
						)
					case "Invalid email":
						return badRequest("El correo electrónico no es válido")
					case "Invalid name":
						return badRequest("El nombre debe tener al menos 3 caracteres")
					case "Invalid role":
						return badRequest("Alguno de los roles indicados no existe o está desactivado")
					case "Username already registered":
						return conflict("Ya existe un usuario con ese nombre de usuario")
					case "Email already registered":
						return conflict("Ya existe un usuario con ese correo electrónico")
					default:
						throw error
				}
			}
		},
	}),
)

router.patch("/usuarios/:id", verifyToken, requirePermission("admin:users"), (request, response) =>
	callback({
		request,
		response,
		callback: async (req) => {
			const { nombre, email, activo } = req.body ?? {}
			try {
				const resultado = await usuariosService.actualizar(
					Number(req.params.id),
					{
						nombre: nombre !== undefined ? String(nombre) : undefined,
						email: email !== undefined ? String(email) : undefined,
						activo: typeof activo === "boolean" ? activo : undefined,
					},
					{ id: req.auth!.id, nombre: req.auth!.nombre, ip: clientIp(req) },
				)
				return ok(resultado)
			} catch (error) {
				const mensaje = error instanceof Error ? error.message : ""
				switch (mensaje) {
					case "User not found":
						return notFound("No existe ese usuario")
					case "Cannot deactivate self":
						return badRequest("No puede desactivar su propia cuenta")
					case "Invalid email":
						return badRequest("El correo electrónico no es válido")
					case "Invalid name":
						return badRequest("El nombre debe tener al menos 3 caracteres")
					case "Email already registered":
						return conflict("Ya existe un usuario con ese correo electrónico")
					default:
						throw error
				}
			}
		},
	}),
)

router.put("/usuarios/:id/roles", verifyToken, requirePermission("admin:users"), (request, response) =>
	callback({
		request,
		response,
		callback: async (req) => {
			try {
				const resultado = await usuariosService.actualizarRoles(
					Number(req.params.id),
					aRoles(req.body?.roles),
					{ id: req.auth!.id, nombre: req.auth!.nombre, ip: clientIp(req) },
				)
				return ok(resultado)
			} catch (error) {
				const mensaje = error instanceof Error ? error.message : ""
				switch (mensaje) {
					case "User not found":
						return notFound("No existe ese usuario")
					case "Cannot edit own roles":
						return badRequest("No puede cambiar sus propios roles. Pida a otra persona con este permiso que lo haga")
					case "Invalid role":
						return badRequest("Alguno de los roles indicados no existe o está desactivado")
					default:
						throw error
				}
			}
		},
	}),
)

router.post(
	"/usuarios/:id/restablecer-password",
	verifyToken,
	requirePermission("admin:users"),
	(request, response) =>
		callback({
			request,
			response,
			callback: async (req) => {
				try {
					return ok(
						await usuariosService.restablecerPassword(Number(req.params.id), {
							id: req.auth!.id,
							nombre: req.auth!.nombre,
							ip: clientIp(req),
						}),
					)
				} catch (error) {
					const mensaje = error instanceof Error ? error.message : ""
					switch (mensaje) {
						case "User not found":
							return notFound("No existe ese usuario")
						case "Cannot reset own password here":
							return badRequest("Para cambiar su propia contraseña use \"Mi cuenta y seguridad\"")
						default:
							throw error
					}
				}
			},
		}),
)

router.delete("/usuarios/:id", verifyToken, requirePermission("admin:users"), (request, response) =>
	callback({
		request,
		response,
		callback: async (req) => {
			try {
				return ok(
					await usuariosService.eliminar(Number(req.params.id), {
						id: req.auth!.id,
						nombre: req.auth!.nombre,
						ip: clientIp(req),
					}),
				)
			} catch (error) {
				const mensaje = error instanceof Error ? error.message : ""
				switch (mensaje) {
					case "User not found":
						return notFound("No existe ese usuario")
					case "Cannot delete self":
						return badRequest("No puede eliminar su propia cuenta")
					default:
						throw error
				}
			}
		},
	}),
)

export default router
