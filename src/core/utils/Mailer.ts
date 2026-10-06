import nodemailer, { Transporter } from "nodemailer"

import { environment } from "@/config/environment"

interface MailAttachment {
	filename: string
	content: Buffer
	contentType?: string
}

interface MailOptions {
	to: string | string[]
	subject: string
	html: string
	text?: string
	from?: string
	attachments?: MailAttachment[]
}

/**
 * Envío de correo (OTP de verificación, notificaciones de ARCO, avisos).
 *
 * El transporte se crea perezosamente: sin `MAIL_HOST` configurado no se
 * intenta conectar y `send()` cae al modo consola. Así `pnpm dev` funciona sin
 * credenciales SMTP y el OTP queda visible en la terminal durante el desarrollo.
 */
class Mailer {
	private transporter: Transporter | null = null

	private get configured(): boolean {
		return Boolean(environment.mail.host)
	}

	private getTransporter(): Transporter {
		if (!this.transporter) {
			this.transporter = nodemailer.createTransport({
				host: environment.mail.host,
				port: environment.mail.port,
				secure: environment.mail.secure,
				auth: environment.mail.user
					? { user: environment.mail.user, pass: environment.mail.password }
					: undefined,
			})
		}
		return this.transporter
	}

	async send({ to, subject, html, text, from, attachments }: MailOptions): Promise<boolean> {
		if (!this.configured) {
			// Modo desarrollo sin SMTP: el correo se vuelca a consola en vez de
			// perderse en silencio. En producción `assertProductionSecrets()`
			// impide llegar hasta aquí sin MAIL_HOST.
			console.warn("[mail] MAIL_HOST no configurado — correo no enviado", {
				to,
				subject,
				adjuntos: attachments?.map((a) => a.filename) ?? [],
			})
			return false
		}

		try {
			await this.getTransporter().sendMail({
				from: from || environment.mail.from,
				to: Array.isArray(to) ? to.join(",") : to,
				subject,
				html,
				text,
				attachments,
			})
			console.log("[mail] enviado", { to, subject })
			return true
		} catch (error) {
			console.error("[mail.error] fallo al enviar", {
				to,
				subject,
				error: error instanceof Error ? error.message : error,
			})
			return false
		}
	}

	/** Comprueba las credenciales SMTP sin enviar nada. Lo usa `/v1/health`. */
	async verify(): Promise<boolean> {
		if (!this.configured) return false
		try {
			await this.getTransporter().verify()
			return true
		} catch {
			return false
		}
	}
}

export default new Mailer()
