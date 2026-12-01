/**
 * Publicaciones DE EJEMPLO del equipo.
 *
 *   pnpm sitio:publicaciones-ejemplo                       # simulacro: dice qué haría
 *   pnpm sitio:publicaciones-ejemplo --aplicar             # crea todo (oculto / en borrador)
 *   pnpm sitio:publicaciones-ejemplo --aplicar --publicar  # crea y publica
 *
 * Crea:
 *   /publicaciones        página en el menú con todas las publicaciones, por año
 *   6 publicaciones       ficticias (dicen «ejemplo»), ligadas a Persona 1, 2 y 3
 *   en /quienes-somos/persona-N: un bloque «Publicaciones» con solo las suyas
 * Requiere la migración 028 y los perfiles de ejemplo (`pnpm sitio:perfiles-ejemplo`).
 * Idempotente: no repite publicaciones (por título) ni bloques.
 */
import type { Request } from "express"

import { sequelize } from "@/config/db/redvida"
import { bloquePublicacionesDe, bloquesPaginaPublicaciones, PUBLICACIONES_EJEMPLO } from "@/modules/sitio/migracion/publicaciones-ejemplo"
import { crearPagina, guardarBorrador, listarPaginas, obtenerPagina, publicarPagina } from "@/modules/sitio/paginas/paginas.service"
import { guardarPublicacion } from "@/modules/sitio/publicaciones/publicaciones.service"
import { consultarUno } from "@/modules/sitio/sitio.db"
import type { Usuario } from "@/modules/sitio/sitio.types"
import { idSitioRedVida } from "@/modules/sitio/sitios/sitios.service"
import type { AuthPayload } from "@/types/controller"
import type { Bloque } from "@redvida/bloques"

const args = process.argv.slice(2)
const aplicar = args.includes("--aplicar")
const publicar = args.includes("--publicar")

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
		originalUrl: "pnpm sitio:publicaciones-ejemplo",
		path: "/sitio:publicaciones-ejemplo",
		headers: { "user-agent": "redvida-server/sitio-publicaciones-ejemplo" },
		ip: "127.0.0.1",
		socket: { remoteAddress: "127.0.0.1" },
	}) as unknown as Request

async function main(): Promise<void> {
	const { usuario, auth } = await autor()
	const sitioId = await idSitioRedVida()
	const tabla = await consultarUno<{ n: number | null }>(`SELECT OBJECT_ID('dbo.rv_sitio_articulo') AS n`)
	if (!tabla?.n) {
		const aviso = "Falta la migración 028_sitio_publicaciones.sql. Córrela con `pnpm db:migrate --solo=028_sitio_publicaciones.sql`."
		if (aplicar) throw new Error(aviso)
		console.warn(`[sitio:publicaciones-ejemplo] aviso: ${aviso}`)
	}
	const paginas = await listarPaginas(usuario, sitioId)
	const perfil = (n: number) => paginas.find((p) => p.ruta === `quienes-somos/persona-${n}`)
	console.log(`[sitio:publicaciones-ejemplo] ${aplicar ? "APLICANDO" : "simulacro (nada se escribe; usa --aplicar)"}`)
	console.log(`- /publicaciones${paginas.some((p) => p.ruta === "publicaciones") ? " (ya existe)" : ""}`)
	for (const p of PUBLICACIONES_EJEMPLO) {
		const firmas = p.personas.map((n) => (perfil(n) ? `Persona ${n}` : `Persona ${n} (sin perfil: no se liga)`)).join(", ")
		console.log(`- ${p.anio} · ${p.titulo} → ${firmas}`)
	}
	for (const n of [1, 2, 3]) console.log(`- /quienes-somos/persona-${n}: ${perfil(n) ? "+ bloque «Publicaciones» (solo las suyas)" : "no existe (corre sitio:perfiles-ejemplo)"}`)
	if (!aplicar) return

	const publicarBorrador = async (id: number, motivo: string) => {
		const d = await obtenerPagina(usuario, id)
		if (publicar && d.borrador) await publicarPagina(peticion(auth), usuario, id, { versionId: d.borrador.id, motivo })
	}

	// 1. Las publicaciones (idempotente por título).
	for (const p of PUBLICACIONES_EJEMPLO) {
		const ya = await consultarUno<{ id: number }>(`SELECT id FROM dbo.rv_sitio_articulo WHERE sitio_id = :sitioId AND titulo = :titulo AND deletedAt IS NULL`, {
			sitioId,
			titulo: p.titulo,
		})
		if (ya) continue
		await guardarPublicacion(peticion(auth), usuario, sitioId, null, {
			titulo: p.titulo,
			autores: p.autores,
			medio: p.medio,
			anio: p.anio,
			tipo: p.tipo,
			url: `https://example.org/publicacion-de-ejemplo-${p.anio}-${PUBLICACIONES_EJEMPLO.indexOf(p) + 1}`,
			doi: null,
			resumen: p.resumen,
			visible: publicar,
			miembros: p.personas.map((n) => perfil(n)?.id).filter((x): x is number => Boolean(x)),
		})
	}
	console.log("  publicaciones listas")

	// 2. La página «Publicaciones».
	let pagina = paginas.find((p) => p.ruta === "publicaciones")
	if (!pagina) {
		pagina = await crearPagina(usuario, sitioId, { titulo: "Publicaciones", slug: "publicaciones", padreId: null, enMenu: true, esInicio: false })
		await guardarBorrador(usuario, pagina.id, {
			titulo: "Publicaciones",
			descripcion: "Artículos, capítulos y ponencias del equipo de RedVida.",
			bloques: bloquesPaginaPublicaciones(),
			nota: "Página de publicaciones (ejemplo)",
			basadaEnVersionId: pagina.versionBorradorId,
		})
		await publicarBorrador(pagina.id, "Sección de publicaciones")
		console.log(`  creada /publicaciones (página ${pagina.id})`)
	}

	// 3. En cada perfil, sus publicaciones (antes del botón «Volver», si lo tiene).
	for (const n of [1, 2, 3]) {
		const p = perfil(n)
		if (!p) continue
		const d = await obtenerPagina(usuario, p.id)
		const bloques = (d.borrador?.bloques ?? []) as Bloque[]
		if (bloques.some((b) => b.tipo === "publicaciones")) continue
		const pos = bloques.findIndex((b) => b.tipo === "boton")
		const nuevos = pos === -1 ? [...bloques, bloquePublicacionesDe(p.id)] : [...bloques.slice(0, pos), bloquePublicacionesDe(p.id), ...bloques.slice(pos)]
		await guardarBorrador(usuario, p.id, {
			titulo: d.borrador?.titulo ?? p.tituloMenu,
			descripcion: d.borrador?.descripcion ?? null,
			bloques: nuevos,
			nota: "Publicaciones de la persona",
			basadaEnVersionId: p.versionBorradorId,
		})
		await publicarBorrador(p.id, "Publicaciones en el perfil")
		console.log(`  /quienes-somos/persona-${n}: bloque de publicaciones agregado`)
	}
	console.log(publicar ? "- listo: todo publicado" : "- listo: publicaciones ocultas y páginas en borrador (repite con --publicar para verlas)")
}

main()
	.catch((error) => {
		console.error("[sitio:publicaciones-ejemplo] falló:", error instanceof Error ? error.message : error)
		process.exitCode = 1
	})
	.finally(() => sequelize.close().catch(() => undefined))
