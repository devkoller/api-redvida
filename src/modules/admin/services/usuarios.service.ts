import { randomBytes } from "node:crypto"

import bcrypt from "bcryptjs"
import { Op, QueryTypes } from "sequelize"

import db, { sequelize } from "@/config/db/redvida"
import { environment } from "@/config/environment"
import { registrarAuditoria } from "@/core"

/**
 * Gestión de usuarios administrativos (RV-10).
 *
 * Los donadores NO pasan por aquí: son personas registradas por OTP, sin
 * contraseña ni rol. Esto es solo para el personal que opera el panel.
 *
 * El modelo de permisos de RedVida es puramente por ROL (no hay una tabla de
 * excepciones por usuario): "otorgar o quitar un permiso" a una persona es, en
 * la práctica, cambiarle los roles o cambiar los permisos del rol — ver
 * `roles.service.ts`. Aquí solo se administra la identidad y qué roles tiene.
 */

const RE_USUARIO = /^[a-z0-9._-]{3,50}$/
const RE_EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/

export interface Actor {
	id: number
	nombre?: string | null
	ip?: string | null
}

export interface FiltrosUsuarios {
	page: number
	limit: number
	busqueda?: string | null
	rol?: string | null
	activo?: boolean | null
}

interface RolBasico {
	clave: string
	nombre: string
}

/**
 * Contraseña temporal de un solo uso.
 *
 * Se muestra exactamente una vez a quien crea la cuenta o restablece el
 * acceso — igual que los códigos de respaldo de MFA (`mfa.service.ts`) — y la
 * cuenta nace con `debe_cambiar_password: true`, así que nadie se queda
 * operando con ella. 18 bytes en base64url: suficiente entropía para un valor
 * que se reemplaza de inmediato.
 */
const generarPasswordTemporal = (): string => randomBytes(18).toString("base64url")

/** Roles vigentes de un usuario, en una sola consulta reutilizable. */
async function rolesDe(usuarioIds: number[]): Promise<Map<number, RolBasico[]>> {
	if (usuarioIds.length === 0) return new Map()

	const filas = await sequelize.query<{ usuario_id: number; clave: string; nombre: string }>(
		`SELECT ur.usuario_id, r.clave, r.nombre
		   FROM rv_usuario_rol ur
		   JOIN rv_rol r ON r.id = ur.rol_id AND r.deletedAt IS NULL
		  WHERE ur.usuario_id IN (:ids) AND ur.deletedAt IS NULL
		  ORDER BY r.nombre`,
		{ type: QueryTypes.SELECT, replacements: { ids: usuarioIds } },
	)

	const mapa = new Map<number, RolBasico[]>()
	for (const fila of filas) {
		const lista = mapa.get(fila.usuario_id) ?? []
		lista.push({ clave: fila.clave, nombre: fila.nombre })
		mapa.set(fila.usuario_id, lista)
	}
	return mapa
}

class UsuariosService {
	constructor() {
		this.listar = this.listar.bind(this)
		this.detalle = this.detalle.bind(this)
		this.crear = this.crear.bind(this)
		this.actualizar = this.actualizar.bind(this)
		this.actualizarRoles = this.actualizarRoles.bind(this)
		this.restablecerPassword = this.restablecerPassword.bind(this)
		this.eliminar = this.eliminar.bind(this)
	}

	/**
	 * Listado paginado. El filtro por rol se aplica en memoria: el padrón de
	 * cuentas administrativas es de decenas, no de miles, y evita un JOIN
	 * distinto por cada combinación de filtros.
	 */
	async listar(filtros: FiltrosUsuarios) {
		const where: Record<string, unknown> = {}
		if (filtros.activo !== null && filtros.activo !== undefined) where.activo = filtros.activo
		if (filtros.busqueda) {
			const termino = `%${filtros.busqueda.trim()}%`
			where[Op.or as unknown as string] = [
				{ usuario: { [Op.like]: termino } },
				{ email: { [Op.like]: termino } },
				{ nombre: { [Op.like]: termino } },
			]
		}

		const { rows, count } = await db.RV_USUARIO.findAndCountAll({
			where,
			order: [["nombre", "ASC"]],
			limit: filtros.rol ? undefined : filtros.limit,
			offset: filtros.rol ? undefined : (filtros.page - 1) * filtros.limit,
			raw: true,
		})

		const rolesPorUsuario = await rolesDe(rows.map((fila) => fila.id))
		let usuarios = rows.map((fila) => ({ ...fila, roles: rolesPorUsuario.get(fila.id) ?? [] }))

		if (filtros.rol) {
			// El filtro por rol exige traer primero TODOS los roles de cada fila
			// (arriba) para poder filtrar por clave; por eso este camino no pagina
			// en SQL y lo hace después, sobre el conjunto ya filtrado.
			usuarios = usuarios.filter((fila) => fila.roles.some((rol) => rol.clave === filtros.rol))
			const total = usuarios.length
			const inicio = (filtros.page - 1) * filtros.limit
			return { usuarios: usuarios.slice(inicio, inicio + filtros.limit), total }
		}

		return { usuarios, total: count }
	}

	async detalle(id: number) {
		const usuario = await db.RV_USUARIO.findByPk(id, { raw: true })
		if (!usuario) throw new Error("User not found")

		const [roles, permisos, sesionesActivas] = await Promise.all([
			rolesDe([id]).then((mapa) => mapa.get(id) ?? []),
			sequelize.query<{ permiso: string }>(
				`SELECT DISTINCT permiso FROM vw_rv_permisos_efectivos WHERE usuario_id = :id ORDER BY permiso`,
				{ type: QueryTypes.SELECT, replacements: { id } },
			),
			db.RV_USUARIO_SESION.count({ where: { usuario_id: id, revocada: false } }),
		])

		return {
			usuario,
			roles,
			permisos: permisos.map((fila) => fila.permiso),
			sesiones_activas: sesionesActivas,
		}
	}

	/**
	 * Alta de una cuenta administrativa.
	 *
	 * La contraseña la genera el sistema, no quien crea la cuenta: así nunca
	 * queda una contraseña elegida por un tercero circulando por chat o correo,
	 * y `debe_cambiar_password` obliga a reemplazarla en el primer acceso.
	 */
	async crear(
		datos: { usuario: string; email: string; nombre: string; roles: string[] },
		actor: Actor,
	) {
		const usuario = datos.usuario.trim().toLowerCase()
		const email = datos.email.trim().toLowerCase()
		const nombre = datos.nombre.trim()

		if (!RE_USUARIO.test(usuario)) throw new Error("Invalid username")
		if (!RE_EMAIL.test(email)) throw new Error("Invalid email")
		if (nombre.length < 3) throw new Error("Invalid name")

		const clavesRoles = [...new Set(datos.roles)]
		const roles = clavesRoles.length
			? await db.RV_ROL.findAll({ where: { clave: clavesRoles, activo: true }, raw: true })
			: []
		if (roles.length !== clavesRoles.length) throw new Error("Invalid role")

		// Unicidad explícita antes de insertar: el índice único filtrado de la
		// base es la garantía real, pero comprobar aquí permite decir CUÁL de los
		// dos campos está repetido en vez de un error de constraint genérico.
		const [porUsuario, porEmail] = await Promise.all([
			db.RV_USUARIO.findOne({ where: { usuario }, attributes: ["id"], raw: true }),
			db.RV_USUARIO.findOne({ where: { email }, attributes: ["id"], raw: true }),
		])
		if (porUsuario) throw new Error("Username already registered")
		if (porEmail) throw new Error("Email already registered")

		const passwordTemporal = generarPasswordTemporal()
		const hash = await bcrypt.hash(passwordTemporal, environment.auth.bcryptRounds)

		const creado = await sequelize.transaction(async (transaction) => {
			const nuevo = await db.RV_USUARIO.create(
				{ usuario, email, nombre, password_hash: hash, debe_cambiar_password: true },
				{ transaction },
			)
			if (roles.length) {
				await db.RV_USUARIO_ROL.bulkCreate(
					roles.map((rol) => ({ usuario_id: nuevo.id, rol_id: rol.id, asignado_por: actor.id })),
					{ transaction },
				)
			}
			return nuevo
		})

		await registrarAuditoria({
			usuarioId: actor.id,
			usuarioNombre: actor.nombre,
			accion: "usuario_creado",
			entidad: "rv_usuario",
			entidadId: creado.id,
			datosDespues: { usuario, email, nombre, roles: roles.map((rol) => rol.clave) },
			ip: actor.ip,
		})

		return {
			id: creado.id,
			usuario,
			email,
			nombre,
			roles: roles.map((rol) => rol.clave),
			// Única vez que esta contraseña existe en claro. Después solo queda su hash.
			password_temporal: passwordTemporal,
			advertencia: "Comunique esta contraseña por un canal seguro. No se volverá a mostrar.",
		}
	}

	/** Datos propios (nombre, correo, activo). Los roles se cambian aparte, en `actualizarRoles`. */
	async actualizar(
		id: number,
		cambios: { nombre?: string; email?: string; activo?: boolean },
		actor: Actor,
	) {
		// Nadie se desactiva a sí mismo desde este panel: es la manera más directa
		// de quedarse fuera del sistema sin que nadie más pueda revertirlo desde
		// aquí (necesitaría acceso directo a la base).
		if (id === actor.id && cambios.activo === false) throw new Error("Cannot deactivate self")

		const usuario = await db.RV_USUARIO.findByPk(id)
		if (!usuario) throw new Error("User not found")

		const antes = { nombre: usuario.nombre, email: usuario.email, activo: usuario.activo }
		const cambiosAplicados: Record<string, unknown> = {}

		if (cambios.nombre !== undefined) {
			const nombre = cambios.nombre.trim()
			if (nombre.length < 3) throw new Error("Invalid name")
			cambiosAplicados.nombre = nombre
		}

		if (cambios.email !== undefined) {
			const email = cambios.email.trim().toLowerCase()
			if (!RE_EMAIL.test(email)) throw new Error("Invalid email")
			if (email !== usuario.email) {
				const enUso = await db.RV_USUARIO.findOne({
					where: { email, id: { [Op.ne]: id } },
					attributes: ["id"],
					raw: true,
				})
				if (enUso) throw new Error("Email already registered")
			}
			cambiosAplicados.email = email
		}

		if (cambios.activo !== undefined) cambiosAplicados.activo = cambios.activo

		if (Object.keys(cambiosAplicados).length === 0) return usuario.get({ plain: true })

		await usuario.update(cambiosAplicados)

		await registrarAuditoria({
			usuarioId: actor.id,
			usuarioNombre: actor.nombre,
			accion: "usuario_actualizado",
			entidad: "rv_usuario",
			entidadId: id,
			datosAntes: antes,
			datosDespues: cambiosAplicados,
			ip: actor.ip,
		})

		return usuario.get({ plain: true })
	}

	/**
	 * Reemplaza el conjunto de roles de un usuario (agrega y quita en una sola
	 * operación, no una llamada por rol).
	 *
	 * Nadie edita sus propios roles desde aquí: podría quitarse `admin:users` y
	 * quedar sin forma de revertirlo sin entrar a la base directamente. Que otra
	 * persona con el mismo permiso haga el cambio dejas un registro de quién
	 * autorizó qué, que es justo lo que un cambio de privilegios exige poder
	 * mostrar.
	 */
	async actualizarRoles(id: number, clavesRoles: string[], actor: Actor) {
		if (id === actor.id) throw new Error("Cannot edit own roles")

		const usuario = await db.RV_USUARIO.findByPk(id, { attributes: ["id"], raw: true })
		if (!usuario) throw new Error("User not found")

		const unicas = [...new Set(clavesRoles)]
		const roles = unicas.length
			? await db.RV_ROL.findAll({ where: { clave: unicas, activo: true }, raw: true })
			: []
		if (roles.length !== unicas.length) throw new Error("Invalid role")

		const actuales = await db.RV_USUARIO_ROL.findAll({ where: { usuario_id: id }, raw: true })
		const idsActuales = new Set(actuales.map((fila) => fila.rol_id))
		const idsNuevos = new Set(roles.map((rol) => rol.id))

		const aQuitar = actuales.filter((fila) => !idsNuevos.has(fila.rol_id)).map((fila) => fila.id)
		const aAgregar = roles.filter((rol) => !idsActuales.has(rol.id))

		await sequelize.transaction(async (transaction) => {
			if (aQuitar.length) await db.RV_USUARIO_ROL.destroy({ where: { id: aQuitar }, transaction })
			if (aAgregar.length) {
				await db.RV_USUARIO_ROL.bulkCreate(
					aAgregar.map((rol) => ({ usuario_id: id, rol_id: rol.id, asignado_por: actor.id })),
					{ transaction },
				)
			}
		})

		await registrarAuditoria({
			usuarioId: actor.id,
			usuarioNombre: actor.nombre,
			accion: "usuario_roles_actualizados",
			entidad: "rv_usuario",
			entidadId: id,
			datosAntes: { roles: actuales.map((fila) => fila.rol_id) },
			datosDespues: { roles: roles.map((rol) => rol.clave) },
			ip: actor.ip,
		})

		return { roles: roles.map((rol) => rol.clave) }
	}

	/**
	 * Restablece la contraseña de otra persona y revoca sus sesiones vivas.
	 *
	 * Es la vía para cuando alguien perdió el acceso o se sospecha que su
	 * cuenta está comprometida. Revocar las sesiones no es opcional: resetear
	 * la contraseña y dejar una sesión abierta no cierra nada.
	 */
	async restablecerPassword(id: number, actor: Actor) {
		if (id === actor.id) throw new Error("Cannot reset own password here")

		const usuario = await db.RV_USUARIO.findByPk(id)
		if (!usuario) throw new Error("User not found")

		const passwordTemporal = generarPasswordTemporal()
		const hash = await bcrypt.hash(passwordTemporal, environment.auth.bcryptRounds)

		await sequelize.transaction(async (transaction) => {
			await usuario.update(
				{
					password_hash: hash,
					debe_cambiar_password: true,
					intentos_fallidos: 0,
					bloqueado_hasta: null,
				},
				{ transaction },
			)
			await db.RV_USUARIO_SESION.update(
				{ revocada: true, revocada_en: new Date() },
				{ where: { usuario_id: id, revocada: false }, transaction },
			)
		})

		await registrarAuditoria({
			usuarioId: actor.id,
			usuarioNombre: actor.nombre,
			accion: "usuario_password_restablecida",
			entidad: "rv_usuario",
			entidadId: id,
			ip: actor.ip,
		})

		return {
			password_temporal: passwordTemporal,
			advertencia: "Comunique esta contraseña por un canal seguro. No se volverá a mostrar.",
		}
	}

	/**
	 * Baja lógica. No borra nada físico: `rv_usuario` es `paranoid`.
	 *
	 * También se sueltan sus asignaciones de rol (`rv_usuario_rol`): sin esto
	 * quedarían vivas apuntando a una cuenta dada de baja, y un rol seguiría
	 * marcado "en uso" —bloqueando su eliminación en `roles.service.ts`— por
	 * una persona que ya no está.
	 */
	async eliminar(id: number, actor: Actor) {
		if (id === actor.id) throw new Error("Cannot delete self")

		const usuario = await db.RV_USUARIO.findByPk(id)
		if (!usuario) throw new Error("User not found")

		await sequelize.transaction(async (transaction) => {
			await usuario.destroy({ transaction })
			await db.RV_USUARIO_ROL.destroy({ where: { usuario_id: id }, transaction })
			await db.RV_USUARIO_SESION.update(
				{ revocada: true, revocada_en: new Date() },
				{ where: { usuario_id: id, revocada: false }, transaction },
			)
		})

		await registrarAuditoria({
			usuarioId: actor.id,
			usuarioNombre: actor.nombre,
			accion: "usuario_eliminado",
			entidad: "rv_usuario",
			entidadId: id,
			datosAntes: { usuario: usuario.usuario, email: usuario.email, nombre: usuario.nombre },
			ip: actor.ip,
		})

		return { eliminado: true }
	}
}

export default new UsuariosService()
