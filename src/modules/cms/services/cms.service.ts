import { Transaction } from "sequelize"

import db, { sequelize } from "@/config/db/redvida"
import { registrarAuditoria } from "@/core"
import { TIPOS_RESTRINGIDOS, TipoBloque, validarContenido } from "./bloques.schema"

/**
 * Contenido del sitio autoadministrable.
 *
 * **Arquitectura: bloques en edición + publicación por snapshot.**
 *
 * ```
 *   rv_cms_pagina ──< rv_cms_bloque        (borrador: lo que el admin edita)
 *         │
 *         └── version_publicada_id ──> rv_cms_version  (snapshot JSON inmutable)
 *                                             ↑
 *                                      el sitio público lee AQUÍ
 * ```
 *
 * El sitio público **nunca** lee los bloques en edición. Eso da tres cosas: la
 * página pública es una sola lectura y por tanto cacheable, una edición a medias
 * no puede romper el sitio en vivo, y volver a una versión anterior es cambiar
 * un `id`.
 */

export interface ResultadoValidacion {
	campo: string
	mensaje: string
}

class CmsService {
	constructor() {
		this.listarPaginas = this.listarPaginas.bind(this)
		this.obtenerBorrador = this.obtenerBorrador.bind(this)
		this.obtenerPublicada = this.obtenerPublicada.bind(this)
		this.crearBloque = this.crearBloque.bind(this)
		this.actualizarBloque = this.actualizarBloque.bind(this)
		this.eliminarBloque = this.eliminarBloque.bind(this)
		this.reordenarBloques = this.reordenarBloques.bind(this)
		this.publicar = this.publicar.bind(this)
		this.listarVersiones = this.listarVersiones.bind(this)
		this.revertir = this.revertir.bind(this)
	}

	/**
	 * Páginas con su estado de publicación.
	 *
	 * `tiene_cambios_sin_publicar` compara la última edición de cualquier bloque
	 * contra la fecha de la versión vigente. Sin ese indicador, el equipo
	 * institucional edita y se va creyendo que ya está en línea.
	 */
	async listarPaginas() {
		const paginas = await db.RV_CMS_PAGINA.findAll({
			where: { activo: true },
			attributes: [
				"id",
				"slug",
				"titulo",
				"meta_descripcion",
				"version_publicada_id",
				"editable",
				"updatedAt",
			],
			order: [["id", "ASC"]],
			raw: true,
		})

		return Promise.all(
			paginas.map(async (pagina) => {
				const [totalBloques, ultimaEdicion, versionPublicada] = await Promise.all([
					db.RV_CMS_BLOQUE.count({ where: { pagina_id: pagina.id } }),
					db.RV_CMS_BLOQUE.max("updatedAt", { where: { pagina_id: pagina.id } }),
					pagina.version_publicada_id
						? db.RV_CMS_VERSION.findByPk(pagina.version_publicada_id, {
								attributes: ["id", "numero_version", "fecha_publicacion"],
								raw: true,
							})
						: null,
				])

				const fechaEdicion = ultimaEdicion ? new Date(ultimaEdicion as string) : null
				const fechaPublicacion = versionPublicada
					? new Date(versionPublicada.fecha_publicacion)
					: null

				return {
					...pagina,
					total_bloques: totalBloques,
					version_publicada: versionPublicada,
					ultima_edicion: fechaEdicion,
					tiene_cambios_sin_publicar:
						totalBloques > 0 &&
						(!fechaPublicacion || (fechaEdicion !== null && fechaEdicion > fechaPublicacion)),
				}
			}),
		)
	}

	/** Bloques en edición. Solo lo consume el panel, nunca el sitio público. */
	async obtenerBorrador(paginaId: number) {
		const pagina = await db.RV_CMS_PAGINA.findByPk(paginaId, { raw: true })
		if (!pagina) throw new Error("Pagina not found")

		const bloques = await db.RV_CMS_BLOQUE.findAll({
			where: { pagina_id: paginaId },
			order: [
				["orden", "ASC"],
				["id", "ASC"],
			],
			raw: true,
		})

		return { pagina, bloques }
	}

	/**
	 * Snapshot publicado de una página. **Es lo único que consume el sitio.**
	 *
	 * Una sola consulta por `slug`, sin recorrer bloques: por eso la página
	 * pública responde rápido y se puede cachear con confianza.
	 */
	async obtenerPublicada(slug: string) {
		const pagina = await db.RV_CMS_PAGINA.findOne({
			where: { slug, activo: true },
			attributes: ["id", "slug", "titulo", "meta_descripcion", "version_publicada_id"],
			raw: true,
		})
		if (!pagina) throw new Error("Pagina not found")
		if (!pagina.version_publicada_id) throw new Error("Pagina not published")

		const version = await db.RV_CMS_VERSION.findByPk(pagina.version_publicada_id, {
			attributes: ["id", "numero_version", "contenido_json", "fecha_publicacion"],
			raw: true,
		})
		if (!version) throw new Error("Pagina not published")

		return {
			slug: pagina.slug,
			titulo: pagina.titulo,
			meta_descripcion: pagina.meta_descripcion,
			version: version.numero_version,
			publicado_en: version.fecha_publicacion,
			bloques: (version.contenido_json as { bloques?: unknown[] })?.bloques ?? [],
		}
	}

	private verificarTipoPermitido(tipo: string, permisos: string[]): void {
		if (TIPOS_RESTRINGIDOS.includes(tipo as TipoBloque) && !permisos.includes("cms:html")) {
			throw new Error("Block type restricted")
		}
	}

	async crearBloque(entrada: {
		paginaId: number
		tipo: string
		contenido: unknown
		orden?: number
		usuarioId?: number | null
		permisos?: string[]
	}) {
		const pagina = await db.RV_CMS_PAGINA.findByPk(entrada.paginaId, { raw: true })
		if (!pagina) throw new Error("Pagina not found")
		// `editable = FALSE` protege páginas cuyo contenido tiene efectos
		// legales (aviso de privacidad, derechos ARCO).
		if (!pagina.editable) throw new Error("Pagina not editable")

		this.verificarTipoPermitido(entrada.tipo, entrada.permisos ?? [])

		const validacion = validarContenido(entrada.tipo, entrada.contenido)
		if (!validacion.valido) {
			throw Object.assign(new Error("Invalid block content"), { errores: validacion.errores })
		}

		const siguienteOrden =
			entrada.orden ??
			((await db.RV_CMS_BLOQUE.max<number, typeof db.RV_CMS_BLOQUE.prototype>("orden", {
				where: { pagina_id: entrada.paginaId },
			})) ?? 0) + 1

		const bloque = await db.RV_CMS_BLOQUE.create({
			pagina_id: entrada.paginaId,
			tipo: entrada.tipo as TipoBloque,
			orden: siguienteOrden,
			contenido: validacion.contenido as object,
			actualizado_por: entrada.usuarioId ?? null,
		})

		return bloque.get({ plain: true })
	}

	async actualizarBloque(entrada: {
		bloqueId: number
		contenido?: unknown
		visible?: boolean
		usuarioId?: number | null
		permisos?: string[]
	}) {
		const bloque = await db.RV_CMS_BLOQUE.findByPk(entrada.bloqueId)
		if (!bloque) throw new Error("Bloque not found")

		const pagina = await db.RV_CMS_PAGINA.findByPk(bloque.pagina_id, { raw: true })
		if (!pagina?.editable) throw new Error("Pagina not editable")

		this.verificarTipoPermitido(bloque.tipo, entrada.permisos ?? [])

		const cambios: Record<string, unknown> = { actualizado_por: entrada.usuarioId ?? null }

		if (entrada.contenido !== undefined) {
			const validacion = validarContenido(bloque.tipo, entrada.contenido)
			if (!validacion.valido) {
				throw Object.assign(new Error("Invalid block content"), { errores: validacion.errores })
			}
			cambios.contenido = validacion.contenido
		}

		if (entrada.visible !== undefined) cambios.visible = entrada.visible

		await db.RV_CMS_BLOQUE.update(cambios, { where: { id: entrada.bloqueId } })

		const actualizado = await db.RV_CMS_BLOQUE.findByPk(entrada.bloqueId, { raw: true })
		return actualizado
	}

	async eliminarBloque(bloqueId: number) {
		const bloque = await db.RV_CMS_BLOQUE.findByPk(bloqueId)
		if (!bloque) throw new Error("Bloque not found")

		const pagina = await db.RV_CMS_PAGINA.findByPk(bloque.pagina_id, { raw: true })
		if (!pagina?.editable) throw new Error("Pagina not editable")

		// Borrado físico: el borrador no es evidencia. El snapshot publicado —que
		// sí lo es— queda intacto, así que eliminar un bloque no altera lo que
		// el sitio está sirviendo hasta que se publique de nuevo.
		await db.RV_CMS_BLOQUE.destroy({ where: { id: bloqueId }, force: true })
		return { id: bloqueId, pagina_id: bloque.pagina_id }
	}

	/** Reordena por arrastre: recibe los ids en el orden deseado. */
	async reordenarBloques(paginaId: number, ordenIds: number[]) {
		await sequelize.transaction(async (transaction: Transaction) => {
			for (const [indice, id] of ordenIds.entries()) {
				await db.RV_CMS_BLOQUE.update(
					{ orden: indice + 1 },
					{ where: { id, pagina_id: paginaId }, transaction },
				)
			}
		})
		return this.obtenerBorrador(paginaId)
	}

	/**
	 * Publica el borrador como una versión nueva.
	 *
	 * Toma los bloques visibles, arma el snapshot y apunta la página a él, todo
	 * en una transacción. Los bloques ocultos no entran: ocultarlos es la forma
	 * de sacar contenido del sitio sin perderlo.
	 */
	async publicar(entrada: {
		paginaId: number
		usuarioId?: number | null
		comentario?: string | null
	}) {
		const pagina = await db.RV_CMS_PAGINA.findByPk(entrada.paginaId)
		if (!pagina) throw new Error("Pagina not found")

		const bloques = await db.RV_CMS_BLOQUE.findAll({
			where: { pagina_id: entrada.paginaId, visible: true },
			order: [
				["orden", "ASC"],
				["id", "ASC"],
			],
			raw: true,
		})

		if (bloques.length === 0) throw new Error("No blocks to publish")

		const ultimoNumero =
			(await db.RV_CMS_VERSION.max<number, typeof db.RV_CMS_VERSION.prototype>("numero_version", {
				where: { pagina_id: entrada.paginaId },
			})) ?? 0

		const snapshot = {
			bloques: bloques.map((bloque) => ({
				tipo: bloque.tipo,
				orden: bloque.orden,
				contenido: bloque.contenido,
			})),
			generado_en: new Date().toISOString(),
		}

		const version = await sequelize.transaction(async (transaction: Transaction) => {
			const nueva = await db.RV_CMS_VERSION.create(
				{
					pagina_id: entrada.paginaId,
					numero_version: ultimoNumero + 1,
					contenido_json: snapshot,
					estado: "publicado",
					comentario: entrada.comentario ?? null,
					publicado_por: entrada.usuarioId ?? null,
				},
				{ transaction },
			)

			await db.RV_CMS_PAGINA.update(
				{ version_publicada_id: nueva.id },
				{ where: { id: entrada.paginaId }, transaction },
			)

			return nueva
		})

		await registrarAuditoria({
			usuarioId: entrada.usuarioId ?? null,
			accion: "publicar_contenido",
			entidad: "rv_cms_pagina",
			entidadId: entrada.paginaId,
			datosDespues: {
				slug: pagina.slug,
				version: version.numero_version,
				bloques: bloques.length,
				comentario: entrada.comentario ?? null,
			},
		})

		return {
			pagina_id: entrada.paginaId,
			slug: pagina.slug,
			version_id: version.id,
			numero_version: version.numero_version,
			bloques_publicados: bloques.length,
			fecha_publicacion: version.fecha_publicacion,
		}
	}

	async listarVersiones(paginaId: number) {
		const versiones = await db.RV_CMS_VERSION.findAll({
			where: { pagina_id: paginaId },
			attributes: [
				"id",
				"numero_version",
				"estado",
				"comentario",
				"publicado_por",
				"fecha_publicacion",
			],
			order: [["numero_version", "DESC"]],
			raw: true,
		})

		const pagina = await db.RV_CMS_PAGINA.findByPk(paginaId, {
			attributes: ["version_publicada_id"],
			raw: true,
		})

		return versiones.map((version) => ({
			...version,
			es_vigente: version.id === pagina?.version_publicada_id,
		}))
	}

	/**
	 * Revierte a una versión anterior.
	 *
	 * Repuebla los bloques de edición desde el snapshot y publica una versión
	 * **nueva** con ese contenido. La versión revertida no se borra ni se
	 * reutiliza: el historial es lineal y siempre hacia adelante, así que
	 * siempre se puede reconstruir qué estuvo publicado y cuándo.
	 */
	async revertir(entrada: {
		paginaId: number
		versionId: number
		usuarioId?: number | null
	}) {
		const version = await db.RV_CMS_VERSION.findOne({
			where: { id: entrada.versionId, pagina_id: entrada.paginaId },
			raw: true,
		})
		if (!version) throw new Error("Version not found")

		const snapshot = version.contenido_json as {
			bloques?: { tipo: string; orden: number; contenido: unknown }[]
		}
		const bloques = snapshot?.bloques ?? []
		if (bloques.length === 0) throw new Error("Version empty")

		await sequelize.transaction(async (transaction: Transaction) => {
			await db.RV_CMS_BLOQUE.destroy({
				where: { pagina_id: entrada.paginaId },
				force: true,
				transaction,
			})

			for (const [indice, bloque] of bloques.entries()) {
				await db.RV_CMS_BLOQUE.create(
					{
						pagina_id: entrada.paginaId,
						tipo: bloque.tipo as TipoBloque,
						orden: bloque.orden ?? indice + 1,
						contenido: bloque.contenido as object,
						actualizado_por: entrada.usuarioId ?? null,
					},
					{ transaction },
				)
			}
		})

		const publicacion = await this.publicar({
			paginaId: entrada.paginaId,
			usuarioId: entrada.usuarioId,
			comentario: `Reversión a la versión ${version.numero_version}`,
		})

		return { ...publicacion, revertido_desde: version.numero_version }
	}
}

export default new CmsService()
