import bcrypt from "bcryptjs"
import { createHash, randomBytes } from "crypto"
import jwt from "jsonwebtoken"
import { Op, QueryTypes, Transaction } from "sequelize"

import db, { sequelize } from "@/config/db/redvida"
import { environment } from "@/config/environment"
import mfaService, { ROLES_CON_MFA_OBLIGATORIO } from "./mfa.service"
import { registrarAuditoria } from "@/core"
import { AuthPayload } from "@/types/controller"

/**
 * Autenticación administrativa.
 *
 * Los **donadores no se autentican aquí** —ni en ningún lado—: se identifican
 * por OTP contra su correo. Esta capa es solo para el personal que opera el
 * registro.
 *
 * Decisiones que conviene conocer:
 *
 * - **El token de acceso vive poco y el refresh rota.** Cada uso del refresh
 *   emite uno nuevo e invalida el anterior. Si llega un refresh ya reemplazado
 *   es señal de robo del token, y se revoca **toda la cadena** de sesiones de
 *   ese usuario, no solo la que se presentó.
 * - **El refresh se guarda como SHA-256**, nunca en claro. Una filtración de
 *   `rv_usuario_sesion` no permite suplantar a nadie.
 * - **El login responde igual con usuario inexistente y con contraseña
 *   incorrecta**, y siempre gasta el mismo tiempo. Distinguirlos convertiría el
 *   endpoint en un enumerador de cuentas.
 */

const MAX_INTENTOS = 5
const MINUTOS_BLOQUEO = 15

/** Hash de un refresh token. Solo esto toca la base. */
const hashToken = (token: string): string =>
	createHash("sha256").update(token).digest("hex")

/**
 * Política de contraseña.
 *
 * Longitud mínima antes que composición: una frase larga resiste más que
 * `P@ssw0rd`. Se exige variedad además porque es lo que suelen pedir las
 * políticas institucionales, no porque aporte tanto como la longitud.
 */
export function validarPassword(password: string): string[] {
	const errores: string[] = []
	if (password.length < 12) errores.push("Debe tener al menos 12 caracteres")
	if (!/[a-z]/.test(password)) errores.push("Debe incluir al menos una minúscula")
	if (!/[A-Z]/.test(password)) errores.push("Debe incluir al menos una mayúscula")
	if (!/[0-9]/.test(password)) errores.push("Debe incluir al menos un número")
	if (!/[^A-Za-z0-9]/.test(password)) errores.push("Debe incluir al menos un símbolo")

	const comunes = ["password", "contrasena", "contraseña", "12345678", "redvida", "qwerty"]
	if (comunes.some((comun) => password.toLowerCase().includes(comun))) {
		errores.push("No debe contener palabras comunes o el nombre del sistema")
	}
	return errores
}

/**
 * Roles y permisos efectivos de un usuario.
 *
 * Los permisos salen de `vw_rv_permisos_efectivos`, la vista que resuelve
 * usuario → roles → permisos en el esquema. Ambas consultas van en SQL directo
 * y no por asociaciones de Sequelize: la vista ya aplica los filtros de
 * `activo` y borrado lógico en cada salto, y replicarlos con `include` sería
 * duplicar esa lógica en dos lugares.
 */
async function permisosDe(usuarioId: number): Promise<{ roles: string[]; permisos: string[] }> {
	const [roles, permisos] = await Promise.all([
		sequelize.query<{ clave: string }>(
			`SELECT r.clave
			   FROM rv_usuario_rol ur
			   JOIN rv_rol r ON r.id = ur.rol_id
			  WHERE ur.usuario_id = :usuarioId
			    AND ur.deletedAt IS NULL
			    AND r.deletedAt IS NULL
			    AND r.activo = 1`,
			{ type: QueryTypes.SELECT, replacements: { usuarioId } },
		),
		sequelize.query<{ permiso: string }>(
			`SELECT permiso FROM vw_rv_permisos_efectivos WHERE usuario_id = :usuarioId`,
			{ type: QueryTypes.SELECT, replacements: { usuarioId } },
		),
	])

	return {
		roles: roles.map((fila) => fila.clave),
		permisos: permisos.map((fila) => fila.permiso),
	}
}

/**
 * Vigencia del desafío de segundo factor.
 *
 * Corta a propósito: es el tiempo de sacar el teléfono y teclear seis dígitos.
 * Durante esa ventana existe un token que acredita haber superado la contraseña,
 * y cuanto menos viva, menos vale robarlo.
 */
const DESAFIO_MFA_VIGENCIA = "5m"

/** Audiencia propia del desafío: un token de MFA nunca debe pasar por uno de acceso. */
const AUDIENCIA_MFA = "redvida-mfa"

/**
 * Token intermedio entre la contraseña y el segundo factor.
 *
 * Lleva su propia `audience`, así que `verifyToken` —que exige la audiencia de
 * la API— lo rechaza. Sin esa separación, el token que solo acredita «supo la
 * contraseña» serviría para llamar a cualquier endpoint, y el segundo factor
 * sería decorativo.
 */
function firmarDesafioMfa(usuarioId: number): string {
	return jwt.sign({ sub: String(usuarioId), proposito: "mfa" }, environment.auth.secret, {
		expiresIn: DESAFIO_MFA_VIGENCIA,
		issuer: environment.auth.issuer,
		audience: AUDIENCIA_MFA,
	})
}

/** Valida el desafío y devuelve el id del usuario. Lanza si no es válido. */
export function verificarDesafioMfa(token: string): number {
	const payload = jwt.verify(token, environment.auth.secret, {
		issuer: environment.auth.issuer,
		audience: AUDIENCIA_MFA,
	}) as jwt.JwtPayload

	if (payload.proposito !== "mfa") throw new Error("Invalid MFA challenge")
	return Number(payload.sub)
}

function firmarAcceso(usuario: {
	id: number
	usuario: string
	nombre: string
	email: string
	roles: string[]
	permisos: string[]
}): string {
	return jwt.sign(
		{
			sub: String(usuario.id),
			usuario: usuario.usuario,
			nombre: usuario.nombre,
			email: usuario.email,
			roles: usuario.roles,
			permisos: usuario.permisos,
		},
		environment.auth.secret,
		{
			expiresIn: environment.auth.expiresIn as never,
			issuer: environment.auth.issuer,
			audience: environment.auth.audience,
		},
	)
}

class AuthService {
	constructor() {
		this.login = this.login.bind(this)
		this.refrescar = this.refrescar.bind(this)
		this.cerrarSesion = this.cerrarSesion.bind(this)
		this.cambiarPassword = this.cambiarPassword.bind(this)
		this.perfil = this.perfil.bind(this)
	}

	async login(entrada: {
		usuario: string
		password: string
		ip?: string | null
		userAgent?: string | null
	}) {
		const identificador = entrada.usuario.trim().toLowerCase()

		// `scope("conCredenciales")` descarta el defaultScope que oculta el hash.
		const usuario = await db.RV_USUARIO.scope("conCredenciales").findOne({
			where: {
				[Op.or]: [{ usuario: identificador }, { email: identificador }],
			},
		})

		// Se compara contra un hash falso cuando el usuario no existe, para que
		// el tiempo de respuesta no delate si la cuenta existe.
		if (!usuario) {
			await bcrypt.compare(entrada.password, "$2a$12$invalidinvalidinvalidinvalidinvalidinvalidinvalidinv")
			throw new Error("Invalid credentials")
		}

		if (usuario.bloqueado_hasta && usuario.bloqueado_hasta > new Date()) {
			throw new Error(`Account locked:${usuario.bloqueado_hasta.toISOString()}`)
		}

		if (!usuario.activo) throw new Error("Account disabled")

		const coincide = await bcrypt.compare(entrada.password, usuario.password_hash)

		if (!coincide) {
			const intentos = usuario.intentos_fallidos + 1
			const bloquear = intentos >= MAX_INTENTOS

			await db.RV_USUARIO.update(
				{
					intentos_fallidos: intentos,
					bloqueado_hasta: bloquear
						? new Date(Date.now() + MINUTOS_BLOQUEO * 60 * 1000)
						: null,
				},
				{ where: { id: usuario.id } },
			)

			await registrarAuditoria({
				usuarioId: usuario.id,
				usuarioNombre: usuario.nombre,
				accion: bloquear ? "bloqueo_por_intentos" : "login_fallido",
				entidad: "rv_usuario",
				entidadId: usuario.id,
				datosDespues: { intentos },
				ip: entrada.ip,
				userAgent: entrada.userAgent,
			})

			if (bloquear) {
				throw new Error(
					`Account locked:${new Date(Date.now() + MINUTOS_BLOQUEO * 60 * 1000).toISOString()}`,
				)
			}
			throw new Error("Invalid credentials")
		}

		const { roles, permisos } = await permisosDe(usuario.id)

		// Contraseña correcta. Los intentos fallidos se limpian aquí y no al
		// final: si el segundo factor interrumpe el flujo, el contador ya no
		// debe seguir contando: la contraseña sí era la buena.
		await db.RV_USUARIO.update(
			{ intentos_fallidos: 0, bloqueado_hasta: null },
			{ where: { id: usuario.id } },
		)

		const mfaObligatorio = roles.some((rol) => ROLES_CON_MFA_OBLIGATORIO.includes(rol))

		if (usuario.mfa_habilitado || mfaObligatorio) {
			await registrarAuditoria({
				usuarioId: usuario.id,
				usuarioNombre: usuario.nombre,
				accion: usuario.mfa_habilitado ? "login_mfa_pendiente" : "login_mfa_enrolamiento",
				entidad: "rv_usuario",
				entidadId: usuario.id,
				ip: entrada.ip,
				userAgent: entrada.userAgent,
			})

			return {
				mfa_requerido: true,
				/** FALSE cuando el rol lo exige pero la persona aún no se ha enrolado. */
				mfa_enrolado: usuario.mfa_habilitado,
				mfa_token: firmarDesafioMfa(usuario.id),
				expira_en: DESAFIO_MFA_VIGENCIA,
			} as const
		}

		return this.emitirSesion({ usuario, roles, permisos, ip: entrada.ip, userAgent: entrada.userAgent })
	}

	/**
	 * Emite la sesión propiamente dicha.
	 *
	 * Separado del login porque ahora hay dos caminos que desembocan aquí: el
	 * directo y el que pasa por el segundo factor. Tener un solo lugar donde se
	 * crean tokens evita que uno de los dos caminos olvide, por ejemplo,
	 * registrar la sesión o auditar la entrada.
	 */
	private async emitirSesion(entrada: {
		usuario: InstanceType<typeof db.RV_USUARIO>
		roles: string[]
		permisos: string[]
		ip?: string | null
		userAgent?: string | null
		usoRespaldoMfa?: boolean
	}) {
		const { usuario, roles, permisos } = entrada

		const refresh = randomBytes(48).toString("base64url")
		const expiraRefresh = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000)

		await sequelize.transaction(async (transaction: Transaction) => {
			await db.RV_USUARIO.update(
				{ intentos_fallidos: 0, bloqueado_hasta: null, ultimo_acceso: new Date() },
				{ where: { id: usuario.id }, transaction },
			)

			await db.RV_USUARIO_SESION.create(
				{
					usuario_id: usuario.id,
					refresh_token_hash: hashToken(refresh),
					expira_en: expiraRefresh,
					ip: entrada.ip ?? null,
					user_agent: entrada.userAgent ?? null,
				},
				{ transaction },
			)
		})

		await registrarAuditoria({
			usuarioId: usuario.id,
			usuarioNombre: usuario.nombre,
			accion: "login",
			entidad: "rv_usuario",
			entidadId: usuario.id,
			datosDespues: usuario.mfa_habilitado
				? { mfa: entrada.usoRespaldoMfa ? "codigo_respaldo" : "totp" }
				: undefined,
			ip: entrada.ip,
			userAgent: entrada.userAgent,
		})

		return {
			access_token: firmarAcceso({
				id: usuario.id,
				usuario: usuario.usuario,
				nombre: usuario.nombre,
				email: usuario.email,
				roles,
				permisos,
			}),
			refresh_token: refresh,
			expira_en: environment.auth.expiresIn,
			usuario: {
				id: usuario.id,
				usuario: usuario.usuario,
				nombre: usuario.nombre,
				email: usuario.email,
				roles,
				permisos,
				debe_cambiar_password: usuario.debe_cambiar_password,
			},
		}
	}

	/**
	 * Completa el inicio de sesión con el segundo factor.
	 *
	 * Solo llega aquí quien ya demostró la contraseña: el `mfa_token` lo
	 * acredita. Un código correcto sin ese token no sirve de nada, que es lo que
	 * hace del MFA un *segundo* factor y no un factor alternativo.
	 */
	async verificarMfa(entrada: {
		mfaToken: string
		codigo: string
		ip?: string | null
		userAgent?: string | null
	}) {
		let usuarioId: number
		try {
			usuarioId = verificarDesafioMfa(entrada.mfaToken)
		} catch {
			throw new Error("Invalid MFA challenge")
		}

		const usuario = await db.RV_USUARIO.scope("conCredenciales").findByPk(usuarioId)
		if (!usuario) throw new Error("Invalid credentials")
		if (!usuario.activo) throw new Error("Account disabled")

		const resultado = await mfaService.verificar(usuarioId, entrada.codigo, { ip: entrada.ip })

		if (!resultado.valido) {
			await registrarAuditoria({
				usuarioId,
				usuarioNombre: usuario.nombre,
				accion: "mfa_fallido",
				entidad: "rv_usuario",
				entidadId: usuarioId,
				ip: entrada.ip,
				userAgent: entrada.userAgent,
			})
			throw new Error("Invalid code")
		}

		const { roles, permisos } = await permisosDe(usuarioId)

		return {
			...(await this.emitirSesion({
				usuario,
				roles,
				permisos,
				ip: entrada.ip,
				userAgent: entrada.userAgent,
				usoRespaldoMfa: resultado.usoRespaldo,
			})),
			// Se avisa al frontend para que muestre la advertencia: agotar los
			// códigos sin tener el teléfono a mano deja a la persona fuera.
			mfa_uso_respaldo: resultado.usoRespaldo,
			mfa_respaldos_restantes: resultado.respaldosRestantes,
		}
	}

	/**
	 * Rota el refresh token.
	 *
	 * Si el token presentado ya fue reemplazado, se asume robo y se revoca toda
	 * la cadena: el atacante y la persona legítima quedan fuera, y la persona
	 * legítima vuelve a entrar con su contraseña. Es preferible una molestia a
	 * una sesión suplantada.
	 */
	async refrescar(entrada: { refreshToken: string; ip?: string | null }) {
		const hash = hashToken(entrada.refreshToken)

		const sesion = await db.RV_USUARIO_SESION.findOne({ where: { refresh_token_hash: hash } })
		if (!sesion) throw new Error("Invalid refresh token")

		if (sesion.revocada) {
			// Reutilización de un token ya rotado.
			await db.RV_USUARIO_SESION.update(
				{ revocada: true, revocada_en: new Date() },
				{ where: { usuario_id: sesion.usuario_id, revocada: false } },
			)
			await registrarAuditoria({
				usuarioId: sesion.usuario_id,
				accion: "refresh_reutilizado",
				entidad: "rv_usuario_sesion",
				entidadId: sesion.id,
				datosDespues: { motivo: "Token ya rotado; se revocaron todas las sesiones" },
				ip: entrada.ip,
			})
			throw new Error("Refresh token reused")
		}

		if (sesion.expira_en < new Date()) throw new Error("Refresh token expired")

		const usuario = await db.RV_USUARIO.findByPk(sesion.usuario_id, { raw: true })
		if (!usuario || !usuario.activo) throw new Error("Account disabled")

		const { roles, permisos } = await permisosDe(usuario.id)
		const nuevoRefresh = randomBytes(48).toString("base64url")

		const nuevaSesion = await sequelize.transaction(async (transaction: Transaction) => {
			const creada = await db.RV_USUARIO_SESION.create(
				{
					usuario_id: usuario.id,
					refresh_token_hash: hashToken(nuevoRefresh),
					expira_en: sesion.expira_en,
					ip: entrada.ip ?? null,
					user_agent: sesion.user_agent,
				},
				{ transaction },
			)

			await db.RV_USUARIO_SESION.update(
				{ revocada: true, revocada_en: new Date(), reemplazada_por: creada.id },
				{ where: { id: sesion.id }, transaction },
			)

			return creada
		})

		return {
			access_token: firmarAcceso({
				id: usuario.id,
				usuario: usuario.usuario,
				nombre: usuario.nombre,
				email: usuario.email,
				roles,
				permisos,
			}),
			refresh_token: nuevoRefresh,
			expira_en: environment.auth.expiresIn,
			sesion_id: String(nuevaSesion.id),
		}
	}

	async cerrarSesion(refreshToken: string) {
		const hash = hashToken(refreshToken)
		await db.RV_USUARIO_SESION.update(
			{ revocada: true, revocada_en: new Date() },
			{ where: { refresh_token_hash: hash, revocada: false } },
		)
		return { cerrada: true }
	}

	async cambiarPassword(entrada: {
		usuarioId: number
		passwordActual: string
		passwordNueva: string
		ip?: string | null
	}) {
		const usuario = await db.RV_USUARIO.scope("conCredenciales").findByPk(entrada.usuarioId)
		if (!usuario) throw new Error("Usuario not found")

		const coincide = await bcrypt.compare(entrada.passwordActual, usuario.password_hash)
		if (!coincide) throw new Error("Invalid credentials")

		const errores = validarPassword(entrada.passwordNueva)
		if (errores.length > 0) {
			throw Object.assign(new Error("Weak password"), { errores })
		}

		if (await bcrypt.compare(entrada.passwordNueva, usuario.password_hash)) {
			throw new Error("Password unchanged")
		}

		const hash = await bcrypt.hash(entrada.passwordNueva, environment.auth.bcryptRounds)

		await sequelize.transaction(async (transaction: Transaction) => {
			await db.RV_USUARIO.update(
				{ password_hash: hash, debe_cambiar_password: false },
				{ where: { id: entrada.usuarioId }, transaction },
			)
			// Cambiar la contraseña cierra todas las sesiones: si el motivo del
			// cambio es una sospecha de compromiso, dejar sesiones vivas lo
			// volvería inútil.
			await db.RV_USUARIO_SESION.update(
				{ revocada: true, revocada_en: new Date() },
				{ where: { usuario_id: entrada.usuarioId, revocada: false }, transaction },
			)
		})

		await registrarAuditoria({
			usuarioId: entrada.usuarioId,
			usuarioNombre: usuario.nombre,
			accion: "cambiar_password",
			entidad: "rv_usuario",
			entidadId: entrada.usuarioId,
			ip: entrada.ip,
		})

		return { actualizada: true }
	}

	/** Perfil y permisos efectivos del usuario en sesión. */
	async perfil(usuarioId: number): Promise<AuthPayload & { debe_cambiar_password: boolean }> {
		const usuario = await db.RV_USUARIO.findByPk(usuarioId, { raw: true })
		if (!usuario) throw new Error("Usuario not found")

		const { roles, permisos } = await permisosDe(usuarioId)

		return {
			id: usuario.id,
			usuario: usuario.usuario,
			nombre: usuario.nombre,
			email: usuario.email,
			roles,
			permisos,
			debe_cambiar_password: usuario.debe_cambiar_password,
		}
	}
}

export default new AuthService()
export { hashToken }
