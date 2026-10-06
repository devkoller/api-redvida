import { Router } from "express"

import { callback } from "@/core"
import controller from "./compatibilidad.controller"
import { requirePermission, verifyToken } from "@/middlewares"

const router = Router()

/**
 * Motor de compatibilidad.
 *
 * Todas las rutas exigen sesión y su permiso. **`/revelar` es el endpoint más
 * sensible de todo el sistema** —el único que traduce un código a una persona—
 * y exige `donador:reveal`, que solo tienen `admin` y `validador_clinico`.
 */

router.post("/buscar", verifyToken, requirePermission("busqueda:execute"), (request, response) =>
	callback({ request, response, callback: controller.buscarHttp }),
)

router.get("/historial", verifyToken, requirePermission("busqueda:read"), (request, response) =>
	callback({ request, response, callback: controller.historialHttp }),
)

/** Debe ir después de `/historial` para que Express no lo tome como un id. */
router.get("/:busquedaId", verifyToken, requirePermission("busqueda:read"), (request, response) =>
	callback({ request, response, callback: controller.detalleHttp }),
)

/**
 * Revelación de identidad. Requiere justificación de al menos 20 caracteres y
 * queda registrada en `rv_revelacion`, que es inmutable.
 */
router.post("/revelar/:codigo", verifyToken, requirePermission("donador:reveal"), (request, response) =>
	callback({ request, response, callback: controller.revelarHttp }),
)

export default router
