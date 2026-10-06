import { Router } from "express"

import { callback } from "@/core"
import controller from "./hla.controller"
import { requirePermission, verifyToken } from "@/middlewares"

const router = Router()

/**
 * Módulo de HLA y muestras.
 *
 * Todas las rutas exigen sesión y su permiso (`hla:upload`, `hla:read`,
 * `hla:write`). Expone perfiles genéticos, que son datos personales sensibles.
 *
 * Los perfiles se identifican por `codigo_registro`, nunca por identidad, así
 * que una fuga de estos endpoints no revela quién es quién — pero sigue siendo
 * información que no debe ser pública.
 */

// --- Lotes de tipificación ---------------------------------------------------

/** Carga de un lote. multipart/form-data, campo `archivo`. */
router.post("/lotes", verifyToken, requirePermission("hla:upload"), (request, response) =>
	callback({ request, response, callback: controller.subirLoteHttp }),
)

router.get("/lotes", verifyToken, requirePermission("hla:read"), (request, response) =>
	callback({ request, response, callback: controller.listarLotesHttp }),
)

router.get("/lotes/:id", verifyToken, requirePermission("hla:read"), (request, response) =>
	callback({ request, response, callback: controller.detalleLoteHttp }),
)

router.get("/lotes/:id/errores", verifyToken, requirePermission("hla:read"), (request, response) =>
	callback({ request, response, callback: controller.erroresLoteHttp }),
)

// --- Perfil HLA por donador --------------------------------------------------

router.get("/donador/:codigo", verifyToken, requirePermission("hla:read"), (request, response) =>
	callback({ request, response, callback: controller.perfilDonadorHttp }),
)

/** Captura manual de un locus, para corregir o completar sin subir archivo. */
router.post("/donador/:codigo", verifyToken, requirePermission("hla:write"), (request, response) =>
	callback({ request, response, callback: controller.capturaManualHttp }),
)

/** Cadena de custodia completa: perfil → lote → muestra → establecimiento. */
router.get("/donador/:codigo/trazabilidad", verifyToken, requirePermission("hla:read"), (request, response) =>
	callback({ request, response, callback: controller.cadenaCustodiaHttp }),
)

export default router
