/**
 * Plantillas de correo del módulo de donadores.
 *
 * HTML inline y tablas: los clientes de correo (Outlook sobre todo) ignoran
 * hojas de estilo externas y buena parte de flexbox. No es descuido, es lo que
 * llega bien a la bandeja de entrada.
 *
 * Ningún dato sensible viaja en estos correos más allá del propio código.
 */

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
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border-radius:12px;overflow:hidden;">
          <tr>
            <td style="background:${ROJO_INSTITUCIONAL};padding:20px 28px;">
              <span style="color:#ffffff;font-size:18px;font-weight:700;letter-spacing:.3px;">RedVida</span>
            </td>
          </tr>
          <tr><td style="padding:28px;">${contenido}</td></tr>
          <tr>
            <td style="padding:18px 28px;background:#fafafa;color:#71717a;font-size:12px;line-height:1.6;">
              Registro Público de Donadores Voluntarios de Células Madre Hematopoyéticas.<br>
              Este correo se envía de forma automática; por favor no lo responda.
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`

export const plantillaOtp = ({
	nombre,
	otp,
	minutos,
}: {
	nombre: string
	otp: string
	minutos: number
}): string =>
	envoltura(`
    <p style="margin:0 0 14px;font-size:16px;color:#18181b;">Hola, ${escapar(nombre)}:</p>
    <p style="margin:0 0 20px;font-size:15px;line-height:1.6;color:#3f3f46;">
      Para confirmar su correo y continuar con su registro como donador, capture este código:
    </p>
    <div style="margin:0 0 20px;padding:18px;background:#f4f4f5;border-radius:10px;text-align:center;">
      <span style="font-size:32px;font-weight:700;letter-spacing:10px;color:${ROJO_INSTITUCIONAL};font-family:ui-monospace,SFMono-Regular,Menlo,monospace;">${escapar(otp)}</span>
    </div>
    <p style="margin:0 0 8px;font-size:14px;line-height:1.6;color:#3f3f46;">
      El código vence en <strong>${minutos} minutos</strong>.
    </p>
    <p style="margin:0;font-size:13px;line-height:1.6;color:#71717a;">
      Si usted no solicitó este registro, ignore este mensaje: sin el código no se completa ningún trámite.
    </p>
  `)
