import { consultarUno } from "./sitio.db"
import { SitioError } from "./sitio.errors"
import { PERMISO_ADMIN, PERMISO_EDITAR, PERMISO_PUBLICAR, PERMISO_VER } from "./sitio.permissions"
import type { RolSitio, Usuario } from "./sitio.types"

/**
 * Único punto de decisión de "¿puede esta persona hacer X en el sitio?".
 *
 * En SIGMA era permiso global + membresía por sitio. RedVida tiene un solo
 * sitio y un RBAC propio, así que aquí decide SOLO el permiso (ver
 * `sitio.permissions.ts`). Se revisa también en el service, no solo en la ruta:
 * el service es la última línea y no debe depender de que alguien recuerde
 * poner el middleware.
 */
export type Accion = "ver" | "editar" | "publicar" | "administrar"

export function userId(u: Usuario): number {
	const id = Number(u.sub)
	if (!Number.isInteger(id) || id <= 0) throw new SitioError("No se pudo identificar al usuario.", 401)
	return id
}

export function nombreUsuario(u: Usuario): string {
	return (u.displayName?.trim() || u.username).slice(0, 200)
}

export const tiene = (u: Usuario, permiso: string) => u.permissionCodes.includes(permiso)
export const esAdmin = (u: Usuario) => tiene(u, PERMISO_ADMIN)

/** Rol equivalente al de SIGMA, derivado de los permisos (las pantallas lo usan para mostrar u ocultar acciones). */
export function rolDe(u: Usuario): RolSitio {
	if (tiene(u, PERMISO_PUBLICAR)) return "administrador"
	return "editor"
}

const MENSAJES: Record<Accion, [string, string]> = {
	ver: [PERMISO_VER, "No tienes acceso al contenido del sitio."],
	editar: [PERMISO_EDITAR, "No tienes permiso para editar el contenido del sitio."],
	publicar: [PERMISO_PUBLICAR, "No tienes permiso para publicar. Pide a quien publica que lo haga."],
	administrar: [PERMISO_ADMIN, "No tienes permiso para cambiar la configuración del sitio."],
}

/** Lanza 403/404 si la persona no puede hacer `accion` en el sitio. Devuelve su rol. */
export async function assertAccesoSitio(u: Usuario, sitioId: number, accion: Accion): Promise<RolSitio> {
	const [permiso, mensaje] = MENSAJES[accion]
	if (!tiene(u, PERMISO_VER) || !tiene(u, permiso)) throw new SitioError(mensaje, 403)
	const fila = await consultarUno<{ id: number }>(
		`SELECT id FROM dbo.rv_sitio WHERE id = :sitioId AND deletedAt IS NULL`,
		{ sitioId },
	)
	if (!fila) throw new SitioError("El sitio no existe.", 404)
	return rolDe(u)
}

/** Sitio al que pertenece una página (404 si no existe o está borrada). */
export async function sitioDePagina(paginaId: number): Promise<number> {
	const fila = await consultarUno<{ sitio_id: number }>(
		`SELECT sitio_id FROM dbo.rv_sitio_pagina WHERE id = :paginaId AND deletedAt IS NULL`,
		{ paginaId },
	)
	if (!fila) throw new SitioError("La página no existe.", 404)
	return Number(fila.sitio_id)
}

/** Sitio al que pertenece un archivo (404 si no existe o está borrado). */
export async function sitioDeArchivo(archivoId: number): Promise<number> {
	const fila = await consultarUno<{ sitio_id: number }>(
		`SELECT sitio_id FROM dbo.rv_sitio_archivo WHERE id = :archivoId AND deletedAt IS NULL`,
		{ archivoId },
	)
	if (!fila) throw new SitioError("El archivo no existe.", 404)
	return Number(fila.sitio_id)
}
