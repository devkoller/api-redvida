import { Router } from "express"

import { callback } from "@/core"
import controller from "./hla.controller"
import { requirePermission, verifyToken } from "@/middlewares"

const router = Router()

/**
 * Cadena de custodia de la muestra biológica (NOM-253).
 *
 * Exige sesión y `muestra:write` / `muestra:read`.
 */

/** Registro de la toma. Inicio de la cadena de custodia. */
router.post("/", verifyToken, requirePermission("muestra:write"), (request, response) =>
	callback({ request, response, callback: controller.registrarMuestraHttp }),
)

/** Avance del estatus: tomada → enviada → recibida → procesada, o rechazada. */
router.patch("/:folio/estatus", verifyToken, requirePermission("muestra:write"), (request, response) =>
	callback({ request, response, callback: controller.cambiarEstatusMuestraHttp }),
)

router.get("/donador/:codigo", verifyToken, requirePermission("muestra:read"), (request, response) =>
	callback({ request, response, callback: controller.muestrasDonadorHttp }),
)

export default router
