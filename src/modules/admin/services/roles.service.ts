import { QueryTypes } from "sequelize"

import db, { sequelize } from "@/config/db/redvida"
import { registrarAuditoria } from "@/core"

/**
 * Gestión de roles y del catálogo de permisos (RV-10).
 *
 * El catálogo de permisos (`rv_permiso`) NO se edita desde aquí: cada clave
 * corresponde a un `requirePermission("...")` concreto en el código, así que
 * inventar una desde el panel no protegería ninguna ruta. Lo que sí se
 * administra es **qué roles tienen cada permiso** (`rv_rol_permiso`) y **qué
 * roles tiene cada usuario** (ver `usuarios.service.ts`) — eso es lo que en la
 * práctica significa "otorgar" o "quitar" un permiso en un sistema RBAC puro
 * como este, sin excepciones por usuario.
 */

const RE_CLAVE = /^[a-z][a-z0-9_]{1,49}$/

export interface Actor {
	id: number
	nombre?: string | null
	ip?: string | null
}

class RolesService {
	constructor() {
		this.listar = this.listar.bind(this)
		this.catalogoPermisos = this.catalogoPermisos.bind(this)
		this.detalle = this.detalle.bind(this)
		this.crear = this.crear.bind(this)
		this.actualizar = this.actualizar.bind(this)
		this.actualizarPermisos = this.actualizarPermisos.bind(this)
		this.eliminar = this.eliminar.bind(this)
	}

	/** Roles con cuántos usuarios y cuántos permisos tiene cada uno, para la lista del panel. */
	async listar() {
		const [roles, conteoUsuarios, conteoPermisos] = await Promise.all([
			db.RV_ROL.findAll({ order: [["nombre", "ASC"]], raw: true }),
			sequelize.query<{ rol_id: number; total: number }>(
				`SELECT rol_id, COUNT(*) AS total FROM rv_usuario_rol WHERE deletedAt IS NULL GROUP BY rol_id`,
				{ type: QueryTypes.SELECT },
			),
			sequelize.query<{ rol_id: number; total: number }>(
				`SELECT rol_id, COUNT(*) AS total FROM rv_rol_permiso WHERE deletedAt IS NULL GROUP BY rol_id`,
				{ type: QueryTypes.SELECT },
			),
		])

		const usuariosPorRol = new Map(conteoUsuarios.map((fila) => [fila.rol_id, fila.total]))
		const permisosPorRol = new Map(conteoPermisos.map((fila) => [fila.rol_id, fila.total]))

		return roles.map((rol) => ({
			...rol,
			total_usuarios: usuariosPorRol.get(rol.id) ?? 0,
			total_permisos: permisosPorRol.get(rol.id) ?? 0,
		}))
	}

	/** Catálogo completo de permisos (fijo, definido en código). Sirve para armar el selector de casillas. */
	async catalogoPermisos() {
		return db.RV_PERMISO.findAll({
			order: [
				["modulo", "ASC"],
				["accion", "ASC"],
			],
			raw: true,
		})
	}

	async detalle(id: number) {
		const rol = await db.RV_ROL.findByPk(id, { raw: true })
		if (!rol) throw new Error("Role not found")

		const [permisos, totalUsuarios] = await Promise.all([
			sequelize.query<{ clave: string }>(
				`SELECT p.clave
				   FROM rv_rol_permiso rp
				   JOIN rv_permiso p ON p.id = rp.permiso_id AND p.deletedAt IS NULL
				  WHERE rp.rol_id = :id AND rp.deletedAt IS NULL
				  ORDER BY p.clave`,
				{ type: QueryTypes.SELECT, replacements: { id } },
			),
			db.RV_USUARIO_ROL.count({ where: { rol_id: id } }),
		])

		// `total_usuarios` viaja aquí también (no solo en `listar()`): la pantalla
		// de detalle es la que decide si el botón de eliminar se puede habilitar.
		return { rol: { ...rol, total_usuarios: totalUsuarios }, permisos: permisos.map((fila) => fila.clave) }
	}

	/** Roles nuevos nacen sin permisos y `es_sistema = false`: siempre se pueden borrar si no están en uso. */
	async crear(datos: { clave: string; nombre: string; descripcion?: string | null }, actor: Actor) {
		const clave = datos.clave.trim().toLowerCase()
		const nombre = datos.nombre.trim()

		if (!RE_CLAVE.test(clave)) throw new Error("Invalid clave")
		if (nombre.length < 3) throw new Error("Invalid name")

		const existente = await db.RV_ROL.findOne({ where: { clave }, attributes: ["id"], raw: true })
		if (existente) throw new Error("Role already exists")

		const creado = await db.RV_ROL.create({
			clave,
			nombre,
			descripcion: datos.descripcion?.trim() || null,
			es_sistema: false,
		})

		await registrarAuditoria({
			usuarioId: actor.id,
			usuarioNombre: actor.nombre,
			accion: "rol_creado",
			entidad: "rv_rol",
			entidadId: creado.id,
			datosDespues: { clave, nombre },
			ip: actor.ip,
		})

		return creado.get({ plain: true })
	}

	/**
	 * Nombre, descripción y estado. La `clave` es inmutable una vez creada: la
	 * lee el código (`ROLES_CON_MFA_OBLIGATORIO`, la semilla, los scripts de
	 * carga) por su valor exacto, así que cambiarla en silencio rompería esas
	 * referencias sin que nada lo avise en tiempo de compilación.
	 */
	async actualizar(
		id: number,
		cambios: { nombre?: string; descripcion?: string | null; activo?: boolean },
		actor: Actor,
	) {
		const rol = await db.RV_ROL.findByPk(id)
		if (!rol) throw new Error("Role not found")

		const antes = { nombre: rol.nombre, descripcion: rol.descripcion, activo: rol.activo }
		const cambiosAplicados: Record<string, unknown> = {}

		if (cambios.nombre !== undefined) {
			const nombre = cambios.nombre.trim()
			if (nombre.length < 3) throw new Error("Invalid name")
			cambiosAplicados.nombre = nombre
		}

		if (cambios.descripcion !== undefined) {
			cambiosAplicados.descripcion = cambios.descripcion?.trim() || null
		}

		if (cambios.activo !== undefined) {
			// Un rol de sistema desactivado dejaría sin permisos a todo su personal
			// de la noche a la mañana. Si hay que replegarlo, se hace quitándole
			// permisos uno a uno (con `actualizarPermisos`), no apagándolo entero.
			if (rol.es_sistema && cambios.activo === false) throw new Error("Cannot deactivate system role")
			cambiosAplicados.activo = cambios.activo
		}

		if (Object.keys(cambiosAplicados).length === 0) return rol.get({ plain: true })

		await rol.update(cambiosAplicados)

		await registrarAuditoria({
			usuarioId: actor.id,
			usuarioNombre: actor.nombre,
			accion: "rol_actualizado",
			entidad: "rv_rol",
			entidadId: id,
			datosAntes: antes,
			datosDespues: cambiosAplicados,
			ip: actor.ip,
		})

		return rol.get({ plain: true })
	}

	/**
	 * Reemplaza el conjunto de permisos de un rol (agrega y quita en una sola
	 * operación). Se permite en roles de sistema a propósito: es exactamente lo
	 * que se pidió poder hacer ("otorgar y quitar permisos"), y lo que protege a
	 * esos seis roles es `es_sistema` frente al BORRADO, no frente a que
	 * cambien sus permisos.
	 */
	async actualizarPermisos(id: number, clavesPermisos: string[], actor: Actor) {
		const rol = await db.RV_ROL.findByPk(id, { attributes: ["id"], raw: true })
		if (!rol) throw new Error("Role not found")

		const unicas = [...new Set(clavesPermisos)]
		const permisos = unicas.length
			? await db.RV_PERMISO.findAll({ where: { clave: unicas }, raw: true })
			: []
		if (permisos.length !== unicas.length) throw new Error("Invalid permission")

		const actuales = await db.RV_ROL_PERMISO.findAll({ where: { rol_id: id }, raw: true })
		const idsActuales = new Set(actuales.map((fila) => fila.permiso_id))
		const idsNuevos = new Set(permisos.map((permiso) => permiso.id))

		const aQuitar = actuales.filter((fila) => !idsNuevos.has(fila.permiso_id)).map((fila) => fila.id)
		const aAgregar = permisos.filter((permiso) => !idsActuales.has(permiso.id))

		await sequelize.transaction(async (transaction) => {
			if (aQuitar.length) await db.RV_ROL_PERMISO.destroy({ where: { id: aQuitar }, transaction })
			if (aAgregar.length) {
				await db.RV_ROL_PERMISO.bulkCreate(
					aAgregar.map((permiso) => ({ rol_id: id, permiso_id: permiso.id })),
					{ transaction },
				)
			}
		})

		await registrarAuditoria({
			usuarioId: actor.id,
			usuarioNombre: actor.nombre,
			accion: "rol_permisos_actualizados",
			entidad: "rv_rol",
			entidadId: id,
			datosAntes: { permisos: actuales.map((fila) => fila.permiso_id) },
			datosDespues: { permisos: permisos.map((permiso) => permiso.clave) },
			ip: actor.ip,
		})

		return { permisos: permisos.map((permiso) => permiso.clave) }
	}

	/** Baja lógica. Bloqueada para roles de sistema y para roles todavía asignados a alguien. */
	async eliminar(id: number, actor: Actor) {
		const rol = await db.RV_ROL.findByPk(id)
		if (!rol) throw new Error("Role not found")
		if (rol.es_sistema) throw new Error("Cannot delete system role")

		const enUso = await db.RV_USUARIO_ROL.count({ where: { rol_id: id } })
		if (enUso > 0) throw new Error("Role in use")

		await rol.destroy()

		await registrarAuditoria({
			usuarioId: actor.id,
			usuarioNombre: actor.nombre,
			accion: "rol_eliminado",
			entidad: "rv_rol",
			entidadId: id,
			datosAntes: { clave: rol.clave, nombre: rol.nombre },
			ip: actor.ip,
		})

		return { eliminado: true }
	}
}

export default new RolesService()
