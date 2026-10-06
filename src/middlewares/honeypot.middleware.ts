import { NextFunction, Request, Response } from "express"

import { Responses } from "@/core"

/**
 * Trampa anti-bot para el alta pública.
 *
 * El formulario incluye un campo `sitio_web` oculto por CSS y con
 * `tabindex="-1"` + `autocomplete="off"`. Una persona nunca lo ve ni lo llena;
 * un bot que rellena todos los `input` del DOM, sí.
 *
 * Complementa al rate limiting, no lo sustituye: el limitador frena el volumen
 * desde una IP, el honeypot detecta el patrón aunque venga de IPs distintas.
 *
 * **Se responde 201 fingido**, no 400. Devolver un error le dice al bot qué
 * campo lo delató y le permite reintentar sin él; una respuesta con la forma
 * del éxito hace que se marche creyendo que funcionó. El código de registro es
 * sintético y no se escribe nada en la base.
 */
export const honeypot = (req: Request, res: Response, next: NextFunction): void => {
	const trampa = req.body?.sitio_web

	if (typeof trampa === "string" && trampa.trim().length > 0) {
		console.warn("[honeypot] alta descartada", {
			ip: req.ip,
			userAgent: req.headers["user-agent"],
			ruta: req.originalUrl,
		})

		res.status(201).send(
			new Responses({
				status: 201,
				data: {
					id: 0,
					codigo_registro: "RVMX-AAAAAAAAAAAA",
					estatus: "pre_registro",
					otp_enviado: true,
					expira_en_minutos: 10,
				},
			}).getResponse(),
		)
		return
	}

	// El campo no debe llegar al servicio aunque venga vacío.
	if (req.body && "sitio_web" in req.body) delete req.body.sitio_web

	next()
}

export default honeypot
