/**
 * Crea la página «Quiénes somos» (`/quienes-somos`) en el constructor, con un contenido de
 * partida: qué es RedVida, por qué existe, sus compromisos, el equipo (fichas que se abren en
 * ventana) y la invitación a registrarse. Ver `modules/sitio/migracion/quienes-somos.ts`.
 *
 *   pnpm sitio:quienes-somos                       # simulacro: dice qué haría, no escribe
 *   pnpm sitio:quienes-somos --aplicar             # la crea en BORRADOR (no se ve en internet)
 *   pnpm sitio:quienes-somos --aplicar --publicar  # la crea y la publica
 *   pnpm sitio:quienes-somos --usuario=admin       # autor de la versión (por omisión, el primer admin)
 *
 * Lo normal es dejarla en borrador: las fichas del equipo traen datos de ejemplo («Nombre de la
 * persona») que se reemplazan en Contenido › Páginas del sitio antes de publicar. Al publicarla
 * aparece sola en el menú del sitio.
 *
 * Idempotente: si ya existe una página con esa dirección, no la toca.
 */
import type { Request } from "express"

import { sequelize } from "@/config/db/redvida"
import { bloquesQuienesSomos } from "@/modules/sitio/migracion/quienes-somos"
import { crearPagina, guardarBorrador, listarPaginas, publicarPagina } from "@/modules/sitio/paginas/paginas.service"
import { consultarUno } from "@/modules/sitio/sitio.db"
import type { Usuario } from "@/modules/sitio/sitio.types"
import { idSitioRedVida } from "@/modules/sitio/sitios/sitios.service"
import type { AuthPayload } from "@/types/controller"

const args = process.argv.slice(2)
const aplicar = args.includes("--aplicar")
const publicar = args.includes("--publicar")
const usuarioArg = (args.find((a) => a.startsWith("--usuario=")) ?? "").split("=")[1]

const SLUG = "quienes-somos"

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
	const permisos = ["cms:read", "cms:write", "cms:publish"]
	return {
		usuario: { sub: String(fila.id), username: fila.usuario, displayName: fila.nombre ?? undefined, permissionCodes: permisos },
		auth: { id: fila.id, usuario: fila.usuario, nombre: fila.nombre ?? undefined, roles: ["admin"], permisos },
	}
}

async function main(): Promise<void> {
	const { usuario, auth } = await autor()
	const sitioId = await idSitioRedVida()
	const bloques = bloquesQuienesSomos()
	console.log(`[sitio:quienes-somos] ${aplicar ? "APLICANDO" : "simulacro (nada se escribe; usa --aplicar)"} · autor ${usuario.username}`)
	console.log(`- /${SLUG}: ${bloques.length} bloques (${bloques.map((b) => b.tipo).join(", ")})`)

	if ((await listarPaginas(usuario, sitioId)).some((p) => p.ruta === SLUG)) {
		console.log(`- ya existe /${SLUG}; no se toca.`)
		return
	}
	if (!aplicar) return

	const pagina = await crearPagina(usuario, sitioId, { titulo: "Quiénes somos", slug: SLUG, padreId: null, enMenu: true, esInicio: false })
	const guardada = await guardarBorrador(usuario, pagina.id, {
		titulo: "Quiénes somos",
		descripcion: "Qué es RedVida, por qué existe y las personas que lo hacen posible.",
		bloques,
		nota: "Contenido de partida: reemplazar los datos de ejemplo del equipo antes de publicar.",
		basadaEnVersionId: pagina.versionBorradorId,
	})
	const versionId = (guardada as { borrador?: { id: number } }).borrador?.id
	console.log(`- creada /${SLUG} (página ${pagina.id}, versión ${versionId ?? "?"}) en borrador`)

	if (publicar && versionId) {
		const req = {
			auth,
			method: "SCRIPT",
			originalUrl: "pnpm sitio:quienes-somos",
			path: "/sitio:quienes-somos",
			headers: { "user-agent": "redvida-server/sitio-quienes-somos" },
			ip: "127.0.0.1",
			socket: { remoteAddress: "127.0.0.1" },
		} as unknown as Request
		await publicarPagina(req, usuario, pagina.id, { versionId, motivo: "Alta de la página «Quiénes somos»" })
		console.log("- publicada (ya aparece en el menú)")
	}
}

main()
	.catch((error) => {
		console.error("[sitio:quienes-somos] falló:", error instanceof Error ? error.message : error)
		process.exitCode = 1
	})
	.finally(() => sequelize.close().catch(() => undefined))
