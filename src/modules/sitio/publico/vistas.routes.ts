import { Router } from "express"

import { enTransaccion, ejecutar } from "../sitio.db"
import { responder } from "../sitio.errors"
import { obtenerFoto } from "./foto"

/**
 * POST /v1/sitio/vistas  { paginaId }  — cuenta una vista. Público y sin sesión.
 *
 * Es la ÚNICA escritura pública del sitio, y está acotada a propósito:
 *  - solo cuenta páginas publicadas (las de la foto: un borrador no existe aquí);
 *  - no guarda nada de quien visita: suma 1 al contador de esa página en ese día;
 *  - descarta buscadores y bots por su User-Agent;
 *  - la misma IP no suma dos veces la misma página en 30 minutos (memoria del proceso);
 *  - la limita además el rate limit global de la API.
 * No vive bajo `/publico`, que es de solo lectura por diseño (y lo prueba).
 */
export const vistasRouter = Router()

const VENTANA_MS = 30 * 60 * 1000
const recientes = new Map<string, number>()
const BOTS = /bot|crawl|spider|slurp|preview|facebookexternalhit|whatsapp|curl|wget|python|headless/i

function yaContada(clave: string, ahora = Date.now()): boolean {
	if (recientes.size > 50_000) {
		for (const [k, t] of recientes) if (ahora - t > VENTANA_MS) recientes.delete(k)
	}
	const previa = recientes.get(clave)
	if (previa !== undefined && ahora - previa < VENTANA_MS) return true
	recientes.set(clave, ahora)
	return false
}

vistasRouter.post("/", (req, res) => {
	const paginaId = Number((req.body as { paginaId?: unknown } | undefined)?.paginaId)
	// Se responde de inmediato: contar nunca debe hacer esperar a quien lee.
	responder(res, 202, null)
	if (!Number.isInteger(paginaId) || paginaId <= 0) return
	if (BOTS.test(String(req.headers["user-agent"] ?? ""))) return
	if (yaContada(`${req.ip}|${paginaId}`)) return
	void (async () => {
		const foto = await obtenerFoto()
		if (!foto.paginasPorId.has(paginaId)) return
		const hoy = new Date().toLocaleDateString("sv-SE")
		await enTransaccion(async (t) => {
			await ejecutar(
				`UPDATE dbo.rv_sitio_vista WITH (UPDLOCK, SERIALIZABLE) SET vistas = vistas + 1 WHERE pagina_id = :paginaId AND dia = :hoy;
         IF @@ROWCOUNT = 0 INSERT INTO dbo.rv_sitio_vista (pagina_id, dia, vistas) VALUES (:paginaId, :hoy, 1);`,
				{ paginaId, hoy },
				t,
			)
		})
	})().catch((error) => console.warn("[sitio] no se pudo contar la vista", paginaId, (error as Error)?.message))
})

/** Solo para pruebas. */
export function _reiniciarVistas(): void {
	recientes.clear()
}
export const _yaContada = yaContada
