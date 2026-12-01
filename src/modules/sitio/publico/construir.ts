import {
  bloqueSchema,
  extraerReferencias,
  sinAcentos,
  textoPlano,
  type ArchivoPublico,
  type Bloque,
  type BloqueEnColumna,
  type DocumentoRico,
  type ExtensionArchivo,
  type NodoMenu,
  type PaginaEnlace,
  type PaginaPublica,
  type ResultadoBusqueda,
  type ResumenNoticia,
  type ResumenPublicacion,
  type SitioPublico,
  clavePublicaciones,
} from '@redvida/bloques'

/**
 * La "foto" del sitio: todo lo publicado, armado en memoria a partir de las cuatro vistas
 * rv_sitio_v_* de la migración 024. Se recarga cada SITIO_CACHE_SEGUNDOS (ver foto.ts) y TODAS
 * las respuestas públicas salen de aquí: internet nunca pega directo contra las tablas.
 * Portado tal cual de `sia/api-sia/src/foto.ts`.
 *
 * Este archivo es puro (sin BD ni Express) para poder probarlo con filas de ejemplo.
 */

/* ── Filas tal como salen de las vistas (snake_case) ──────────────────────────────────────── */

export interface FilaSitio {
  sitio_id: number
  clave: string
  nombre: string
  nombre_corto: string | null
  descripcion: string | null
  dominio: string | null
  tema: string
  contacto_correo: string | null
  contacto_telefono: string | null
  contacto_direccion: string | null
  pie_texto: string | null
  logo_archivo_id?: number | null
  logo_sha256: string | null
  logo_extension: string | null
  logo_alt: string | null
}

export interface FilaPagina {
  pagina_id: number
  padre_id: number | null
  slug: string
  ruta: string
  titulo_menu: string
  orden: number
  en_menu: boolean | number
  es_inicio: boolean | number
  /** 025: plantilla de la página (`narrativa`); puede faltar si la 025 no corrió. */
  plantilla?: string | null
  /** 026: datos de noticia de la versión publicada (pueden faltar si la 026 no corrió). */
  firma?: string | null
  fecha_nota?: Date | string | null
  imagen_archivo_id?: number | null
  version_id: number
  titulo: string
  descripcion: string | null
  bloques: string
  publicada_en: Date | string | null
}

export interface FilaArchivo {
  archivo_id: number
  /** Ruta dentro de la biblioteca (STORAGE_SITIO). Nunca sale en una respuesta. */
  ruta_relativa?: string
  sha256: string
  extension: string
  mime: string
  bytes: number | string
  nombre_descarga: string
  titulo: string
  descripcion: string | null
  anio: number | null
  alt_texto: string | null
  ancho: number | null
  alto: number | null
  /** bit de la 080. */
  solo_lectura: boolean | number | null
}

export interface FilaRedireccion {
  ruta_origen: string
  ruta_destino: string
}

/* ── La foto ──────────────────────────────────────────────────────────────────────────────── */

export interface PaginaInterna {
  id: number
  padreId: number | null
  ruta: string
  tituloMenu: string
  orden: number
  enMenu: boolean
  esInicio: boolean
  plantilla: string | null
  firma: string | null
  /** AAAA-MM-DD. */
  fechaNota: string | null
  imagenId: number | null
  titulo: string
  descripcion: string | null
  publicadaEn: string | null
  bloques: Bloque[]
  /** Bloques que no validaron (no se sirven; se reportan en el log). */
  descartados: number
  archivoIds: number[]
  paginaIds: number[]
  /** Texto normalizado (sin acentos, minúsculas) para el buscador. */
  indice: string
}

export interface Foto {
  sitio: SitioPublico
  menu: NodoMenu[]
  paginasPorId: Map<number, PaginaInterna>
  paginasPorRuta: Map<string, PaginaInterna>
  inicio: PaginaInterna | null
  archivosPorId: Map<number, ArchivoPublico>
  archivosPorSha: Map<string, ArchivoPublico>
  /** sha256 → ruta en la biblioteca, para servir el binario. Interno: nunca se responde. */
  rutaPorSha: Map<string, string>
  /** archivoId → ruta de la primera página (en orden de menú) que lo usa. */
  usoDeArchivo: Map<number, string>
  redirecciones: Map<string, string>
  cargadaEn: number
  /** 028: publicaciones visibles (más recientes primero) y, por perfil, las de cada integrante. */
  articulos: ResumenPublicacion[]
  articulosPorPagina: Map<number, ResumenPublicacion[]>
}

/** Filas de las vistas rv_sitio_v_articulo y rv_sitio_v_articulo_autor (028). */
export interface FilaArticulo {
  articulo_id: number
  titulo: string
  autores: string | null
  medio: string | null
  anio: number | null
  tipo: string
  url: string
  doi: string | null
  resumen: string | null
}
export interface FilaArticuloAutor {
  articulo_id: number
  pagina_id: number
  orden: number
}

/** Agrega a la foto las publicaciones y sus integrantes (solo perfiles que estén en la foto). */
export function conPublicaciones(foto: Foto, articulos: FilaArticulo[], autores: FilaArticuloAutor[]): Foto {
  const porArticulo = new Map<number, FilaArticuloAutor[]>()
  for (const a of autores) porArticulo.set(Number(a.articulo_id), [...(porArticulo.get(Number(a.articulo_id)) ?? []), a])
  const lista: ResumenPublicacion[] = [...articulos]
    .sort((x, y) => (Number(y.anio) || 0) - (Number(x.anio) || 0) || Number(y.articulo_id) - Number(x.articulo_id))
    .map((a) => ({
      id: Number(a.articulo_id),
      titulo: a.titulo,
      autores: a.autores,
      medio: a.medio,
      anio: a.anio === null ? null : Number(a.anio),
      tipo: a.tipo,
      url: a.url,
      doi: a.doi,
      resumen: a.resumen,
      miembros: (porArticulo.get(Number(a.articulo_id)) ?? [])
        .sort((x, y) => Number(x.orden) - Number(y.orden))
        .map((x) => foto.paginasPorId.get(Number(x.pagina_id)))
        .filter((pg): pg is PaginaInterna => Boolean(pg))
        .map((pg) => ({ id: pg.id, ruta: pg.esInicio ? '' : pg.ruta, titulo: pg.tituloMenu })),
    }))
  const porPagina = new Map<number, ResumenPublicacion[]>()
  for (const pub of lista) for (const m of pub.miembros) porPagina.set(m.id, [...(porPagina.get(m.id) ?? []), pub])
  return { ...foto, articulos: lista, articulosPorPagina: porPagina }
}

/** Publicaciones de los bloques «Publicaciones» de una página y el conteo por perfil enlazado. */
export function publicacionesDe(foto: Foto, bloques: Array<Bloque | BloqueEnColumna>): {
  publicaciones: Record<string, ResumenPublicacion[]>
  conteo: Record<number, number>
} {
  const publicaciones: Record<string, ResumenPublicacion[]> = {}
  const conteo: Record<number, number> = {}
  const recorrer = (lista: Array<Bloque | BloqueEnColumna>) => {
    for (const b of lista) {
      if (b.tipo === 'publicaciones') {
        const clave = clavePublicaciones(b.autor?.paginaId)
        publicaciones[clave] = b.autor ? (foto.articulosPorPagina.get(b.autor.paginaId) ?? []) : foto.articulos
      }
      if (b.tipo === 'personas') {
        for (const p of b.elementos) {
          if (p.enlace?.tipo !== 'pagina') continue
          const n = foto.articulosPorPagina.get(p.enlace.paginaId)?.length ?? 0
          if (n > 0) conteo[p.enlace.paginaId] = n
        }
      }
      if (b.tipo === 'seccion') b.columnas.forEach((c) => recorrer(c.bloques))
    }
  }
  recorrer(bloques)
  return { publicaciones, conteo }
}

/** Ruta pedida por el navegador → clave de búsqueda: sin diagonales extremas, NFC, minúsculas. */
export function normalizarRuta(ruta: string): string {
  let r = ruta
  try {
    r = decodeURIComponent(ruta)
  } catch {
    /* ruta con % sueltos: se usa tal cual */
  }
  return r.normalize('NFC').trim().replace(/^\/+|\/+$/g, '').replace(/\/{2,}/g, '/').toLowerCase()
}

export function normalizarBusqueda(texto: string): string {
  return sinAcentos(texto).toLowerCase().replace(/\s+/g, ' ').trim()
}

const bool = (v: boolean | number | null | undefined) => v === true || v === 1

function fechaIso(v: Date | string | null): string | null {
  if (!v) return null
  const d = v instanceof Date ? v : new Date(v)
  if (Number.isNaN(d.getTime())) return null
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`
}

/** Columna `date` → AAAA-MM-DD (el driver la entrega como Date a medianoche UTC). */
function fechaDia(v: Date | string | null | undefined): string | null {
  if (!v) return null
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? null : v.toISOString().slice(0, 10)
  return /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : null
}

function aArchivo(f: FilaArchivo): ArchivoPublico {
  return {
    id: Number(f.archivo_id),
    sha256: f.sha256,
    extension: f.extension as ExtensionArchivo,
    mime: f.mime,
    bytes: Number(f.bytes),
    nombreDescarga: f.nombre_descarga,
    titulo: f.titulo,
    descripcion: f.descripcion,
    anio: f.anio,
    altTexto: f.alt_texto,
    ancho: f.ancho,
    alto: f.alto,
    // Solo aplica a PDF (el visor del sitio es de PDF); se omite cuando es falso.
    ...(f.extension === 'pdf' && Boolean(f.solo_lectura) ? { soloLectura: true } : {}),
  }
}

/**
 * Bloques guardados → solo los que validan. Por defensa: el CMS ya valida al guardar, pero si
 * alguien escribiera directo en la tabla, el sitio público no debe renderizar basura.
 */
export function bloquesValidos(json: string): { bloques: Bloque[]; descartados: number } {
  let crudo: unknown
  try {
    crudo = JSON.parse(json)
  } catch {
    return { bloques: [], descartados: 1 }
  }
  if (!Array.isArray(crudo)) return { bloques: [], descartados: 1 }
  const bloques: Bloque[] = []
  let descartados = 0
  for (const b of crudo) {
    const r = bloqueSchema.safeParse(b)
    if (r.success) bloques.push(r.data)
    else descartados++
  }
  return { bloques, descartados }
}

/** Todo el texto visible de los bloques, para el buscador. */
export function textoDeBloques(bloques: Array<Bloque | BloqueEnColumna>): string {
  const partes: string[] = []
  const doc = (d: DocumentoRico | undefined) => d && partes.push(textoPlano(d))
  for (const b of bloques) {
    switch (b.tipo) {
      case 'hero':
        partes.push(b.antetitulo ?? '', b.titulo, b.subtitulo ?? '')
        break
      case 'texto':
        doc(b.contenido)
        break
      case 'acordeon':
        partes.push(b.titulo ?? '')
        b.elementos.forEach((e) => {
          partes.push(e.titulo)
          doc(e.contenido)
        })
        break
      case 'personas':
        b.elementos.forEach((p) => {
          partes.push(p.nombre, p.cargo ?? '', p.resumen ?? '')
          doc(p.detalle)
        })
        break
      case 'documentos':
        partes.push(b.titulo ?? '', b.descripcion ?? '')
        b.grupos.forEach((g) => partes.push(g.titulo ?? '', ...g.archivos.map((a) => a.titulo ?? '')))
        break
      case 'galeria':
        partes.push(b.titulo ?? '', ...b.elementos.map((e) => e.pie ?? ''))
        break
      case 'tarjetas':
        partes.push(b.titulo ?? '', ...b.elementos.map((t) => `${t.titulo} ${t.descripcion ?? ''}`))
        break
      case 'boton':
        partes.push(b.texto)
        break
      case 'imagen':
        partes.push(b.pie ?? '')
        break
      case 'separador':
        break
      case 'cifras':
        partes.push(b.titulo ?? '', ...b.elementos.map((c) => `${c.valor} ${c.etiqueta} ${c.descripcion ?? ''}`))
        break
      case 'destacado':
        partes.push(b.titulo, b.texto ?? '', b.boton?.texto ?? '')
        break
      case 'cronologia':
        partes.push(b.titulo ?? '', ...b.elementos.map((e) => `${e.fecha} ${e.titulo} ${e.texto ?? ''}`))
        break
      case 'seccion':
        partes.push(b.titulo ?? '', ...b.columnas.map((c) => textoDeBloques(c.bloques)))
        break
    }
  }
  return partes.filter(Boolean).join(' ')
}

/** Árbol del menú: páginas con `en_menu`; una página oculta oculta también a sus hijas. */
export function construirMenu(paginas: PaginaInterna[]): NodoMenu[] {
  const porPadre = new Map<number | null, PaginaInterna[]>()
  for (const p of paginas) porPadre.set(p.padreId, [...(porPadre.get(p.padreId) ?? []), p])
  const armar = (padreId: number | null, profundidad: number): NodoMenu[] =>
    profundidad > 6
      ? []
      : (porPadre.get(padreId) ?? [])
          .filter((p) => p.enMenu)
          .sort((a, b) => a.orden - b.orden || a.id - b.id)
          .map((p) => ({ id: p.id, titulo: p.tituloMenu, ruta: p.esInicio ? '' : p.ruta, hijos: armar(p.id, profundidad + 1) }))
  return armar(null, 1)
}

export function construirFoto(
  sitio: FilaSitio,
  paginas: FilaPagina[],
  archivos: FilaArchivo[],
  redirecciones: FilaRedireccion[],
  ahora = Date.now(),
): Foto {
  const archivosPorId = new Map<number, ArchivoPublico>()
  const archivosPorSha = new Map<string, ArchivoPublico>()
  const rutaPorSha = new Map<string, string>()
  for (const f of archivos) {
    const a = aArchivo(f)
    archivosPorId.set(a.id, a)
    archivosPorSha.set(a.sha256, a)
    if (f.ruta_relativa) rutaPorSha.set(a.sha256, f.ruta_relativa)
  }

  const internas: PaginaInterna[] = paginas.map((f) => {
    const { bloques, descartados } = bloquesValidos(f.bloques)
    const refs = extraerReferencias(bloques)
    return {
      id: Number(f.pagina_id),
      padreId: f.padre_id === null ? null : Number(f.padre_id),
      ruta: f.ruta,
      tituloMenu: f.titulo_menu,
      orden: Number(f.orden),
      enMenu: bool(f.en_menu),
      esInicio: bool(f.es_inicio),
      plantilla: f.plantilla ?? null,
      firma: f.firma ?? null,
      fechaNota: fechaDia(f.fecha_nota),
      imagenId: f.imagen_archivo_id === null || f.imagen_archivo_id === undefined ? null : Number(f.imagen_archivo_id),
      titulo: f.titulo,
      descripcion: f.descripcion,
      publicadaEn: fechaIso(f.publicada_en),
      bloques,
      descartados,
      archivoIds: refs.archivoIds,
      paginaIds: refs.paginaIds,
      indice: normalizarBusqueda(`${f.titulo} ${f.titulo_menu} ${f.descripcion ?? ''} ${f.firma ?? ''} ${textoDeBloques(bloques)}`),
    }
  })

  const paginasPorId = new Map(internas.map((p) => [p.id, p]))
  const paginasPorRuta = new Map(internas.map((p) => [normalizarRuta(p.ruta), p]))
  const menu = construirMenu(internas)

  // Primer uso de cada archivo, en orden de menú (para enlazar resultados de búsqueda).
  const usoDeArchivo = new Map<number, string>()
  const enOrden = [...internas].sort((a, b) => a.ruta.localeCompare(b.ruta))
  for (const p of enOrden) for (const id of p.archivoIds) if (!usoDeArchivo.has(id)) usoDeArchivo.set(id, p.ruta)

  const logo = sitio.logo_sha256 ? (archivosPorSha.get(sitio.logo_sha256) ?? null) : null

  return {
    sitio: {
      id: Number(sitio.sitio_id),
      clave: sitio.clave,
      nombre: sitio.nombre,
      nombreCorto: sitio.nombre_corto,
      descripcion: sitio.descripcion,
      dominio: sitio.dominio,
      tema: sitio.tema,
      contacto: { correo: sitio.contacto_correo, telefono: sitio.contacto_telefono, direccion: sitio.contacto_direccion },
      pieTexto: sitio.pie_texto,
      logo: logo ? { ...logo, altTexto: sitio.logo_alt ?? logo.altTexto } : null,
    },
    menu,
    paginasPorId,
    paginasPorRuta,
    inicio: internas.find((p) => p.esInicio) ?? null,
    archivosPorId,
    archivosPorSha,
    rutaPorSha,
    usoDeArchivo,
    redirecciones: new Map(redirecciones.map((r) => [normalizarRuta(r.ruta_origen), r.ruta_destino])),
    cargadaEn: ahora,
    articulos: [],
    articulosPorPagina: new Map(),
  }
}

/** Una página de la foto → el contrato `PaginaPublica` que renderiza sia-web. */
/** Páginas de origen de los bloques «Noticias» (también dentro de columnas). */
export function origenesDeNoticias(bloques: Array<Bloque | BloqueEnColumna>): number[] {
  const ids = new Set<number>()
  const recorrer = (lista: Array<Bloque | BloqueEnColumna>) => {
    for (const b of lista) {
      if (b.tipo === 'noticias') ids.add(b.origen.paginaId)
      if (b.tipo === 'seccion') b.columnas.forEach((c) => recorrer(c.bloques))
    }
  }
  recorrer(bloques)
  return [...ids]
}

/**
 * Noticias publicadas bajo cada origen (hijas con plantilla `noticia`), de la más reciente a la
 * más antigua: por fecha de la nota y, si no tiene, por fecha de publicación. Devuelve también
 * las portadas, que la página que las lista necesita en su mapa de archivos.
 */
export function noticiasDe(foto: Foto, origenes: number[]): { noticias: Record<number, ResumenNoticia[]>; archivos: Record<number, ArchivoPublico> } {
  const noticias: Record<number, ResumenNoticia[]> = {}
  const archivos: Record<number, ArchivoPublico> = {}
  for (const origen of origenes) {
    const fecha = (n: PaginaInterna) => n.fechaNota ?? n.publicadaEn?.slice(0, 10) ?? ''
    noticias[origen] = [...foto.paginasPorId.values()]
      .filter((n) => n.padreId === origen && n.plantilla === 'noticia')
      .sort((a, b) => fecha(b).localeCompare(fecha(a)) || (b.publicadaEn ?? '').localeCompare(a.publicadaEn ?? '') || b.id - a.id)
      .slice(0, 24)
      .map((n) => {
        const imagen = n.imagenId ? foto.archivosPorId.get(n.imagenId) : undefined
        if (imagen) archivos[imagen.id] = imagen
        return { id: n.id, ruta: n.ruta, titulo: n.titulo, resumen: n.descripcion, firma: n.firma, fecha: fecha(n) || null, imagenId: imagen ? imagen.id : null }
      })
  }
  return { noticias, archivos }
}

export function aPaginaPublica(foto: Foto, p: PaginaInterna): PaginaPublica {
  const ancestros: PaginaEnlace[] = []
  const vistos = new Set<number>([p.id])
  let actual = p.padreId
  while (actual !== null && !vistos.has(actual)) {
    vistos.add(actual)
    const padre = foto.paginasPorId.get(actual)
    if (!padre) break
    ancestros.unshift({ id: padre.id, ruta: padre.esInicio ? '' : padre.ruta, titulo: padre.tituloMenu })
    actual = padre.padreId
  }
  const archivos: Record<number, ArchivoPublico> = {}
  for (const id of p.archivoIds) {
    const a = foto.archivosPorId.get(id)
    if (a) archivos[id] = a
  }
  const portada = p.imagenId ? foto.archivosPorId.get(p.imagenId) : undefined
  if (portada) archivos[portada.id] = portada
  const listas = noticiasDe(foto, origenesDeNoticias(p.bloques))
  Object.assign(archivos, listas.archivos)
  const pubs = publicacionesDe(foto, p.bloques)
  const paginas: Record<number, PaginaEnlace> = {}
  for (const id of p.paginaIds) {
    const destino = foto.paginasPorId.get(id)
    if (destino) paginas[id] = { id, ruta: destino.esInicio ? '' : destino.ruta, titulo: destino.tituloMenu }
  }
  return {
    id: p.id,
    ruta: p.esInicio ? '' : p.ruta,
    titulo: p.titulo,
    descripcion: p.descripcion,
    plantilla: p.plantilla,
    firma: p.firma,
    fechaNota: p.fechaNota,
    imagenId: portada ? portada.id : null,
    publicadaEn: p.publicadaEn,
    ancestros,
    bloques: p.bloques,
    archivos,
    paginas,
    ...(Object.keys(listas.noticias).length ? { noticias: listas.noticias } : {}),
    ...(Object.keys(pubs.publicaciones).length ? { publicaciones: pubs.publicaciones } : {}),
    ...(Object.keys(pubs.conteo).length ? { conteoPublicaciones: pubs.conteo } : {}),
  }
}

export type ResultadoRuta = { tipo: 'pagina'; pagina: PaginaPublica } | { tipo: 'redireccion'; destino: string } | { tipo: 'no_existe' }

/** Resuelve una ruta pedida: página, redirección o nada. La ruta vacía es la página de inicio. */
export function resolverRuta(foto: Foto, rutaPedida: string): ResultadoRuta {
  const ruta = normalizarRuta(rutaPedida)
  if (ruta === '') return foto.inicio ? { tipo: 'pagina', pagina: aPaginaPublica(foto, foto.inicio) } : { tipo: 'no_existe' }
  const p = foto.paginasPorRuta.get(ruta)
  if (p) {
    // La de inicio vive en "/", su ruta propia redirige ahí para no duplicar contenido.
    if (p.esInicio) return { tipo: 'redireccion', destino: '' }
    return { tipo: 'pagina', pagina: aPaginaPublica(foto, p) }
  }
  const destino = foto.redirecciones.get(ruta)
  if (destino !== undefined) {
    const d = foto.paginasPorRuta.get(normalizarRuta(destino))
    return { tipo: 'redireccion', destino: d?.esInicio ? '' : destino }
  }
  return { tipo: 'no_existe' }
}

/** Buscador del sitio: títulos y contenido de páginas, y títulos/nombres de archivos. */
export function buscar(foto: Foto, q: string, limite = 20): ResultadoBusqueda {
  const termino = normalizarBusqueda(q)
  if (termino.length < 2) return { paginas: [], archivos: [] }
  const palabras = termino.split(' ').filter(Boolean)
  const coincide = (texto: string) => palabras.every((w) => texto.includes(w))

  const paginas = [...foto.paginasPorId.values()]
    .map((p) => ({ p, enTitulo: coincide(normalizarBusqueda(`${p.titulo} ${p.tituloMenu}`)) }))
    .filter(({ p, enTitulo }) => enTitulo || coincide(p.indice))
    .sort((a, b) => Number(b.enTitulo) - Number(a.enTitulo) || a.p.ruta.localeCompare(b.p.ruta))
    .slice(0, limite)
    .map(({ p }) => ({ id: p.id, ruta: p.esInicio ? '' : p.ruta, titulo: p.titulo }))

  const archivos = [...foto.archivosPorId.values()]
    .filter((a) => coincide(normalizarBusqueda(`${a.titulo} ${a.nombreDescarga} ${a.descripcion ?? ''}`)))
    .sort((a, b) => (b.anio ?? 0) - (a.anio ?? 0) || a.titulo.localeCompare(b.titulo, 'es'))
    .slice(0, limite)
    .map((a) => {
      const ruta = foto.usoDeArchivo.get(a.id)
      const pagina = ruta !== undefined ? foto.paginasPorRuta.get(normalizarRuta(ruta)) : undefined
      return { ...a, paginaRuta: pagina ? (pagina.esInicio ? '' : pagina.ruta) : null }
    })

  return { paginas, archivos }
}

/** sitemap.xml con todas las páginas publicadas. */
export function sitemap(foto: Foto, baseUrl: string): string {
  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  const urls = [...foto.paginasPorId.values()]
    .sort((a, b) => Number(b.esInicio) - Number(a.esInicio) || a.ruta.localeCompare(b.ruta))
    .map((p) => {
      const loc = `${baseUrl.replace(/\/$/, '')}/${p.esInicio ? '' : p.ruta.split('/').map(encodeURIComponent).join('/')}`
      const lastmod = p.publicadaEn ? `<lastmod>${p.publicadaEn.slice(0, 10)}</lastmod>` : ''
      return `  <url><loc>${esc(loc)}</loc>${lastmod}</url>`
    })
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join('\n')}\n</urlset>\n`
}
