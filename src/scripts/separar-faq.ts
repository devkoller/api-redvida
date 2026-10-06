/**
 * Saca las preguntas frecuentes de la portada y las pasa a su propia página.
 *
 *   pnpm separar:faq            # solo informa (no escribe)
 *   pnpm separar:faq --aplicar  # aplica y publica ambas páginas
 *
 * Antes las preguntas eran un bloque dentro de `inicio`. Ahora:
 *   - la página `preguntas` (ruta pública `/preguntas`) tiene el bloque `faq`,
 *     que se edita desde /admin/contenido/<id>;
 *   - la portada solo conserva un bloque `cta` con un vínculo a esa página.
 *
 * Las preguntas que ya existían **se conservan**: se toman del borrador de la
 * portada y, si no están ahí, de la versión publicada; solo si no se
 * encuentran en ningún lado se siembran las originales de `datos/faq-inicio.ts`.
 *
 * Idempotente. Publica las dos páginas al aplicar (el sitio cambia).
 */
import db, { sequelize } from "@/config/db/redvida"
import cmsService from "@/modules/cms/services/cms.service"
import { ENLACE_FAQ } from "./datos/enlace-faq"
import { FAQ_INICIO } from "./datos/faq-inicio"

const aplicar = process.argv.includes("--aplicar")

const sinNavegacion = (contenido: Record<string, any>) => {
	const { ancla: _ancla, nav: _nav, ...resto } = contenido
	return resto
}

async function main(): Promise<void> {
	// La página `inicio` (portada de bloques anterior) puede ya no existir: la
	// migración 022 la da de baja. Sin ella solo se crea la página de preguntas.
	const inicio = await db.RV_CMS_PAGINA.findOne({ where: { slug: "inicio" }, raw: true })

	const existente = await db.RV_CMS_PAGINA.findOne({ where: { slug: "preguntas" }, raw: true })
	const crearPagina = !existente

	const borradorInicio = inicio ? (await cmsService.obtenerBorrador(inicio.id)).bloques : []
	const faqEnInicio = borradorInicio.filter((b) => b.tipo === "faq")

	let publicadosInicio: { tipo: string; contenido: Record<string, any> }[] = []
	if (inicio) {
		try {
			publicadosInicio = ((await cmsService.obtenerPublicada("inicio")).bloques ?? []) as typeof publicadosInicio
		} catch {
			/* sin versión publicada */
		}
	}

	if (faqEnInicio.length === 0 && publicadosInicio.some((b) => b.tipo === "faq")) {
		console.log(
			"[separar-faq] el sitio muestra preguntas frecuentes que el borrador de la portada no tiene.\n" +
				"Ejecute primero `pnpm sincronizar:borrador --aplicar` y repita este comando.",
		)
		await sequelize.close()
		return
	}

	// --- ¿Qué preguntas se llevan?
	const borradorPreguntas = existente ? (await cmsService.obtenerBorrador(existente.id)).bloques : []
	const faqYaEnPagina = borradorPreguntas.find((b) => b.tipo === "faq")

	const origen = faqYaEnPagina
		? null
		: ((faqEnInicio[0]?.contenido as Record<string, any> | undefined) ??
			publicadosInicio.find((b) => b.tipo === "faq")?.contenido ??
			(FAQ_INICIO as Record<string, any>))
	const cuantas = Array.isArray(origen?.preguntas) ? origen.preguntas.length : 0

	const enlaceYaEnInicio = borradorInicio.some(
		(b) => b.tipo === "cta" && (b.contenido as any)?.cta_url === ENLACE_FAQ.cta_url,
	)

	console.log("[separar-faq] plan:")
	if (crearPagina) console.log("  + crear la página 'preguntas'")
	if (origen) console.log(`  + bloque faq en 'preguntas' con ${cuantas} preguntas`)
	else console.log("  = 'preguntas' ya tiene su bloque faq")
	if (faqEnInicio.length > 0) console.log(`  - quitar ${faqEnInicio.length} bloque(s) faq de la portada y poner el vínculo`)
	else if (inicio && !enlaceYaEnInicio) console.log("  + agregar el vínculo a /preguntas al final de la portada")
	else console.log("  = la portada ya tiene el vínculo (o ya no existe la página 'inicio')")

	const nada = !crearPagina && !origen && faqEnInicio.length === 0 && (enlaceYaEnInicio || !inicio)
	if (nada) {
		console.log("[separar-faq] no hay nada que hacer")
		await sequelize.close()
		return
	}
	if (!aplicar) {
		console.log("[separar-faq] simulacro: no se escribió nada. Repita con --aplicar")
		await sequelize.close()
		return
	}

	// --- 1. La página de preguntas
	const preguntasId =
		existente?.id ??
		(
			await db.RV_CMS_PAGINA.create({
				slug: "preguntas",
				titulo: "Preguntas frecuentes",
				meta_descripcion: "Dudas comunes sobre la donación de células madre.",
				editable: true,
			} as never)
		).id
	if (origen) {
		await cmsService.crearBloque({
			paginaId: preguntasId,
			tipo: "faq",
			contenido: sinNavegacion(origen),
			permisos: ["cms:html"],
		})
		console.log("  ✓ bloque faq creado en 'preguntas'")
	}

	// --- 2. La portada: el vínculo ocupa el lugar de las preguntas
	if (inicio && faqEnInicio.length > 0) {
		const [primero, ...resto] = faqEnInicio
		for (const b of resto) await cmsService.eliminarBloque(b.id)
		await cmsService.eliminarBloque(primero!.id)
		await cmsService.crearBloque({
			paginaId: inicio.id,
			tipo: "cta",
			contenido: ENLACE_FAQ,
			orden: primero!.orden,
			permisos: ["cms:html"],
		})
		console.log("  ✓ portada: bloque faq reemplazado por el vínculo")
	} else if (inicio && !enlaceYaEnInicio) {
		await cmsService.crearBloque({ paginaId: inicio.id, tipo: "cta", contenido: ENLACE_FAQ, permisos: ["cms:html"] })
		console.log("  ✓ portada: vínculo agregado al final")
	}

	// --- 3. Publicar
	const v1 = await cmsService.publicar({
		paginaId: preguntasId,
		comentario: "Preguntas frecuentes separadas de la portada",
	})
	console.log(`[separar-faq] publicado: 'preguntas' v${v1.numero_version}`)
	if (inicio) {
		const v2 = await cmsService.publicar({
			paginaId: inicio.id,
			comentario: "La portada enlaza a /preguntas en lugar de incluir las preguntas",
		})
		console.log(`[separar-faq] publicado: 'inicio' v${v2.numero_version}`)
	}
	await sequelize.close()
}

main().catch(async (error) => {
	console.error("[separar-faq] error:", error instanceof Error ? error.message : error)
	await sequelize.close()
	process.exit(1)
})
