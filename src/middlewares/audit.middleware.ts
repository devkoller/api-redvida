import { NextFunction, Request, Response } from "express"

import { registrarAuditoria } from "@/core"

/**
 * Bitácora de acceso a datos personales y genéticos (RV-8.5).
 *
 * Complementa —no sustituye— los registros que ya escriben los servicios. La
 * diferencia importa:
 *
 * - El **servicio** audita *qué cambió*: valor anterior y posterior. Solo él
 *   conoce el antes y el después, así que ese registro no puede salir de aquí.
 * - Este **middleware** audita *quién miró qué*. La ley de datos personales no
 *   solo pregunta quién modificó un expediente, sino quién lo consultó; una
 *   consulta no deja rastro en ningún lado si nadie la anota.
 *
 * Es además la red de seguridad para las mutaciones: si mañana alguien añade un
 * endpoint que toca el padrón y olvida auditarlo en el servicio, aquí queda
 * constancia de la operación aunque sin el detalle del cambio.
 *
 * **No se registra todo.** Auditar cada petición llenaría la tabla de ruido
 * —catálogos, contenido público, health— y enterraría lo que sí importa. Solo
 * entran las rutas declaradas abajo.
 */

interface RutaAuditada {
	patron: RegExp
	entidad: string
	/** Qué se está tocando; se guarda para poder filtrar por categoría. */
	categoria: "identidad" | "genetica" | "cumplimiento"
}

/**
 * Rutas cuyo acceso se registra.
 *
 * El criterio es único: la respuesta expone o modifica datos de una persona
 * identificable, o su perfil genético. Los catálogos, el contenido público y
 * las sondas de salud no entran porque no hay titular detrás de ellos.
 */
const RUTAS_AUDITADAS: RutaAuditada[] = [
	{ patron: /^\/v1\/admin\/donadores/, entidad: "rv_donador", categoria: "identidad" },
	{ patron: /^\/v1\/donadores\/[^/]+$/, entidad: "rv_donador", categoria: "identidad" },
	{ patron: /^\/v1\/compatibilidad\/revelar/, entidad: "rv_donador", categoria: "identidad" },
	{ patron: /^\/v1\/hla\/donador/, entidad: "rv_donador_hla", categoria: "genetica" },
	{ patron: /^\/v1\/hla\/lotes/, entidad: "rv_hla_lote", categoria: "genetica" },
	{ patron: /^\/v1\/compatibilidad\/buscar/, entidad: "rv_busqueda", categoria: "genetica" },
	{ patron: /^\/v1\/muestras/, entidad: "rv_muestra", categoria: "genetica" },
	{ patron: /^\/v1\/arco/, entidad: "rv_solicitud_arco", categoria: "cumplimiento" },
]

/** Métodos que modifican. Los demás son consulta. */
const MUTACIONES = new Set(["POST", "PUT", "PATCH", "DELETE"])

const coincidencia = (ruta: string): RutaAuditada | undefined =>
	RUTAS_AUDITADAS.find((candidata) => candidata.patron.test(ruta))

export const auditMiddleware = (req: Request, res: Response, next: NextFunction): void => {
	const ruta = coincidencia(req.originalUrl.split("?")[0] ?? "")
	if (!ruta) return next()

	// Se engancha al final de la respuesta para conocer el estatus real. Antes
	// de responder no se sabe si la operación llegó a ocurrir, y auditar
	// intentos fallidos como si fueran accesos consumados sería falsear la
	// bitácora en la dirección más peligrosa: la que acusa de más.
	res.on("finish", () => {
		// Los 4xx ya los registra quien corresponde: `requirePermission` anota la
		// negativa por permiso y el login los intentos fallidos. Un 404 o un 400
		// no son acceso a nada.
		if (res.statusCode >= 400) return

		const esMutacion = MUTACIONES.has(req.method)

		void registrarAuditoria({
			usuario: req.auth,
			accion: esMutacion ? "modificacion" : "consulta",
			entidad: ruta.entidad,
			entidadId: identificadorDe(req),
			datosDespues: {
				categoria: ruta.categoria,
				// Los parámetros de búsqueda dicen *qué* se consultó, que es la
				// mitad del valor de esta bitácora. `redactar()` en el logger se
				// encarga de que un CURP en la query no acabe en claro.
				filtros: Object.keys(req.query).length ? req.query : undefined,
				request_id: req.requestId,
			},
			ip: req.ip,
			userAgent: req.headers["user-agent"]?.slice(0, 500),
			ruta: req.originalUrl.split("?")[0],
			metodoHttp: req.method,
		})
	})

	next()
}

/**
 * Identificador del recurso tocado.
 *
 * Se saca del último segmento de la URL, no de `req.params`: este middleware
 * corre a nivel de aplicación, antes de que ninguna ruta haya hecho *match*, y
 * ahí `req.params` está vacío.
 *
 * Solo se acepta si tiene forma de identificador. Un listado no apunta a nadie
 * en concreto, y en ese caso se deja nulo en vez de guardar el nombre de la
 * colección como si fuera un expediente.
 */
const FORMA_DE_ID = /^(\d+|RVMX-[A-Z0-9]+|ARCO-\d{4}-[A-Z0-9]+)$/i

const identificadorDe = (req: Request): string | null => {
	const ultimo = (req.originalUrl.split("?")[0] ?? "").split("/").filter(Boolean).pop()
	if (!ultimo) return null

	const decodificado = decodeURIComponent(ultimo)
	return FORMA_DE_ID.test(decodificado) ? decodificado.slice(0, 50) : null
}

export default auditMiddleware
