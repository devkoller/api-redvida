import { AuthPayload } from "@/types/controller"

/**
 * Bitácora de auditoría (`rv_auditoria`).
 *
 * La tabla es inmutable por trigger de base de datos: solo admite INSERT.
 * Esta utilidad es el único punto por el que la aplicación escribe en ella.
 *
 * `usuario_nombre` se guarda desnormalizado a propósito: si el usuario se borra
 * lógicamente, la bitácora debe seguir siendo legible sin depender del JOIN.
 *
 * Nunca lanza. Un fallo al auditar se reporta por consola pero no puede
 * tumbar la operación de negocio que lo originó — perder la operación sería
 * peor que perder una línea de bitácora, y el fallo queda visible en el log.
 */

export interface AuditEvent {
	usuario?: AuthPayload | null
	usuarioId?: number | null
	usuarioNombre?: string | null
	accion: string
	entidad: string
	entidadId?: string | number | null
	datosAntes?: unknown
	datosDespues?: unknown
	ip?: string | null
	userAgent?: string | null
	ruta?: string | null
	metodoHttp?: string | null
}

/** Campos que nunca deben quedar registrados en claro en la bitácora. */
const CAMPOS_SENSIBLES = new Set([
	"password",
	"password_hash",
	"passwordHash",
	"otp",
	"otp_hash",
	"otpHash",
	"token",
	"refresh_token",
	"refreshToken",
	"refresh_token_hash",
	"mfa_secret",
	"mfaSecret",
	"mfa_codigos_respaldo",
	"authorization",
	"curp",
])

/** Reemplaza valores sensibles por un marcador antes de persistir. */
export function redactar(valor: unknown): unknown {
	if (valor === null || valor === undefined) return valor
	if (Array.isArray(valor)) return valor.map(redactar)
	if (typeof valor !== "object") return valor

	const salida: Record<string, unknown> = {}
	for (const [clave, contenido] of Object.entries(valor as Record<string, unknown>)) {
		salida[clave] = CAMPOS_SENSIBLES.has(clave) ? "[redactado]" : redactar(contenido)
	}
	return salida
}

export async function registrarAuditoria(evento: AuditEvent): Promise<void> {
	try {
		// Import diferido: `core/` no debe depender de `config/db` en tiempo de
		// carga, o cualquier import del núcleo abriría una conexión.
		const { default: db } = await import("@/config/db/redvida")

		await db.RV_AUDITORIA.create({
			usuario_id: evento.usuarioId ?? evento.usuario?.id ?? null,
			usuario_nombre: evento.usuarioNombre ?? evento.usuario?.nombre ?? evento.usuario?.usuario ?? null,
			accion: evento.accion,
			entidad: evento.entidad,
			entidad_id: evento.entidadId != null ? String(evento.entidadId) : null,
			datos_antes: (redactar(evento.datosAntes) as object) ?? null,
			datos_despues: (redactar(evento.datosDespues) as object) ?? null,
			ip: evento.ip ?? null,
			user_agent: evento.userAgent ?? null,
			ruta: evento.ruta ?? null,
			metodo_http: evento.metodoHttp ?? null,
		})
	} catch (error) {
		console.error("[audit.error] no se pudo registrar en rv_auditoria", {
			accion: evento.accion,
			entidad: evento.entidad,
			entidadId: evento.entidadId,
			error: error instanceof Error ? error.message : error,
		})
	}
}

export default registrarAuditoria
