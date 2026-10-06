import type { RequestHandler } from "express"
import rateLimit from "express-rate-limit"
import helmet from "helmet"
import jwt from "jsonwebtoken"

import { environment } from "./environment"

/**
 * Endurecimiento de la capa HTTP (RV-8.6).
 *
 * Vive aparte de `app.ts` para que la postura de seguridad se lea de corrido en
 * un solo archivo, en vez de repartida entre el montaje de middlewares.
 */

/**
 * Cabeceras de seguridad.
 *
 * La CSP se declara explícita en lugar de dejar la de Helmet por omisión. Para
 * una API que devuelve JSON una CSP hace poco, pero esta aplicación **también
 * sirve archivos subidos** desde `/public`, y ahí sí importa: un SVG es un
 * documento XML que puede traer `<script>`. La política de abajo es el cinturón;
 * `cabecerasDeArchivos` es el tirante.
 */
export const cabecerasSeguridad = (): RequestHandler =>
	helmet({
		contentSecurityPolicy: {
			useDefaults: false,
			directives: {
				// La API no sirve HTML propio: nada debería cargarse desde aquí.
				defaultSrc: ["'none'"],
				// Las imágenes subidas se sirven desde este mismo origen.
				imgSrc: ["'self'", "data:"],
				scriptSrc: ["'none'"],
				styleSrc: ["'none'"],
				objectSrc: ["'none'"],
				baseUri: ["'none'"],
				formAction: ["'none'"],
				frameAncestors: ["'none'"],
				...(environment.production ? { upgradeInsecureRequests: [] } : {}),
			},
		},

		/**
		 * HSTS solo en producción.
		 *
		 * En local la aplicación se sirve por HTTP; enviar HSTS haría que el
		 * navegador recordara `localhost` como solo-HTTPS durante un año y
		 * rompiera el desarrollo de cualquier otro proyecto en el mismo host.
		 * Es un dolor de cabeza difícil de diagnosticar y fácil de evitar.
		 */
		hsts: environment.production
			? { maxAge: 63_072_000, includeSubDomains: true, preload: true }
			: false,

		// La API no se embebe en ningún sitio.
		frameguard: { action: "deny" },
		referrerPolicy: { policy: "no-referrer" },
		crossOriginResourcePolicy: { policy: "same-site" },
		// Oculta la versión del framework; `x-powered-by` se desactiva aparte.
		hidePoweredBy: true,
	})

/**
 * Cabeceras extra para los archivos subidos.
 *
 * `sandbox` es lo que de verdad neutraliza un SVG malicioso: aunque alguien
 * lograra subir uno con script, el navegador lo carga sin permisos de ejecución
 * y en un origen opaco, de modo que no puede tocar sesiones ni cookies de este
 * dominio. `nosniff` impide que un archivo declarado como imagen se reinterprete
 * como HTML.
 */
export const cabecerasDeArchivos: RequestHandler = (_req, res, next) => {
	res.setHeader("Content-Security-Policy", "default-src 'none'; sandbox")
	res.setHeader("X-Content-Type-Options", "nosniff")
	next()
}

/**
 * Identifica al usuario sin montar `verifyToken`.
 *
 * El límite se decide antes de que corra la autenticación, así que hay que mirar
 * el token aquí. Se **verifica la firma**, no solo se decodifica: si bastara con
 * decodificar, cualquiera se fabricaría un token con un `sub` inventado para
 * conseguir el límite holgado, que es justo lo contrario de lo que se busca.
 */
const usuarioDePeticion = (req: { headers: Record<string, unknown> }): number | null => {
	const cabecera = req.headers.authorization
	if (typeof cabecera !== "string") return null

	const [esquema, token] = cabecera.split(" ")
	if (esquema?.toLowerCase() !== "bearer" || !token) return null

	try {
		const payload = jwt.verify(token, environment.auth.secret, {
			issuer: environment.auth.issuer,
			audience: environment.auth.audience,
		}) as jwt.JwtPayload
		return Number(payload.sub) || null
	} catch {
		return null
	}
}

/**
 * Clave de conteo para una petición anónima.
 *
 * A un cliente IPv6 se le suele asignar un bloque /64 entero, así que contar por
 * dirección completa no sirve de nada: basta con cambiar de dirección dentro del
 * propio bloque para empezar de cero cuantas veces se quiera. Se cuenta por
 * prefijo /64 —los primeros cuatro grupos— que es la unidad que de verdad
 * identifica al cliente.
 */
const claveIp = (ip: string): string => {
	if (!ip.includes(":")) return ip

	// `::ffff:203.0.113.5` es una IPv4 mapeada; se cuenta como IPv4.
	const mapeada = ip.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/i)
	if (mapeada?.[1]) return mapeada[1]

	// `expandir` no hace falta: basta con quedarse con lo anterior al `::`
	// cuando lo hay, porque los grupos omitidos son ceros y no aportan.
	const [antes] = ip.split("::")
	return `${(antes ?? "").split(":").slice(0, 4).join(":")}::/64`
}

const mensaje429 = {
	label: "Too Many Requests",
	message: "Demasiadas solicitudes. Intente de nuevo más tarde",
	status: 429,
	data: null,
}

/**
 * Límite global diferenciado.
 *
 * Anónimo y autenticado no representan el mismo riesgo ni el mismo patrón de
 * uso. Un visitante navegando el sitio hace unas decenas de peticiones; una
 * persona operando el padrón hace cientos —abre fichas, pagina, exporta— y un
 * límite pensado para el anónimo la bloquearía a media jornada.
 *
 * Igual de importante es **por qué clave se cuenta**: al autenticado se le
 * cuenta por usuario, no por IP. Varias personas del mismo hospital salen a
 * internet por la misma dirección; contando por IP, el trabajo intensivo de una
 * dejaría fuera a sus compañeras.
 */
export const limiteGlobal = (): RequestHandler =>
	rateLimit({
		windowMs: environment.rateLimit.windowMs,
		limit: (req) => (usuarioDePeticion(req) ? environment.rateLimit.authMax : environment.rateLimit.max),
		keyGenerator: (req) => {
			const usuarioId = usuarioDePeticion(req)
			// `ipKeyGenerator` normaliza IPv6 a su prefijo /64: sin él, quien
			// tenga un rango IPv6 rota de dirección y esquiva el límite entero.
			return usuarioId ? `u:${usuarioId}` : claveIp(req.ip ?? "")
		},
		standardHeaders: "draft-7",
		legacyHeaders: false,
		skip: (req) => environment.rateLimit.whitelist.includes(req.ip || ""),
		message: mensaje429,
	})
