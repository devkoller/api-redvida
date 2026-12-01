import type { Request } from "express"
import type { Transaction } from "sequelize"

import { registrarAuditoria } from "@/core"
import { clientIp, userAgent } from "@/core/utils/helpers"
import type { Usuario } from "./sitio.types"

/**
 * Bitácora de las operaciones sensibles del constructor en `rv_auditoria`, la
 * bitácora única de RedVida. La de publicación con motivo vive además en
 * `rv_sitio_publicacion`, dentro de la misma transacción.
 *
 * `registrarAuditoria` no participa de la transacción de la operación (escribe
 * por su cuenta y nunca lanza), así que se llama tal cual: en el peor caso
 * queda un evento de bitácora de una operación que luego se deshizo, nunca al
 * revés.
 */
export type AccionAuditoria =
	| "SITIO_CONFIGURAR"
	| "PAGINA_PUBLICAR"
	| "PAGINA_DESPUBLICAR"
	| "PAGINA_ELIMINAR"
	| "ARCHIVO_ELIMINAR"

export async function auditar(
	req: Request,
	u: Usuario,
	accion: AccionAuditoria,
	meta: Record<string, unknown>,
	_transaction?: Transaction,
): Promise<void> {
	await registrarAuditoria({
		usuario: req.auth ?? null,
		accion: `sitio.${accion.toLowerCase()}`,
		entidad: accion.startsWith("ARCHIVO") ? "sitio_archivo" : accion.startsWith("PAGINA") ? "sitio_pagina" : "sitio",
		entidadId: String(meta.paginaId ?? meta.archivoId ?? meta.sitioId ?? ""),
		datosDespues: { ...meta, por: u.username },
		ip: clientIp(req),
		userAgent: userAgent(req),
		ruta: req.originalUrl,
		metodoHttp: req.method,
	})
}
