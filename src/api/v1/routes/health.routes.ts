import { Router } from "express"

import { environment } from "@/config/environment"
import { sequelize } from "@/config/db/redvida"
import { callback, ok } from "@/core"

const router = Router()

/**
 * `GET /v1/health` — sonda de estado.
 *
 * Deliberadamente no expone versiones, credenciales ni nombres de host: es un
 * endpoint público en una API expuesta a internet. Devuelve 200 aunque la base
 * esté caída; el estado va en el cuerpo, para que el balanceador pueda decidir
 * y un monitoreo sepa distinguir "proceso vivo, base caída" de "proceso caído".
 */
router.get("/health", (request, response) =>
	callback({
		request,
		response,
		callback: async () => {
			let dbEstado = "disconnected"
			try {
				await sequelize.query("SELECT 1")
				dbEstado = "connected"
			} catch {
				dbEstado = "disconnected"
			}

			return ok({
				status: "ok",
				uptime: Math.round(process.uptime()),
				env: environment.nodeEnv,
				db: dbEstado,
				timestamp: new Date().toISOString(),
			})
		},
	}),
)

export default router
