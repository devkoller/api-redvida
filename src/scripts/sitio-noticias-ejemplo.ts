/**
 * Sección de noticias DE EJEMPLO.
 *
 *   pnpm sitio:noticias-ejemplo                         # simulacro: dice qué haría, no escribe
 *   pnpm sitio:noticias-ejemplo --aplicar               # crea todo en BORRADOR
 *   pnpm sitio:noticias-ejemplo --aplicar --publicar    # crea y publica
 *   pnpm sitio:noticias-ejemplo --aplicar --publicar --en-portada
 *                                                       # además agrega «Noticias recientes» a Inicio
 *
 * Crea:
 *   /noticias            página en el menú con la lista de noticias (bloque «Noticias»)
 *   /noticias/<slug> ×3  noticias (plantilla `noticia`): autor, fecha, descripción breve,
 *                        portada, texto con una imagen dentro, galería y un PDF
 * Las imágenes y el PDF se generan (ilustraciones de relleno) y se suben a la biblioteca.
 * Requiere la migración 026. Idempotente: no duplica páginas ni archivos.
 */
import type { Request } from "express"

import { sequelize } from "@/config/db/redvida"
import { subirUno } from "@/modules/sitio/archivos/archivos.service"
import {
	bloqueNoticiasPortada,
	bloquesNoticia,
	bloquesPaginaNoticias,
	ilustracionEjemplo,
	NOTICIAS_EJEMPLO,
	pdfEjemplo,
} from "@/modules/sitio/migracion/noticias-ejemplo"
import { crearPagina, guardarBorrador, listarPaginas, obtenerPagina, publicarPagina } from "@/modules/sitio/paginas/paginas.service"
import { consultarUno } from "@/modules/sitio/sitio.db"
import type { Usuario } from "@/modules/sitio/sitio.types"
import { idSitioRedVida } from "@/modules/sitio/sitios/sitios.service"
import type { AuthPayload } from "@/types/controller"
import type { Bloque } from "@redvida/bloques"

const args = process.argv.slice(2)
const aplicar = args.includes("--aplicar")
const publicar = args.includes("--publicar")
const enPortada = args.includes("--en-portada")

async function autor(): Promise<{ usuario: Usuario; auth: AuthPayload }> {
	const fila = await consultarUno<{ id: number; usuario: string; nombre: string | null }>(
		`SELECT TOP 1 u.id, u.usuario, u.nombre
       FROM dbo.rv_usuario u
       JOIN dbo.rv_usuario_rol ur ON ur.usuario_id = u.id AND ur.deletedAt IS NULL
       JOIN dbo.rv_rol r ON r.id = ur.rol_id AND r.clave = 'admin'
      WHERE u.deletedAt IS NULL ORDER BY u.id`,
	)
	if (!fila) throw new Error("No hay ningún usuario con rol admin.")
	const permisos = ["cms:read", "cms:write", "cms:publish"]
	return {
		usuario: { sub: String(fila.id), username: fila.usuario, displayName: fila.nombre ?? undefined, permissionCodes: permisos },
		auth: { id: fila.id, usuario: fila.usuario, nombre: fila.nombre ?? undefined, roles: ["admin"], permisos },
	}
}

const peticion = (auth: AuthPayload) =>
	({
		auth,
		method: "SCRIPT",
		originalUrl: "pnpm sitio:noticias-ejemplo",
		path: "/sitio:noticias-ejemplo",
		headers: { "user-agent": "redvida-server/sitio-noticias-ejemplo" },
		ip: "127.0.0.1",
		socket: { remoteAddress: "127.0.0.1" },
	}) as unknown as Request

async function main(): Promise<void> {
	const { usuario, auth } = await autor()
	const sitioId = await idSitioRedVida()
	const columna = await consultarUno<{ n: number | null }>(`SELECT COL_LENGTH('dbo.rv_sitio_version', 'firma') AS n`)
	if (!columna?.n) {
		const aviso = "Falta la migración 026_sitio_noticias.sql. Córrela con `pnpm db:migrate --solo=026_sitio_noticias.sql`."
		if (aplicar) throw new Error(aviso)
		console.warn(`[sitio:noticias-ejemplo] aviso: ${aviso}`)
	}

	const paginas = await listarPaginas(usuario, sitioId)
	console.log(`[sitio:noticias-ejemplo] ${aplicar ? "APLICANDO" : "simulacro (nada se escribe; usa --aplicar)"}`)
	console.log(`- /noticias${paginas.some((p) => p.ruta === "noticias") ? " (ya existe)" : ""}`)
	for (const n of NOTICIAS_EJEMPLO) {
		console.log(`- /noticias/${n.slug} · ${n.fecha} · ${n.titulo}${paginas.some((p) => p.ruta === `noticias/${n.slug}`) ? " (ya existe)" : ""}`)
	}
	if (enPortada) console.log("- Inicio: + bloque «Noticias recientes» (3, con «Ver todas»)")
	if (!aplicar) return

	const subir = async (nombre: string, buffer: Buffer, titulo: string, alt?: string): Promise<number> => {
		const r = await subirUno(usuario, sitioId, { originalname: nombre, buffer }, {} as never)
		if (!r.ok) throw new Error(`No se pudo subir ${nombre}: ${r.error}`)
		await sequelize.query(`UPDATE dbo.rv_sitio_archivo SET titulo = :titulo, alt_texto = COALESCE(alt_texto, :alt) WHERE id = :id`, {
			replacements: { id: r.archivo.id, titulo, alt: alt ?? null },
		})
		return r.archivo.id
	}
	const publicarBorrador = async (id: number, motivo: string) => {
		const d = await obtenerPagina(usuario, id)
		if (publicar && d.borrador) await publicarPagina(peticion(auth), usuario, id, { versionId: d.borrador.id, motivo })
	}

	// 1. La página «Noticias» (en el menú).
	let listado = paginas.find((p) => p.ruta === "noticias")
	if (!listado) {
		listado = await crearPagina(usuario, sitioId, { titulo: "Noticias", slug: "noticias", padreId: null, enMenu: true, esInicio: false })
		await guardarBorrador(usuario, listado.id, {
			titulo: "Noticias",
			descripcion: "Noticias, boletines y actividades de RedVida.",
			bloques: bloquesPaginaNoticias(listado.id),
			nota: "Página de noticias (ejemplo)",
			basadaEnVersionId: listado.versionBorradorId,
		})
		console.log(`  creada /noticias (página ${listado.id})`)
	}

	// 2. Las noticias, publicadas antes que la lista para que ya aparezcan en ella.
	for (const [i, n] of NOTICIAS_EJEMPLO.entries()) {
		if (paginas.some((p) => p.ruta === `noticias/${n.slug}`)) continue
		const portada = await subir(`noticia-${i + 1}-portada.png`, await ilustracionEjemplo(n.titulo.slice(0, 38), n.tono), `Portada de ejemplo · ${n.titulo}`, `Ilustración de ejemplo: ${n.titulo}`)
		const enTexto = await subir(`noticia-${i + 1}-texto.png`, await ilustracionEjemplo("Imagen en el texto", n.tono, 800, 600), "Imagen de ejemplo en el texto", "Ilustración de ejemplo")
		const galeria: number[] = []
		for (let k = 1; k <= 3; k++) {
			galeria.push(await subir(`noticia-${i + 1}-galeria-${k}.png`, await ilustracionEjemplo(`Galería ${k}`, n.tono, 900, 600), `Galería de ejemplo ${k}`, `Ilustración de ejemplo ${k} de la galería`))
		}
		const pdf = await subir(`noticia-${i + 1}-documento.pdf`, await pdfEjemplo(n.titulo.slice(0, 50)), `Documento de ejemplo · ${n.titulo}`)
		const pagina = await crearPagina(usuario, sitioId, {
			titulo: n.titulo,
			slug: n.slug,
			padreId: listado.id,
			enMenu: false,
			esInicio: false,
			plantilla: "noticia",
		})
		await guardarBorrador(usuario, pagina.id, {
			titulo: n.titulo,
			descripcion: n.resumen,
			bloques: bloquesNoticia(n, { enTexto, galeria, pdf }),
			nota: "Noticia de ejemplo",
			basadaEnVersionId: pagina.versionBorradorId,
			firma: n.firma,
			fechaNota: n.fecha,
			imagenId: portada,
		})
		await publicarBorrador(pagina.id, "Noticia de ejemplo")
		console.log(`  creada /noticias/${n.slug} (página ${pagina.id})${publicar ? ", publicada" : ""}`)
	}
	await publicarBorrador(listado.id, "Sección de noticias")

	// 3. Opcional: «Noticias recientes» en la portada (una versión nueva de Inicio).
	if (enPortada) {
		const inicio = paginas.find((p) => p.esInicio)
		if (!inicio) throw new Error("No hay página de inicio.")
		const d = await obtenerPagina(usuario, inicio.id)
		const bloques = (d.borrador?.bloques ?? []) as Bloque[]
		if (bloques.some((b) => b.tipo === "noticias")) {
			console.log("- Inicio ya tiene un bloque de noticias; no se toca.")
		} else {
			// Antes del último bloque (suele ser la invitación final); si solo hay uno, al final.
			const pos = bloques.length > 1 ? bloques.length - 1 : bloques.length
			const nuevos = [...bloques.slice(0, pos), bloqueNoticiasPortada(listado.id), ...bloques.slice(pos)]
			await guardarBorrador(usuario, inicio.id, {
				titulo: d.borrador?.titulo ?? "Inicio",
				descripcion: d.borrador?.descripcion ?? null,
				bloques: nuevos,
				nota: "Noticias recientes en la portada",
				basadaEnVersionId: inicio.versionBorradorId,
				firma: d.borrador?.firma ?? null,
				fechaNota: d.borrador?.fechaNota ?? null,
				imagenId: d.borrador?.imagenId ?? null,
			})
			await publicarBorrador(inicio.id, "Noticias recientes en la portada")
			console.log(`- Inicio: agregado «Noticias recientes»${publicar ? " y publicado" : " (borrador)"}`)
		}
	}
	console.log(publicar ? "- listo: todo publicado" : "- listo: quedó en borrador; publícalo desde el panel (o repite con --publicar)")
}

main()
	.catch((error) => {
		console.error("[sitio:noticias-ejemplo] falló:", error instanceof Error ? error.message : error)
		process.exitCode = 1
	})
	.finally(() => sequelize.close().catch(() => undefined))
