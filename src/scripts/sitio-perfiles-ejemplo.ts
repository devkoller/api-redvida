/**
 * Perfiles DE EJEMPLO del equipo, para mostrar cómo queda la página propia de cada persona.
 *
 *   pnpm sitio:perfiles-ejemplo                       # simulacro: dice qué haría, no escribe
 *   pnpm sitio:perfiles-ejemplo --aplicar             # crea todo en BORRADOR
 *   pnpm sitio:perfiles-ejemplo --aplicar --publicar  # crea y publica (incluye «Quiénes somos»)
 *   pnpm sitio:perfiles-ejemplo --cuantos=3           # cuántas personas reciben perfil (3 por omisión)
 *
 * Para las primeras N personas del bloque «El equipo» de `/quienes-somos`:
 *   1. sube a la biblioteca una foto de ejemplo («persona-N.png», un avatar con su número);
 *   2. crea la página `/quienes-somos/persona-N` («Persona N»), fuera del menú, con el diseño
 *      del componente «Perfil de una persona» y un botón de regreso;
 *   3. en «Quiénes somos», renombra la tarjeta a «Persona N», le pone la foto y la enlaza a su
 *      página (una versión nueva del borrador).
 * Las demás personas se quedan como están (siguen abriendo la ventana): así se ven las dos formas.
 *
 * Idempotente: no duplica páginas ni fotos (la biblioteca deduplica por contenido).
 */
import type { Request } from "express"

import { sequelize } from "@/config/db/redvida"
import { subirUno } from "@/modules/sitio/archivos/archivos.service"
import { avatarEjemplo, bloquesPerfil } from "@/modules/sitio/migracion/perfiles-ejemplo"
import { crearPagina, guardarBorrador, listarPaginas, obtenerPagina, publicarPagina } from "@/modules/sitio/paginas/paginas.service"
import { consultarUno } from "@/modules/sitio/sitio.db"
import type { Usuario } from "@/modules/sitio/sitio.types"
import { idSitioRedVida } from "@/modules/sitio/sitios/sitios.service"
import type { AuthPayload } from "@/types/controller"
import type { Bloque } from "@redvida/bloques"

const args = process.argv.slice(2)
const aplicar = args.includes("--aplicar")
const publicar = args.includes("--publicar")
const cuantos = Math.max(1, Number((args.find((a) => a.startsWith("--cuantos=")) ?? "=3").split("=")[1]) || 3)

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
		originalUrl: "pnpm sitio:perfiles-ejemplo",
		path: "/sitio:perfiles-ejemplo",
		headers: { "user-agent": "redvida-server/sitio-perfiles-ejemplo" },
		ip: "127.0.0.1",
		socket: { remoteAddress: "127.0.0.1" },
	}) as unknown as Request

async function main(): Promise<void> {
	const { usuario, auth } = await autor()
	const sitioId = await idSitioRedVida()
	const paginas = await listarPaginas(usuario, sitioId)
	const quienes = paginas.find((p) => p.ruta === "quienes-somos")
	if (!quienes) throw new Error("No existe /quienes-somos. Créala primero con `pnpm sitio:quienes-somos --aplicar`.")

	const detalle = await obtenerPagina(usuario, quienes.id)
	const bloques = structuredClone((detalle.borrador?.bloques ?? []) as Bloque[])
	const equipo = bloques.find((b) => b.tipo === "personas")
	if (!equipo || equipo.tipo !== "personas") throw new Error("«Quiénes somos» no tiene un bloque de personas.")
	const n = Math.min(cuantos, equipo.elementos.length)
	console.log(`[sitio:perfiles-ejemplo] ${aplicar ? "APLICANDO" : "simulacro (nada se escribe; usa --aplicar)"} · ${n} de ${equipo.elementos.length} personas`)

	const aPublicar: number[] = []
	for (let i = 0; i < n; i++) {
		const numero = i + 1
		const persona = equipo.elementos[i]!
		const ruta = `quienes-somos/persona-${numero}`
		const nombre = `Persona ${numero}`
		const cargo = persona.cargo ?? "Integrante del equipo"
		const existe = paginas.find((p) => p.ruta === ruta)
		console.log(`- ${nombre} (${cargo}) → /${ruta}${existe ? " (ya existe: solo se enlaza)" : ""}`)
		if (!aplicar) continue

		const foto = await subirUno(usuario, sitioId, { originalname: `persona-${numero}.png`, buffer: await avatarEjemplo(numero) }, {} as never)
		if (!foto.ok) throw new Error(`No se pudo subir la foto de ejemplo: ${foto.error}`)
		await sequelize.query(
			`UPDATE dbo.rv_sitio_archivo SET titulo = :titulo, alt_texto = COALESCE(alt_texto, :alt) WHERE id = :id`,
			{ replacements: { id: foto.archivo.id, titulo: `Foto de ejemplo · ${nombre}`, alt: `Retrato de ejemplo de ${nombre}` } },
		)

		let paginaId = existe?.id
		if (!paginaId) {
			const nueva = await crearPagina(usuario, sitioId, { titulo: nombre, slug: `persona-${numero}`, padreId: quienes.id, enMenu: false, esInicio: false })
			const guardada = await guardarBorrador(usuario, nueva.id, {
				titulo: nombre,
				descripcion: `${cargo} de RedVida (perfil de ejemplo).`,
				bloques: bloquesPerfil({ nombre, cargo, fotoId: foto.archivo.id, volverPaginaId: quienes.id }),
				nota: "Perfil de ejemplo: reemplazar por los datos reales.",
				basadaEnVersionId: nueva.versionBorradorId,
			})
			paginaId = nueva.id
			const versionId = (guardada as { borrador?: { id: number } }).borrador?.id
			if (versionId) aPublicar.push(paginaId)
			console.log(`    creada (página ${paginaId}) en borrador`)
		}
		equipo.elementos[i] = { ...persona, nombre, foto: { archivoId: foto.archivo.id }, enlace: { tipo: "pagina", paginaId } }
	}
	if (!aplicar) return

	// Los perfiles se publican ANTES que «Quiénes somos»: así sus tarjetas ya encuentran la página.
	if (publicar) {
		for (const id of aPublicar) {
			const d = await obtenerPagina(usuario, id)
			if (d.borrador) await publicarPagina(peticion(auth), usuario, id, { versionId: d.borrador.id, motivo: "Perfil de ejemplo del equipo" })
		}
	}
	const guardada = await guardarBorrador(usuario, quienes.id, {
		titulo: detalle.borrador?.titulo ?? "Quiénes somos",
		descripcion: detalle.borrador?.descripcion ?? null,
		bloques,
		nota: `Equipo: ${n} persona(s) con perfil de ejemplo y foto`,
		basadaEnVersionId: quienes.versionBorradorId,
	})
	const versionId = (guardada as { borrador?: { id: number } }).borrador?.id
	console.log(`- «Quiénes somos»: tarjetas enlazadas (versión ${versionId ?? "?"})`)
	if (publicar && versionId) {
		await publicarPagina(peticion(auth), usuario, quienes.id, { versionId, motivo: "Perfiles de ejemplo del equipo" })
		console.log("- publicado todo")
	} else {
		console.log("- quedó en borrador; publica «Quiénes somos» y los perfiles desde el panel (o repite con --publicar)")
	}
}

main()
	.catch((error) => {
		console.error("[sitio:perfiles-ejemplo] falló:", error instanceof Error ? error.message : error)
		process.exitCode = 1
	})
	.finally(() => sequelize.close().catch(() => undefined))
