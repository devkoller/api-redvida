import { NextFunction, Request, Response, Router } from "express"

import { callback } from "@/core"
import controller from "./catalogos.controller"
import { CACHE_MAX_AGE } from "./services/catalogos.service"

const router = Router()

/**
 * Los catálogos son públicos y en la práctica inmutables. Anunciar el mismo TTL
 * que usa la caché del servidor deja que el navegador y cualquier CDN se
 * ahorren la petición: el formulario de registro pide siete catálogos y no
 * tiene sentido que los vuelva a pedir en cada carga.
 */
const cacheable = (_req: Request, res: Response, next: NextFunction) => {
	res.setHeader("Cache-Control", `public, max-age=${CACHE_MAX_AGE}`)
	next()
}

/**
 * Selects dependientes: país → estado → municipio.
 *
 * Nota sobre el plan (RV-2.1): declara una sola ruta,
 * `/catalogos/estados/:paisId/municipios`. El parámetro está mal nombrado —los
 * municipios cuelgan de un estado, no de un país— y además faltaba el nivel
 * intermedio. Se conserva la misma forma de URL con el parámetro correcto y se
 * agrega `/paises/:paisId/estados`, que es lo que el select de estado necesita.
 *
 * Van declaradas antes que `/:tipo` para que Express no interprete "estados"
 * como un nombre de catálogo.
 */
router.get("/paises/:paisId/estados", cacheable, (request, response) =>
	callback({ request, response, callback: controller.estadosHttp }),
)

router.get("/estados/:estadoId/municipios", cacheable, (request, response) =>
	callback({ request, response, callback: controller.municipiosHttp }),
)

router.get("/:tipo", cacheable, (request, response) =>
	callback({ request, response, callback: controller.listarHttp }),
)

export default router
