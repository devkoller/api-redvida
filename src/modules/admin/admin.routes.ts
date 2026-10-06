import { Router } from "express"

import { environment } from "@/config/environment"
import { badRequest, callback, created, forbidden, notFound, ok, parsePagination, registrarAuditoria, clientIp } from "@/core"
import { Responses } from "@/core"
import adminService from "./services/admin.service"
import auditoriaService from "./services/auditoria.service"
import { requirePermission, verifyToken } from "@/middlewares"

const router = Router()

/**
 * Panel administrativo.
 *
 * Todas las rutas exigen sesión y su permiso (`donador:read`,
 * `donador:write`). **Este módulo sí accede a datos personales**: es el padrón
 * que opera el equipo, a diferencia del motor de compatibilidad.
 */

const aBooleano = (valor: unknown): boolean | null => {
	if (valor === "true") return true
	if (valor === "false") return false
	return null
}

const aNumero = (valor: unknown): number | null => {
	const numero = Number(valor)
	return Number.isFinite(numero) ? numero : null
}

router.get("/dashboard", verifyToken, requirePermission("dashboard:read", "donador:read"), (request, response) =>
	callback({ request, response, callback: async () => ok(await adminService.dashboard()) }),
)

router.get("/donadores", verifyToken, requirePermission("donador:read"), (request, response) =>
	callback({
		request,
		response,
		callback: async (req) => {
			const { page, limit } = parsePagination(req.query)
			const { donadores, total } = await adminService.listarDonadores({
				page,
				limit,
				busqueda: (req.query.busqueda as string) ?? null,
				estatus: (req.query.estatus as string) ?? null,
				estadoId: aNumero(req.query.estado_id),
				edadMin: aNumero(req.query.edad_min),
				edadMax: aNumero(req.query.edad_max),
				conTipificacion: aBooleano(req.query.con_tipificacion),
			})
			return ok(donadores, { page, limit, total, paginas: Math.ceil(total / limit) })
		},
	}),
)

router.get("/donadores/:codigo", verifyToken, requirePermission("donador:read"), (request, response) =>
	callback({
		request,
		response,
		callback: async (req) => {
			try {
				return ok(await adminService.detalleDonador(String(req.params.codigo)))
			} catch (error) {
				if (error instanceof Error && error.message === "Donador not found") {
					return notFound("No existe un donador con ese código de registro")
				}
				throw error
			}
		},
	}),
)

/** Suspender, dar de baja o reactivar. El motivo es obligatorio. */
router.patch("/donadores/:codigo/estatus", verifyToken, requirePermission("donador:write"), (request, response) =>
	callback({
		request,
		response,
		callback: async (req) => {
			const estatus = req.body?.estatus
			if (!["disponible", "suspendido", "baja"].includes(estatus)) {
				return badRequest("El estatus debe ser 'disponible', 'suspendido' o 'baja'")
			}

			try {
				const resultado = await adminService.cambiarEstatus({
					codigoRegistro: String(req.params.codigo),
					estatus,
					motivo: String(req.body?.motivo || ""),
					usuarioId: req.auth?.id ?? null,
				})

				await registrarAuditoria({
					usuario: req.auth,
					accion: "cambiar_estatus_donador",
					entidad: "rv_donador",
					entidadId: resultado.codigo_registro,
					datosAntes: { estatus: resultado.estatus_anterior },
					datosDespues: { estatus: resultado.estatus, motivo: req.body?.motivo },
					ip: clientIp(req),
					ruta: req.originalUrl,
					metodoHttp: req.method,
				})

				return created(resultado)
			} catch (error) {
				const mensaje = error instanceof Error ? error.message : ""
				if (mensaje === "Motivo required") {
					return badRequest("Debe indicar el motivo del cambio de estatus")
				}
				if (mensaje === "Donador not found") {
					return notFound("No existe un donador con ese código de registro")
				}
				throw error
			}
		},
	}),
)

/**
 * Eliminar un donador. Herramienta de pruebas: exige `donador:delete` y está
 * apagada en producción salvo PERMITIR_ELIMINAR_DONADORES=true.
 */
router.delete("/donadores/:codigo", verifyToken, requirePermission("donador:delete"), (request, response) =>
	callback({
		request,
		response,
		callback: async (req) => {
			if (!environment.permitirEliminarDonadores) {
				return forbidden("La eliminación de donadores está deshabilitada en este entorno")
			}

			try {
				const resultado = await adminService.eliminarDonador(String(req.params.codigo))

				await registrarAuditoria({
					usuario: req.auth,
					accion: "eliminar_donador",
					entidad: "rv_donador",
					entidadId: resultado.codigo_registro,
					datosAntes: { estatus: resultado.estatus_anterior },
					ip: clientIp(req),
					ruta: req.originalUrl,
					metodoHttp: req.method,
				})

				return ok(resultado)
			} catch (error) {
				if (error instanceof Error && error.message === "Donador not found") {
					return notFound("No existe un donador con ese código de registro")
				}
				throw error
			}
		},
	}),
)

// ---------------------------------------------------------------------------
// Visor de auditoría (RV-8.5)
// ---------------------------------------------------------------------------
// `admin:audit` es un permiso aparte de `donador:read` a propósito: quien
// revisa la bitácora está vigilando el trabajo del resto del equipo, y esa es
// una facultad distinta de operar el padrón. Solo la tienen `admin` y
// `oficial_privacidad`.

router.get("/auditoria", verifyToken, requirePermission("admin:audit"), (request, response) =>
	callback({
		request,
		response,
		callback: async (req) =>
			ok(
				await auditoriaService.listar({
					usuarioId: aNumero(req.query.usuario_id) ?? undefined,
					accion: (req.query.accion as string) || undefined,
					entidad: (req.query.entidad as string) || undefined,
					entidadId: (req.query.entidad_id as string) || undefined,
					desde: (req.query.desde as string) || undefined,
					hasta: (req.query.hasta as string) || undefined,
					texto: (req.query.texto as string) || undefined,
					pagina: aNumero(req.query.pagina) ?? 1,
					porPagina: aNumero(req.query.por_pagina) ?? 50,
				}),
			),
	}),
)

/** Valores existentes en la bitácora, para los filtros del visor. */
router.get("/auditoria/facetas", verifyToken, requirePermission("admin:audit"), (request, response) =>
	callback({
		request,
		response,
		callback: async () => ok(await auditoriaService.facetas()),
	}),
)

/**
 * Exportación a CSV.
 *
 * No pasa por `callback()` porque devuelve un archivo, no el sobre JSON de la
 * API. La descarga se audita a mano: llevarse la bitácora entera es
 * precisamente el tipo de operación que debe quedar registrada.
 */
router.get("/auditoria/exportar", verifyToken, requirePermission("admin:audit"), async (req, res) => {
	try {
		const filtros = {
			usuarioId: aNumero(req.query.usuario_id) ?? undefined,
			accion: (req.query.accion as string) || undefined,
			entidad: (req.query.entidad as string) || undefined,
			desde: (req.query.desde as string) || undefined,
			hasta: (req.query.hasta as string) || undefined,
			texto: (req.query.texto as string) || undefined,
		}

		const { csv, filas, truncado, tope } = await auditoriaService.exportar(filtros)

		await registrarAuditoria({
			usuario: req.auth,
			accion: "auditoria_exportada",
			entidad: "rv_auditoria",
			datosDespues: { filas, truncado, filtros },
			ip: clientIp(req),
			ruta: req.originalUrl.split("?")[0],
			metodoHttp: req.method,
		})

		const nombre = `auditoria-${new Date().toISOString().slice(0, 10)}.csv`
		res.setHeader("Content-Type", "text/csv; charset=utf-8")
		res.setHeader("Content-Disposition", `attachment; filename="${nombre}"`)
		if (truncado) res.setHeader("X-Export-Truncado", String(tope))
		// BOM: sin él Excel abre el CSV en Latin-1 y destroza los acentos.
		res.send(`﻿${csv}`)
	} catch (error) {
		console.error("[auditoria.exportar]", error)
		res.status(500).send(new Responses({ status: 500 }).getResponse())
	}
})

export default router
