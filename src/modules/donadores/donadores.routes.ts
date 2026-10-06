import { Router } from "express"
import rateLimit from "express-rate-limit"

import { environment } from "@/config/environment"
import { callback } from "@/core"
import { donadorDeSesion, honeypot, requirePermission, verifyDonador, verifyToken } from "@/middlewares"
import controller from "./donadores.controller"
import {
	validateCreateDonador,
	validateEligibility,
	validateRequestOtp,
	validateVerifyOtp,
} from "./donadores.validation"

const router = Router()

/**
 * Rate limit para la superficie pública.
 *
 * RedVidaMX está expuesto a internet, a diferencia de `empleado-server`. El
 * límite global de `app.ts` (300/15min) sirve para navegar; para dar de alta
 * donadores o pedir códigos es demasiado permisivo: dejaría a un bot crear
 * cientos de registros basura o usar el reenvío de OTP para bombardear a
 * terceros con correos.
 */
const limitePublico = rateLimit({
	windowMs: environment.rateLimit.windowMs,
	limit: environment.rateLimit.publicMax,
	standardHeaders: "draft-7",
	legacyHeaders: false,
	skip: (req) => environment.rateLimit.whitelist.includes(req.ip || ""),
	message: {
		label: "Too Many Requests",
		message: "Demasiadas solicitudes desde esta conexión. Intente de nuevo más tarde",
		status: 429,
		data: null,
	},
})

/**
 * Límite específico de verificación: más holgado que el alta —equivocarse al
 * teclear un código de 6 dígitos es normal— pero acotado, porque este endpoint
 * es el que un atacante usaría para probar códigos por fuerza bruta. El corte
 * real lo pone `OTP_MAX_INTENTOS` en el servicio; esto solo frena el volumen.
 */
const limiteVerificacion = rateLimit({
	windowMs: environment.rateLimit.windowMs,
	limit: environment.rateLimit.publicMax * 3,
	standardHeaders: "draft-7",
	legacyHeaders: false,
	skip: (req) => environment.rateLimit.whitelist.includes(req.ip || ""),
	message: {
		label: "Too Many Requests",
		message: "Demasiados intentos de verificación. Intente de nuevo más tarde",
		status: 429,
		data: null,
	},
})

// --- Alta y verificación (público) -------------------------------------------

// El honeypot va ANTES de la validación: un bot que cae en la trampa no debe
// llegar siquiera a que se le validen los datos.
router.post("/", limitePublico, honeypot, validateCreateDonador, (request, response) =>
	callback({ request, response, callback: controller.createHttp }),
)

router.post("/request-otp", limitePublico, validateRequestOtp, (request, response) =>
	callback({ request, response, callback: controller.requestOtpHttp }),
)

router.post("/verify-otp", limiteVerificacion, validateVerifyOtp, (request, response) =>
	callback({ request, response, callback: controller.verifyOtpHttp }),
)

// --- Elegibilidad (público, posterior al OTP) --------------------------------

router.get("/elegibilidad/cuestionario", (request, response) =>
	callback({ request, response, callback: controller.cuestionarioHttp }),
)

// Requieren la sesión que entrega `verify-otp`: el `donador_id` sale del token.
router.get("/elegibilidad/actual", verifyDonador, donadorDeSesion, (request, response) =>
	callback({ request, response, callback: controller.elegibilidadActualHttp }),
)

router.post("/elegibilidad", limitePublico, verifyDonador, donadorDeSesion, validateEligibility, (request, response) =>
	callback({ request, response, callback: controller.evaluarElegibilidadHttp }),
)

// --- Consulta pública de avance ----------------------------------------------

router.get("/estatus/:codigo", (request, response) =>
	callback({ request, response, callback: controller.estatusPorCodigoHttp }),
)

// --- Administración -----------------------------------------------------------
router.patch("/:id/activar", verifyToken, requirePermission("donador:write"), (request, response) =>
	callback({ request, response, callback: controller.activarHttp }),
)

export default router
