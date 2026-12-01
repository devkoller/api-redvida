/**
 * Permisos del constructor del sitio. Son los mismos del CMS anterior (011):
 * el rol `editor_contenido` y `admin` ya los tienen, así que no hace falta
 * migración de permisos.
 *
 *   cms:read     ver páginas, biblioteca y configuración del sitio
 *   cms:write    editar borradores, acomodar el menú y subir archivos
 *   cms:publish  publicar/despublicar y cambiar la configuración del sitio
 */
export const PERMISO_VER = "cms:read"
export const PERMISO_EDITAR = "cms:write"
export const PERMISO_PUBLICAR = "cms:publish"
/** Configuración del sitio (nombre, contacto, pie, logo). */
export const PERMISO_ADMIN = "cms:publish"

export const SITIO_VIEW = [PERMISO_VER]
export const SITIO_EDITAR = [PERMISO_EDITAR]
export const SITIO_PUBLICAR = [PERMISO_PUBLICAR]
export const SITIO_ADMIN = [PERMISO_ADMIN]
