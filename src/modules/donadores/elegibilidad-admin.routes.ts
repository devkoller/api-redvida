import { Router } from "express"

import { badRequest, callback, clientIp, conflict, notFound, ok } from "@/core"
import { requirePermission, verifyToken } from "@/middlewares"
import * as elegibilidadCatalogo from "./services/elegibilidad-catalogo.service"

const router = Router()

/**
 * Administración del cuestionario de elegibilidad (RV-11).
 *
 * Todo bajo `elegibilidad:config`. Monta en `/admin/elegibilidad`, separado
 * del `/donadores/elegibilidad/*` público (cuestionario, evaluación): aquí se
 * edita la regla, allá se contesta.
 */

const TIPOS_VALIDOS = ["permanente", "temporal"]

router.get(
	"/elegibilidad/preguntas",
	verifyToken,
	requirePermission("elegibilidad:config"),
	(request, response) =>
		callback({ request, response, callback: async () => ok(await elegibilidadCatalogo.listarAdmin()) }),
)

router.post(
	"/elegibilidad/preguntas",
	verifyToken,
	requirePermission("elegibilidad:config"),
	(request, response) =>
		callback({
			request,
			response,
			callback: async (req) => {
				const { clave, texto, seccion, tipo_regla, por_confirmar } = req.body ?? {}
				if (!clave || !texto || !seccion) {
					return badRequest("La clave, el texto y la sección son obligatorios")
				}
				if (!TIPOS_VALIDOS.includes(tipo_regla)) {
					return badRequest("El tipo de regla debe ser 'permanente' o 'temporal'")
				}

				try {
					const resultado = await elegibilidadCatalogo.crear(
						{
							clave: String(clave),
							texto: String(texto),
							seccion: String(seccion),
							tipoRegla: tipo_regla,
							descripcionDescarte: req.body?.descripcion_descarte ?? null,
							periodoMeses: req.body?.periodo_meses ?? null,
							periodoDias: req.body?.periodo_dias ?? null,
							porConfirmar: !!por_confirmar,
						},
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
						case "Invalid text":
							return badRequest("El texto de la pregunta debe tener al menos 10 caracteres")
						case "Invalid section":
							return badRequest("Debe indicar la sección donde se agrupa esta pregunta")
						case "Descarte description required":
							return badRequest("Una regla permanente necesita el motivo que se registra al descartar")
						case "Permanent cannot have period":
							return badRequest("Una regla permanente no lleva periodo de espera")
						case "Temporal cannot have descarte description":
							return badRequest("Una regla temporal no lleva motivo de descarte, solo periodo de espera")
						case "Temporal requires exactly one period":
							return badRequest("Indique el periodo de espera en meses O en días, no ambos ni ninguno")
						case "Period must be positive":
							return badRequest("El periodo de espera debe ser mayor a cero")
						case "Question already exists":
							return conflict("Ya existe una pregunta con esa clave")
						default:
							throw error
					}
				}
			},
		}),
)

router.patch(
	"/elegibilidad/preguntas/:id",
	verifyToken,
	requirePermission("elegibilidad:config"),
	(request, response) =>
		callback({
			request,
			response,
			callback: async (req) => {
				const body = req.body ?? {}
				if (body.tipo_regla !== undefined && !TIPOS_VALIDOS.includes(body.tipo_regla)) {
					return badRequest("El tipo de regla debe ser 'permanente' o 'temporal'")
				}

				try {
					const resultado = await elegibilidadCatalogo.actualizar(
						Number(req.params.id),
						{
							texto: body.texto !== undefined ? String(body.texto) : undefined,
							seccion: body.seccion !== undefined ? String(body.seccion) : undefined,
							tipoRegla: body.tipo_regla,
							descripcionDescarte:
								body.descripcion_descarte !== undefined ? body.descripcion_descarte : undefined,
							periodoMeses: body.periodo_meses !== undefined ? body.periodo_meses : undefined,
							periodoDias: body.periodo_dias !== undefined ? body.periodo_dias : undefined,
							porConfirmar: body.por_confirmar !== undefined ? !!body.por_confirmar : undefined,
							orden: body.orden !== undefined ? Number(body.orden) : undefined,
							activo: typeof body.activo === "boolean" ? body.activo : undefined,
						},
						{ id: req.auth!.id, nombre: req.auth!.nombre, ip: clientIp(req) },
					)
					return ok(resultado)
				} catch (error) {
					const mensaje = error instanceof Error ? error.message : ""
					switch (mensaje) {
						case "Question not found":
							return notFound("No existe esa pregunta")
						case "Invalid text":
							return badRequest("El texto de la pregunta debe tener al menos 10 caracteres")
						case "Invalid section":
							return badRequest("Debe indicar la sección donde se agrupa esta pregunta")
						case "Descarte description required":
							return badRequest("Una regla permanente necesita el motivo que se registra al descartar")
						case "Permanent cannot have period":
							return badRequest("Una regla permanente no lleva periodo de espera")
						case "Temporal cannot have descarte description":
							return badRequest("Una regla temporal no lleva motivo de descarte, solo periodo de espera")
						case "Temporal requires exactly one period":
							return badRequest("Indique el periodo de espera en meses O en días, no ambos ni ninguno")
						case "Period must be positive":
							return badRequest("El periodo de espera debe ser mayor a cero")
						default:
							throw error
					}
				}
			},
		}),
)

router.put(
	"/elegibilidad/preguntas/orden",
	verifyToken,
	requirePermission("elegibilidad:config"),
	(request, response) =>
		callback({
			request,
			response,
			callback: async (req) => {
				const ordenes = Array.isArray(req.body?.ordenes) ? req.body.ordenes : null
				if (!ordenes) return badRequest("Debe enviar la lista de {id, orden}")

				return ok(
					await elegibilidadCatalogo.reordenar(
						ordenes.map((o: { id: unknown; orden: unknown }) => ({
							id: Number(o.id),
							orden: Number(o.orden),
						})),
						{ id: req.auth!.id, nombre: req.auth!.nombre, ip: clientIp(req) },
					),
				)
			},
		}),
)

router.delete(
	"/elegibilidad/preguntas/:id",
	verifyToken,
	requirePermission("elegibilidad:config"),
	(request, response) =>
		callback({
			request,
			response,
			callback: async (req) => {
				try {
					return ok(
						await elegibilidadCatalogo.eliminar(Number(req.params.id), {
							id: req.auth!.id,
							nombre: req.auth!.nombre,
							ip: clientIp(req),
						}),
					)
				} catch (error) {
					if (error instanceof Error && error.message === "Question not found") {
						return notFound("No existe esa pregunta")
					}
					throw error
				}
			},
		}),
)

export default router
