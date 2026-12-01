import { Router } from 'express'
import { archivosRouter } from './archivos/archivos.routes'
import { paginasRouter } from './paginas/paginas.routes'
import { publicoRouter } from './publico/publico.routes'
import { vistasRouter } from './publico/vistas.routes'
import { noticiasRouter } from './noticias/noticias.routes'
import { publicacionesRouter } from './publicaciones/publicaciones.routes'
import { sitiosRouter } from './sitios/sitios.routes'

/**
 * Constructor de páginas del sitio, montado en `/v1/sitio`. Portado de Micrositios de SIGMA
 * Administrativo (CMS) y de `sia/api-sia` (lo público).
 *
 *   /v1/sitio/sitios/…, /paginas/…, /archivos/…   panel: exige sesión y permisos `cms:*`
 *   /v1/sitio/sitios/:id/noticias, /noticias/…    administrador de noticias
 *   /v1/sitio/sitios/:id/publicaciones            publicaciones del equipo
 *   /v1/sitio/vistas                              contador de vistas (POST público, acotado)
 *   /v1/sitio/publico/…                           sitio público: solo GET, sin sesión, y SOLO
 *                                                 lee las vistas rv_sitio_v_* (lo publicado)
 *
 * La única excepción controlada en lo privado es `/archivos/:id/contenido` con URL firmada de
 * corta vida, para la vista previa del panel.
 */
const router = Router()

router.use('/publico', publicoRouter)
router.use('/vistas', vistasRouter)
router.use('/sitios', sitiosRouter)
router.use('/', paginasRouter)
router.use('/', archivosRouter)
router.use('/', noticiasRouter)
router.use('/', publicacionesRouter)

export default router
