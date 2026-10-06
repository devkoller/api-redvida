import dotenv from "dotenv"

dotenv.config()

/**
 * `module-alias` NO se registra aquí.
 *
 * Su configuración (`_moduleAliases` en package.json) mapea `@` a `dist/`, que
 * es lo correcto para el build de producción. Pero al importarlo desde el
 * código fuente, `tsx` también quedaba sujeto a ese mapeo: en desarrollo, cada
 * import `@/...` cargaba el JavaScript compilado en vez del TypeScript de
 * `src/`. El servidor de `pnpm dev` servía silenciosamente el último `build`,
 * y ningún cambio surtía efecto sin recompilar.
 *
 * En desarrollo la resolución la hacen los `paths` del tsconfig, y el binario
 * compilado recibe el registro por bandera en el script `start`.
 */

import app from "@/app"
import { assertProductionSecrets, environment } from "@/config/environment"
import { authenticate } from "@/config/db/redvida"
import { sincronizarVigente } from "@/modules/cumplimiento/services/aviso-privacidad.service"
import { sincronizarDocumentoVigente } from "@/modules/consentimiento/services/documento.service"

async function main(): Promise<void> {
	assertProductionSecrets()

	const conectado = await authenticate()
	if (!conectado && environment.production) {
		// En producción arrancar sin base es peor que no arrancar: el balanceador
		// mandaría tráfico a un proceso que solo sabe devolver 503.
		console.error("[server] abortando: sin conexión a la base de datos")
		process.exit(1)
	}
	if (!conectado) {
		console.warn(
			"[server] la base no responde; el servidor arranca igual para poder trabajar en local. GET /v1/health reportará db: disconnected",
		)
	}

	// Publica el aviso de privacidad vigente si aún no está en la base. Es
	// idempotente y no sobrescribe una versión ya publicada.
	if (conectado) {
		await sincronizarVigente()
		await sincronizarDocumentoVigente()
	}

	app.listen()
}

main().catch((error) => {
	console.error("[server] fallo al arrancar", {
		message: error instanceof Error ? error.message : error,
	})
	process.exit(1)
})
