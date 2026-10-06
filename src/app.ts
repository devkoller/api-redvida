import cors from "cors"
import express, { Application, NextFunction, Request, Response } from "express"
import fileupload from "express-fileupload"
import http from "http"
import path from "path"

import apiV1Routes from "@/api/v1/routes"
import { environment } from "@/config/environment"
import { cabecerasDeArchivos, cabecerasSeguridad, limiteGlobal } from "@/config/seguridad"
import { Responses } from "@/core"
import { auditMiddleware, requestLogger } from "@/middlewares"

const publicDir = path.resolve(__dirname, "../public")

class App {
	public app: Application
	private server: http.Server

	constructor() {
		this.app = express()
		this.server = http.createServer(this.app)
		this.config()
		this.routes()
		this.errorHandlers()
	}

	private config(): void {
		// Detrás de un proxy inverso; sin esto `req.ip` sería la del proxy y el
		// rate limiting protegería a todo el mundo por igual, o sea a nadie.
		this.app.set("trust proxy", 1)
		this.app.disable("x-powered-by")

		this.app.use(cabecerasSeguridad())
		this.app.use(cors(environment.corsOptions))
		this.app.use(requestLogger)

		this.app.use(express.json({ limit: environment.storage.maxJsonBytes }))
		this.app.use(
			express.urlencoded({ extended: true, limit: environment.storage.maxJsonBytes }),
		)
		this.app.use(
			fileupload({
				limits: { fileSize: environment.storage.maxUploadBytes },
				abortOnLimit: true,
			}),
		)

		// Límite global, diferenciado entre anónimo y autenticado. Los endpoints
		// públicos de registro, OTP y ARCO llevan además el suyo, más estrecho.
		this.app.use(limiteGlobal())

		// Los archivos subidos se sirven desde una ruta que nunca ejecuta código,
		// con CSP propia: son contenido de terceros en nuestro origen.
		this.app.use(
			"/public",
			cabecerasDeArchivos,
			express.static(publicDir, { index: false, dotfiles: "deny" }),
		)
	}

	private routes(): void {
		// Va antes del router: se engancha al `finish` de la respuesta, así que
		// necesita estar montado cuando la petición entra, no cuando sale.
		this.app.use(auditMiddleware)
		this.app.use("/v1", apiV1Routes)
	}

	private errorHandlers(): void {
		// 404 con el mismo shape que el resto de la API.
		this.app.use((request: Request, response: Response) => {
			console.warn(`[audit] ${new Date().toISOString()} ${request.method} ${request.originalUrl} -> 404`)
			response.status(404).send(new Responses({ status: 404 }).getResponse())
		})

		// Red de seguridad: lo que escape de `callback()` (errores de CORS, de
		// parseo del body, del limitador de archivos) termina aquí en vez de
		// tumbar el proceso.
		this.app.use((error: Error, request: Request, response: Response, _next: NextFunction) => {
			const { status, message } = this.clasificar(error)

			console.error("[app.error]", {
				method: request.method,
				path: request.originalUrl,
				message: error?.message,
				// Solo se guarda la traza de lo que de verdad es un fallo nuestro.
				// Un cuerpo demasiado grande o un origen no permitido son entradas
				// inválidas, y su traza solo ensucia el log.
				stack: status >= 500 ? error?.stack : undefined,
			})

			response
				.status(status)
				.send(new Responses({ status, name: error?.name || "Error", message }).getResponse())
		})
	}

	/**
	 * Traduce los errores que escapan de `callback()` a un código HTTP.
	 *
	 * Casi todos vienen de middlewares que corren **antes** de cualquier
	 * controlador —parseo del cuerpo, CORS, límite de archivo— y por omisión
	 * caían en 500. Devolver 500 por un cuerpo demasiado grande es engañoso: el
	 * servidor está perfectamente, quien tiene que corregir algo es el cliente.
	 */
	private clasificar(error: Error): { status: number; message?: string } {
		const codigo = (error as { type?: string; code?: string }).type ?? (error as { code?: string }).code

		if (error?.message === "No autorizado por CORS") {
			return { status: 403, message: "Origen no autorizado" }
		}
		if (codigo === "entity.too.large" || codigo === "LIMIT_FILE_SIZE") {
			return { status: 413, message: "El contenido enviado excede el tamaño permitido" }
		}
		if (codigo === "entity.parse.failed") {
			return { status: 400, message: "El cuerpo de la solicitud no es JSON válido" }
		}
		return { status: 500 }
	}

	listen(): void {
		this.server.listen(environment.port, environment.host, () => {
			console.log("[server] escuchando", {
				host: environment.host,
				port: environment.port,
				nodeEnv: environment.nodeEnv,
			})
		})

		this.server.on("error", (error) => {
			console.error("[server.error] fallo al escuchar", {
				name: error.name,
				message: error.message,
			})
			process.exit(1)
		})
	}
}

export default new App()
