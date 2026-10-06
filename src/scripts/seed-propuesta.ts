/**
 * Carga en el CMS los textos de la landing narrativa (`/propuesta-1`).
 *
 *   pnpm seed:propuesta            # solo si la página no tiene bloques
 *   pnpm seed:propuesta --forzar   # reemplaza los bloques existentes
 *
 * Requiere la migración 020 (tipos de bloque nuevos y la página `propuesta-1`).
 * Pasa por el servicio del CMS, así que el contenido se valida y sanitiza igual
 * que si se escribiera en el panel. Al terminar **publica** la página.
 *
 * Después de esto los textos se corrigen desde /admin/contenido; la semilla
 * (`datos/propuesta-1.ts`) deja de ser la fuente.
 */
import db, { sequelize } from "@/config/db/redvida"
import cmsService from "@/modules/cms/services/cms.service"
import { BLOQUES_PROPUESTA_1 } from "./datos/propuesta-1"

const forzar = process.argv.includes("--forzar")

async function main(): Promise<void> {
	const pagina = await db.RV_CMS_PAGINA.findOne({ where: { slug: "propuesta-1" }, raw: true })
	if (!pagina) throw new Error("No existe la página 'propuesta-1'. Ejecute primero `pnpm db:migrate`.")

	const existentes = await db.RV_CMS_BLOQUE.count({ where: { pagina_id: pagina.id } })
	if (existentes > 0 && !forzar) {
		console.log(`[seed:propuesta] la página ya tiene ${existentes} bloques; no se hace nada. Use --forzar para reemplazarlos.`)
		await sequelize.close()
		return
	}
	if (existentes > 0) {
		await db.RV_CMS_BLOQUE.destroy({ where: { pagina_id: pagina.id }, force: true })
		console.log(`[seed:propuesta] ${existentes} bloques anteriores eliminados`)
	}

	for (const [indice, bloque] of BLOQUES_PROPUESTA_1.entries()) {
		await cmsService.crearBloque({
			paginaId: pagina.id,
			tipo: bloque.tipo,
			contenido: bloque.contenido,
			orden: indice + 1,
			permisos: ["cms:html"],
		})
		console.log(`  ✓ ${bloque.tipo} · ${String(bloque.contenido.ancla)}`)
	}

	const publicacion = await cmsService.publicar({
		paginaId: pagina.id,
		comentario: "Textos de la landing narrativa cargados desde el código",
	})
	console.log(`[seed:propuesta] ${BLOQUES_PROPUESTA_1.length} bloques sembrados y publicados como versión ${publicacion.numero_version}`)
	await sequelize.close()
}

main().catch(async (error) => {
	console.error("[seed:propuesta] error:", error instanceof Error ? error.message : error)
	if (error && typeof error === "object" && "errores" in error) console.error(JSON.stringify((error as any).errores, null, 2))
	await sequelize.close()
	process.exit(1)
})
