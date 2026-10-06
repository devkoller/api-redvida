import dotenv from "dotenv"

dotenv.config()

import { authenticate } from "@/config/db/redvida"
import { listarPoliticas } from "@/modules/cumplimiento/services/retencion.service"

/**
 * Reporte periódico de retención.
 *
 * Pensado para correr desde cron. **No aplica nada**, y esa es la decisión de
 * diseño central: la rutina detecta y avisa, pero suprimir los datos de una
 * persona es un acto que alguien tiene que autorizar mirando qué se va a
 * suprimir. Un cron que borre solo es exactamente el mecanismo que convierte un
 * error de configuración en una pérdida irreversible a las tres de la mañana.
 *
 *     0 7 * * 1  cd /ruta/redvida-server && pnpm retencion:reporte
 *
 * Sale con código 1 cuando hay algo pendiente, para que cron lo reporte por
 * correo y alguien entre al panel a revisarlo.
 */
async function main(): Promise<void> {
	const conectado = await authenticate()
	if (!conectado) {
		console.error("[retencion] sin conexión a la base de datos")
		process.exit(2)
	}

	const politicas = await listarPoliticas()
	const conPendientes = politicas.filter((p) => p.activo && p.candidatos > 0)

	console.log(`\nRedVidaMX · retención · ${new Date().toISOString().slice(0, 10)}\n`)
	console.log("  política                periodo   acción       vencidos  fundamento")
	console.log(`  ${"─".repeat(74)}`)

	for (const politica of politicas) {
		const marca = politica.candidatos > 0 ? "!" : " "
		console.log(
			`${marca} ${politica.entidad.padEnd(22)} ${String(politica.periodo_meses).padStart(3)} m   ` +
				`${politica.accion_al_vencer.padEnd(11)} ${String(politica.candidatos).padStart(8)}  ` +
				`${politica.fundamento_confirmado ? "confirmado" : "POR DEFINIR"}`,
		)
	}

	if (!conPendientes.length) {
		console.log("\n  Nada por hacer.\n")
		process.exit(0)
	}

	const sinFundamento = conPendientes.filter((p) => !p.fundamento_confirmado)

	console.log(`\n  ${conPendientes.length} política(s) con registros vencidos.`)
	if (sinFundamento.length) {
		console.log(
			`  ${sinFundamento.length} de ellas no se pueden aplicar: su fundamento legal sigue por definir.`,
		)
	}
	console.log("  Revise y autorice desde el panel: /admin/retencion\n")

	process.exit(1)
}

main().catch((error) => {
	console.error("[retencion] fallo", error instanceof Error ? error.message : error)
	process.exit(2)
})
