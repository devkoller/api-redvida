/**
 * Repara el borrador de la portada para que el panel pueda editar lo que el
 * sitio ya muestra.
 *
 *   pnpm sincronizar:borrador            # solo informa (no escribe)
 *   pnpm sincronizar:borrador --aplicar  # inserta lo que falte
 *
 * El sitio público lee el **snapshot publicado** (`rv_cms_version`), pero el
 * panel edita los **bloques del borrador** (`rv_cms_bloque`). Si un bloque está
 * en el snapshot y no en el borrador —por ejemplo porque se insertó directo en
 * la versión, o se eliminó del borrador después de publicar— el sitio lo
 * muestra y el panel no lo ofrece para editar.
 *
 * Qué hace:
 *  1. Compara cada bloque del snapshot publicado con el borrador (mismo tipo y
 *     mismo título) y **inserta en el borrador los que falten**, con el
 *     contenido tal como está publicado.
 *  2. Ordena el borrador como el snapshot. Los bloques que solo existen en el
 *     borrador conservan su posición relativa al final.
 *
 * No publica: el sitio no cambia. Después de ejecutarlo, el borrador es igual a
 * lo publicado y la página deja de mostrar «cambios sin publicar».
 */
import db, { sequelize } from "@/config/db/redvida"
import cmsService from "@/modules/cms/services/cms.service"

const aplicar = process.argv.includes("--aplicar")
const SLUG = "inicio"

interface Bloque {
	tipo: string
	contenido: Record<string, any>
}

const huella = (b: Bloque) => `${b.tipo}|${String(b.contenido?.titulo ?? "").trim()}`

async function main(): Promise<void> {
	const pagina = await db.RV_CMS_PAGINA.findOne({ where: { slug: SLUG }, raw: true })
	if (!pagina) throw new Error(`No existe la página '${SLUG}'. Ejecute primero \`pnpm db:migrate\`.`)

	let publicados: Bloque[] = []
	try {
		publicados = ((await cmsService.obtenerPublicada(SLUG)).bloques ?? []) as Bloque[]
	} catch {
		console.log("[sincronizar] la página no tiene versión publicada; se parte solo del borrador")
	}

	const { bloques: borrador } = await cmsService.obtenerBorrador(pagina.id)
	const usados = new Set<number>()
	const plan: { bloque: Bloque; existente?: number }[] = []

	for (const publicado of publicados) {
		const par = borrador.find((b) => !usados.has(b.id) && huella({ tipo: b.tipo, contenido: b.contenido as any }) === huella(publicado))
		if (par) usados.add(par.id)
		plan.push({ bloque: publicado, existente: par?.id })
	}

	const faltantes = plan.filter((p) => p.existente === undefined)
	console.log(`[sincronizar] publicados: ${publicados.length} · en borrador: ${borrador.length} · faltan en borrador: ${faltantes.length}`)
	for (const f of faltantes) {
		const preguntas = Array.isArray(f.bloque.contenido?.preguntas) ? ` (${f.bloque.contenido.preguntas.length} preguntas)` : ""
		console.log(`  + ${f.bloque.tipo}: ${f.bloque.contenido?.titulo ?? "sin título"}${preguntas}`)
	}

	if (faltantes.length === 0) {
		console.log("[sincronizar] el borrador ya contiene todo lo publicado; no hay nada que hacer")
		await sequelize.close()
		return
	}
	if (!aplicar) {
		console.log("[sincronizar] simulacro: no se escribió nada. Repita con --aplicar para insertarlos")
		await sequelize.close()
		return
	}

	const ids: number[] = []
	for (const p of plan) {
		if (p.existente !== undefined) {
			ids.push(p.existente)
			continue
		}
		const creado = await cmsService.crearBloque({
			paginaId: pagina.id,
			tipo: p.bloque.tipo,
			contenido: p.bloque.contenido,
			permisos: ["cms:html"],
		})
		ids.push(creado.id)
		console.log(`  ✓ ${p.bloque.tipo} insertado (id ${creado.id})`)
	}
	// Lo que solo vive en el borrador se queda al final, en su orden.
	for (const b of borrador) if (!usados.has(b.id)) ids.push(b.id)

	await cmsService.reordenarBloques(pagina.id, ids)
	console.log("[sincronizar] borrador ordenado como el sitio. Nada se publicó")
	await sequelize.close()
}

main().catch(async (error) => {
	console.error("[sincronizar] error:", error instanceof Error ? error.message : error)
	await sequelize.close()
	process.exit(1)
})
