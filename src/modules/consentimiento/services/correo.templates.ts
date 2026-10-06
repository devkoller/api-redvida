const ROJO_INSTITUCIONAL = "#7B0D1E"

const escapar = (value: string): string =>
	String(value ?? "")
		.replace(/&/g, "&amp;")
		.replace(/</g, "&lt;")
		.replace(/>/g, "&gt;")
		.replace(/"/g, "&quot;")

const envoltura = (contenido: string): string => `<!doctype html>
<html lang="es">
<body style="margin:0;padding:0;background:#f4f4f5;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f4f5;padding:24px 12px;">
    <tr><td align="center">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border-radius:12px;overflow:hidden;">
        <tr><td style="background:${ROJO_INSTITUCIONAL};padding:20px 28px;">
          <span style="color:#ffffff;font-size:18px;font-weight:700;">RedVida</span>
        </td></tr>
        <tr><td style="padding:28px;">${contenido}</td></tr>
        <tr><td style="padding:18px 28px;background:#fafafa;color:#71717a;font-size:12px;line-height:1.6;">
          Registro Público de Donadores Voluntarios de Células Madre Hematopoyéticas.<br>
          Este correo se envía de forma automática; por favor no lo responda.
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`

const formatearFechaCita = (fecha: string): string =>
	new Intl.DateTimeFormat("es-MX", { dateStyle: "full", timeZone: "UTC" }).format(
		new Date(`${fecha}T12:00:00Z`),
	)

export const plantillaConstancia = ({
	nombre,
	codigoRegistro,
	cita,
}: {
	nombre: string
	codigoRegistro: string
	cita: { folio: string; fecha: string; hora: string } | null
}): string =>
	envoltura(`
    <p style="margin:0 0 14px;font-size:16px;color:#18181b;">Hola, ${escapar(nombre)}:</p>
    <p style="margin:0 0 18px;font-size:15px;line-height:1.6;color:#3f3f46;">
      ${cita ? "Su cita para la toma de muestra quedó agendada. Estos son los datos:" : "Gracias por su interés en el registro de donadores voluntarios."}
    </p>
    ${
			cita
				? `<div style="margin:0 0 18px;padding:16px;background:#f4f4f5;border-radius:10px;">
      <p style="margin:0 0 4px;font-size:12px;color:#71717a;">Folio de su cita</p>
      <p style="margin:0 0 14px;font-size:20px;font-weight:700;letter-spacing:1px;color:${ROJO_INSTITUCIONAL};font-family:ui-monospace,SFMono-Regular,Menlo,monospace;">${escapar(cita.folio)}</p>
      <p style="margin:0 0 2px;font-size:12px;color:#71717a;">Fecha</p>
      <p style="margin:0 0 10px;font-size:15px;font-weight:600;color:#18181b;text-transform:capitalize;">${escapar(formatearFechaCita(cita.fecha))}</p>
      <p style="margin:0 0 2px;font-size:12px;color:#71717a;">Hora</p>
      <p style="margin:0;font-size:15px;font-weight:600;color:#18181b;">${escapar(cita.hora)} h</p>
    </div>`
				: ""
		}
    <p style="margin:0 0 8px;font-size:14px;line-height:1.6;color:#3f3f46;">
      <strong>Qué debe hacer:</strong> preséntese con una identificación oficial y muestre el código QR
      del PDF adjunto. La toma es un hisopado de mejilla, dura menos de cinco minutos y no requiere
      agujas ni ayuno. Evite comer, beber o masticar chicle 30 minutos antes.
    </p>
    <p style="margin:0 0 8px;font-size:14px;line-height:1.6;color:#3f3f46;">
      <strong>Importante:</strong> su incorporación al registro de donadores se concreta hasta que se
      presente a la cita y se le tome la muestra. Hasta entonces, su código de registro
      (${escapar(codigoRegistro)}) es solo de referencia.
    </p>
    <p style="margin:16px 0 0;font-size:13px;line-height:1.6;color:#71717a;">
      Si no puede asistir, responda a quien le atendió o agende de nuevo. Conserve este correo y el PDF adjunto.
    </p>
  `)
