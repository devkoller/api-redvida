/**
 * Pasa el contenido del CMS anterior (007) al constructor de páginas (024).
 *
 *   pnpm sitio:migrar-cms                         # simulacro: convierte y lo informa, no escribe
 *   pnpm sitio:migrar-cms --aplicar               # crea las páginas, sube imágenes y PUBLICA
 *   pnpm sitio:migrar-cms --aplicar --sin-publicar  # igual, pero las deja en borrador
 *   pnpm sitio:migrar-cms --usuario=jmariscal     # autor de las versiones (por defecto, el primer admin)
 *
 * Qué migra (lo publicado; si una página no tiene versión publicada, su borrador):
 *   inicio       → página de inicio del sitio («Inicio», `/`)
 *   preguntas    → «Preguntas frecuentes», `/preguntas`
 *   propuesta-1  → «Más información», `/mas-informacion`, con plantilla `narrativa` (la landing
 *                  con escena 3D: 13 bloques, uno por escena) y redirección desde `/propuesta-1`
 * Las páginas legales (`aviso-privacidad`, `derechos-arco`) NO se tocan: tienen su propio módulo
 * con versiones jurídicas. De la landing narrativa (`propuesta-1`) no pasa la estructura: vive en el
 * guion de la escena 3D; al constructor pasan solo sus textos (ver `convertir-narrativa.ts`).
 *
 * Las imágenes que el CMS anterior tenía por URL (`/fotos/…`, `/public/uploads/…`) o por id de
 * `rv_cms_media` se suben a la biblioteca nueva (dedup por sha256: correrlo dos veces no duplica).
 *
 * Idempotente: si ya existe una página con esa dirección en el sitio nuevo, no la toca y lo dice.
 * La excepción es una página que quedó A MEDIAS en una corrida que falló (nunca publicada y con
 * el borrador vacío): esa se retoma y se completa.
 * Requiere la migración 024.
 */
import { readFile } from "node:fs/promises"
import path from "node:path"
import type { Request } from "express"

import { sequelize } from "@/config/db/redvida"
import { environment } from "@/config/environment"
import { consultar, consultarUno } from "@/modules/sitio/sitio.db"
import { convertirBloquesCms, type BloqueCmsAnterior } from "@/modules/sitio/migracion/convertir-cms"
import { convertirNarrativa } from "@/modules/sitio/migracion/convertir-narrativa"
import { BLOQUES_PROPUESTA_1 } from "./datos/propuesta-1"
import { crearPagina, guardarBorrador, listarPaginas, obtenerPagina, publicarPagina } from "@/modules/sitio/paginas/paginas.service"
import { subirUno } from "@/modules/sitio/archivos/archivos.service"
import { idSitioRedVida } from "@/modules/sitio/sitios/sitios.service"
import type { Usuario } from "@/modules/sitio/sitio.types"
import type { AuthPayload } from "@/types/controller"

const args = process.argv.slice(2)
const aplicar = args.includes("--aplicar")
const publicar = !args.includes("--sin-publicar")
const usuarioArg = (args.find((a) => a.startsWith("--usuario=")) ?? "").split("=")[1]

/** Qué páginas del CMS anterior pasan al constructor, y cómo quedan. */
interface Destino {
	slugAnterior: string
	titulo: string
	slug: string
	esInicio: boolean
	tituloMenu?: string
	plantilla?: "narrativa"
}

const PAGINAS: Destino[] = [
	{ slugAnterior: "inicio", titulo: "Inicio", slug: "inicio", esInicio: true },
	{ slugAnterior: "preguntas", titulo: "Preguntas frecuentes", slug: "preguntas", esInicio: false, tituloMenu: "Preguntas" },
	{
		slugAnterior: "propuesta-1",
		titulo: "Más información",
		slug: "mas-informacion",
		esInicio: false,
		tituloMenu: "Más información",
		plantilla: "narrativa",
	},
]

const WEBAPP_PUBLIC = path.resolve(process.cwd(), "../redvida-webapp/public")

async function autor(): Promise<{ usuario: Usuario; auth: AuthPayload }> {
	const fila = await consultarUno<{ id: number; usuario: string; nombre: string | null }>(
		usuarioArg
			? `SELECT TOP 1 u.id, u.usuario, u.nombre FROM dbo.rv_usuario u WHERE u.usuario = :usuario AND u.deletedAt IS NULL`
			: `SELECT TOP 1 u.id, u.usuario, u.nombre
           FROM dbo.rv_usuario u
           JOIN dbo.rv_usuario_rol ur ON ur.usuario_id = u.id AND ur.deletedAt IS NULL
           JOIN dbo.rv_rol r ON r.id = ur.rol_id AND r.clave = 'admin'
          WHERE u.deletedAt IS NULL ORDER BY u.id`,
		{ usuario: usuarioArg },
	)
	if (!fila) throw new Error(usuarioArg ? `No existe el usuario "${usuarioArg}".` : "No hay ningún usuario con rol admin.")
	// El script actúa con los permisos del constructor; el autor solo firma las versiones.
	const permisos = ["cms:read", "cms:write", "cms:publish"]
	return {
		usuario: { sub: String(fila.id), username: fila.usuario, displayName: fila.nombre ?? undefined, permissionCodes: permisos },
		auth: { id: fila.id, usuario: fila.usuario, nombre: fila.nombre ?? undefined, roles: ["admin"], permisos },
	}
}

/** Lo que `auditar` lee de la petición, para las operaciones del script. */
function peticionDeScript(auth: AuthPayload): Request {
	return {
		auth,
		method: "SCRIPT",
		originalUrl: "pnpm sitio:migrar-cms",
		path: "/sitio:migrar-cms",
		headers: { "user-agent": "redvida-server/migrar-cms-a-sitio" },
		ip: "127.0.0.1",
		socket: { remoteAddress: "127.0.0.1" },
	} as unknown as Request
}

async function bloquesAnteriores(slug: string): Promise<{ titulo: string; descripcion: string | null; bloques: BloqueCmsAnterior[]; origen: string } | null> {
	const pagina = await consultarUno<{ id: number; titulo: string; meta_descripcion: string | null; version_publicada_id: number | null }>(
		`SELECT TOP 1 id, titulo, meta_descripcion, version_publicada_id FROM dbo.rv_cms_pagina WHERE slug = :slug AND deletedAt IS NULL ORDER BY id`,
		{ slug },
	)
	if (!pagina) return null
	if (pagina.version_publicada_id) {
		const v = await consultarUno<{ contenido_json: string }>(`SELECT contenido_json FROM dbo.rv_cms_version WHERE id = :id`, {
			id: pagina.version_publicada_id,
		})
		const json = v ? (JSON.parse(v.contenido_json) as { bloques?: BloqueCmsAnterior[] }) : null
		if (json?.bloques?.length)
			return { titulo: pagina.titulo, descripcion: pagina.meta_descripcion, bloques: json.bloques, origen: "versión publicada" }
	}
	const borrador = await consultar<{ tipo: string; contenido: string }>(
		`SELECT tipo, contenido FROM dbo.rv_cms_bloque WHERE pagina_id = :id AND deletedAt IS NULL AND visible = 1 ORDER BY orden, id`,
		{ id: pagina.id },
	)
	return {
		titulo: pagina.titulo,
		descripcion: pagina.meta_descripcion,
		bloques: borrador.map((b) => ({ tipo: b.tipo, contenido: JSON.parse(b.contenido || "{}") as Record<string, unknown> })),
		origen: "borrador (no tenía versión publicada)",
	}
}

/** Lee el binario de una imagen del CMS anterior. */
async function leerImagen(ref: { url?: string | null; mediaId?: number | null }): Promise<{ nombre: string; buffer: Buffer } | null> {
	try {
		if (ref.mediaId) {
			const m = await consultarUno<{ ruta: string; nombre_original: string | null; nombre_archivo: string }>(
				`SELECT ruta, nombre_original, nombre_archivo FROM dbo.rv_cms_media WHERE id = :id AND deletedAt IS NULL`,
				{ id: ref.mediaId },
			)
			if (!m) return null
			const ruta = path.isAbsolute(m.ruta) ? m.ruta : path.resolve(environment.storage.media, path.basename(m.ruta))
			return { nombre: m.nombre_original || m.nombre_archivo, buffer: await readFile(ruta) }
		}
		const url = ref.url ?? ""
		if (!url.startsWith("/") || url.includes("..")) return null
		const candidatos = url.startsWith("/public/uploads/")
			? [path.resolve(environment.storage.media, url.slice("/public/uploads/".length))]
			: [path.join(WEBAPP_PUBLIC, url)]
		for (const c of candidatos) {
			try {
				return { nombre: path.basename(c), buffer: await readFile(c) }
			} catch {
				/* siguiente */
			}
		}
		return null
	} catch {
		return null
	}
}

async function main(): Promise<void> {
	const { usuario, auth } = await autor()
	const sitioId = await idSitioRedVida()
	const existentes = await listarPaginas(usuario, sitioId)

	// La plantilla de la narrativa vive en la columna de la migración 025: sin ella, el script
	// fallaría a la mitad (como pasó una vez) y dejaría la página vacía. Se revisa ANTES de escribir.
	const columna = await consultarUno<{ n: number | null }>(`SELECT COL_LENGTH('dbo.rv_sitio_pagina', 'plantilla') AS n`)
	if (aplicar && PAGINAS.some((d) => d.plantilla) && !columna?.n) {
		throw new Error("Falta la migración 025_sitio_plantilla_pagina.sql (columna `plantilla`). Córrela y vuelve a ejecutar este script.")
	}
	console.log(`[sitio:migrar-cms] ${aplicar ? "APLICANDO" : "simulacro (nada se escribe; usa --aplicar)"} · autor ${usuario.username}`)

	for (const destino of PAGINAS) {
		let anterior = await bloquesAnteriores(destino.slugAnterior)
		if (!anterior && destino.plantilla === "narrativa") {
			// Sin la página en el CMS anterior, la narrativa nace con los textos del guion.
			anterior = {
				titulo: "RedVida — Más información",
				descripcion: "Qué es RedVida, cómo funciona el registro y cómo es donar células madre.",
				bloques: BLOQUES_PROPUESTA_1,
				origen: "semilla del guion",
			}
		}
		if (!anterior) {
			console.log(`- ${destino.slugAnterior}: no existe en el CMS anterior; se omite.`)
			continue
		}
		const previa = existentes.find((p) => p.ruta === destino.slug)
		let retomar: typeof previa | undefined
		if (previa) {
			const detalle = await obtenerPagina(usuario, previa.id)
			const aMedias = !previa.versionPublicadaId && (detalle.borrador?.bloques?.length ?? 0) === 0
			if (!aMedias) {
				console.log(`- ${destino.slugAnterior}: ya existe /${destino.slug} en el sitio nuevo; no se toca.`)
				continue
			}
			retomar = previa
			console.log(`- ${destino.slugAnterior}: /${destino.slug} quedó a medias en una corrida anterior; se completa.`)
		}

		const subidas: string[] = []
		const { bloques, avisos } = destino.plantilla === "narrativa"
			? { bloques: convertirNarrativa(anterior.bloques, BLOQUES_PROPUESTA_1), avisos: [] as string[] }
			: await convertirBloquesCms(anterior.bloques, {
			imagen: async (ref) => {
				const img = await leerImagen(ref)
				if (!img) return null
				if (!aplicar) {
					subidas.push(img.nombre)
					return 999_999 // simulacro: id ficticio, solo para que valide
				}
				const r = await subirUno(usuario, sitioId, { originalname: img.nombre, buffer: img.buffer }, {
					titulo: ref.alt ?? null,
				} as never)
				if (!r.ok) return null
				subidas.push(`${img.nombre}${r.duplicado ? " (ya estaba)" : ""}`)
				// El alt del CMS anterior va al archivo: la biblioteca lo exige para imágenes.
				if (ref.alt && r.archivo && !r.archivo.altTexto) {
					await sequelize.query(`UPDATE dbo.rv_sitio_archivo SET alt_texto = :alt WHERE id = :id AND alt_texto IS NULL`, {
						replacements: { alt: ref.alt.slice(0, 300), id: r.archivo.id },
					})
				}
				return r.archivo?.id ?? null
			},
		})

		console.log(
			`- ${destino.slugAnterior} (${anterior.origen}): ${anterior.bloques.length} bloque(s) → ${bloques.length} del constructor` +
				(subidas.length ? `; imágenes: ${subidas.join(", ")}` : ""),
		)
		for (const a of avisos) console.log(`    aviso: ${a}`)
		if (!aplicar) continue

		const pagina =
			retomar ??
			(await crearPagina(usuario, sitioId, {
				titulo: destino.titulo,
				slug: destino.slug,
				padreId: null,
				enMenu: true,
				esInicio: destino.esInicio,
			}))
		if (destino.tituloMenu) {
			await sequelize.query(`UPDATE dbo.rv_sitio_pagina SET titulo_menu = :t WHERE id = :id`, {
				replacements: { t: destino.tituloMenu, id: pagina.id },
			})
		}
		if (destino.plantilla) {
			// Antes de guardar: con la plantilla puesta, el guardado valida la estructura de 13 escenas.
			await sequelize.query(`UPDATE dbo.rv_sitio_pagina SET plantilla = :p WHERE id = :id`, {
				replacements: { p: destino.plantilla, id: pagina.id },
			})
		}
		if (destino.slugAnterior !== destino.slug && destino.slugAnterior !== "inicio") {
			// La dirección vieja (`/propuesta-1`) sigue funcionando: el sitio la redirige.
			await sequelize.query(
				`INSERT INTO dbo.rv_sitio_redireccion (sitio_id, ruta_origen, pagina_id, origen, creada_por)
				 SELECT :sitioId, :origen, :paginaId, 'cms_anterior', :por
				  WHERE NOT EXISTS (SELECT 1 FROM dbo.rv_sitio_redireccion
				                     WHERE sitio_id = :sitioId AND ruta_origen = :origen AND deletedAt IS NULL)`,
				{ replacements: { sitioId, origen: destino.slugAnterior, paginaId: pagina.id, por: usuario.username } },
			)
		}
		const guardada = await guardarBorrador(usuario, pagina.id, {
			// La narrativa estrena nombre: «Más información» (antes «RedVida — Landing narrativa»).
			titulo: destino.plantilla ? destino.titulo : anterior.titulo,
			descripcion: anterior.descripcion,
			bloques,
			nota: `Migrado del CMS anterior (${destino.slugAnterior}, ${anterior.origen})`,
			basadaEnVersionId: pagina.versionBorradorId,
		})
		const versionId = (guardada as { borrador?: { id: number } }).borrador?.id
		console.log(
			`    ${retomar ? "completada" : "creada"} /${destino.esInicio ? "" : destino.slug} (página ${pagina.id}, versión ${versionId ?? "?"})`,
		)
		if (publicar && versionId) {
			await publicarPagina(peticionDeScript(auth), usuario, pagina.id, {
				versionId,
				motivo: "Migración del CMS anterior al constructor de páginas",
			})
			console.log("    publicada")
		}
	}

	// Que `/preguntas` del CMS anterior siga funcionando lo garantiza la propia ruta nueva
	// (misma dirección). Las anclas de la portada vieja (`/#proceso`) no tienen equivalente.
	await sequelize.close()
}

main().catch(async (error) => {
	console.error("[sitio:migrar-cms] falló:", error instanceof Error ? error.message : error)
	await sequelize.close().catch(() => undefined)
	process.exit(1)
})
