import type { FilaArchivo, FilaPagina, FilaRedireccion, FilaSitio } from './construir'

/** Filas de ejemplo con forma de las vistas MIC_v_, tomadas del menú real del SIA. */
export const SHA_CGCA = 'a'.repeat(64)
export const SHA_LOGO = 'b'.repeat(64)
export const SHA_BORRADOR = 'c'.repeat(64)
export const SHA_RESERVADO = 'd'.repeat(64)

export const sitio: FilaSitio = {
  sitio_id: 1,
  clave: 'sia',
  nombre: 'Sistema Institucional de Archivos',
  nombre_corto: 'SIA',
  descripcion: 'Gestión documental del OPD Hospital Civil de Guadalajara',
  dominio: 'sia.hcg.gob.mx',
  tema: 'institucional',
  contacto_correo: 'sistemadearchivo@hcg.gob.mx',
  contacto_telefono: '(33) 38 83 44 00 Ext. 49074',
  contacto_direccion: null,
  pie_texto: null,
  logo_sha256: SHA_LOGO,
  logo_extension: 'png',
  logo_alt: 'Logo SIA',
}

const texto = (t: string) => JSON.stringify({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: t }] }] })
const pag = (p: Partial<FilaPagina> & Pick<FilaPagina, 'pagina_id' | 'ruta' | 'titulo_menu'>): FilaPagina => ({
  padre_id: null,
  slug: p.ruta.split('/').pop() ?? p.ruta,
  orden: 10,
  en_menu: 1,
  es_inicio: 0,
  version_id: p.pagina_id * 100,
  titulo: p.titulo_menu,
  descripcion: null,
  bloques: '[]',
  publicada_en: '2026-10-06T10:30:00',
  ...p,
})

export const paginas: FilaPagina[] = [
  pag({ pagina_id: 1, ruta: 'inicio', titulo_menu: 'Inicio', es_inicio: 1, orden: 10, bloques: `[{"id":"t","tipo":"texto","contenido":${texto('El Sistema Institucional de Archivos del OPD Hospital Civil')}}]` }),
  pag({ pagina_id: 3, ruta: 'estructura-sia', titulo_menu: 'Estructura SIA', orden: 30 }),
  pag({ pagina_id: 6, padre_id: 3, ruta: 'estructura-sia/archivo-de-tramite', titulo_menu: 'Archivo de Trámite', orden: 10 }),
  pag({ pagina_id: 7, padre_id: 6, ruta: 'estructura-sia/archivo-de-tramite/transferencias-primarias', titulo_menu: 'Transferencias Primarias', orden: 10 }),
  pag({
    pagina_id: 15,
    ruta: 'cgca',
    titulo_menu: 'CGCA',
    titulo: 'Cuadro General de Clasificación Archivística',
    orden: 40,
    bloques: JSON.stringify([
      { id: 'd', tipo: 'documentos', modo: 'por_anio', grupos: [{ id: 'g', archivos: [{ archivoId: 10, vigente: true }, { archivoId: 99 }] }] },
      { id: 'l', tipo: 'tarjetas', elementos: [{ id: 'x', titulo: 'Trámite', enlace: { tipo: 'pagina', paginaId: 6 } }] },
      { id: 'roto', tipo: 'video', url: 'https://x' },
    ]),
  }),
  pag({ pagina_id: 20, ruta: 'oculta', titulo_menu: 'Oculta', en_menu: 0, orden: 90 }),
]

export const archivos: FilaArchivo[] = [
  { archivo_id: 10, sha256: SHA_CGCA, extension: 'pdf', mime: 'application/pdf', bytes: 9, nombre_descarga: 'CGCA 2026 V2.pdf', titulo: 'Cuadro General de Clasificación 2026', descripcion: null, anio: 2026, alt_texto: null, ancho: null, alto: null, solo_lectura: false },
  { archivo_id: 11, sha256: SHA_LOGO, extension: 'png', mime: 'image/png', bytes: 4, nombre_descarga: 'logo.png', titulo: 'Logo', descripcion: null, anio: null, alt_texto: null, ancho: 64, alto: 64, solo_lectura: false },
  { archivo_id: 12, sha256: SHA_RESERVADO, extension: 'pdf', mime: 'application/pdf', bytes: 9, nombre_descarga: 'Reservado.pdf', titulo: 'Documento de solo consulta', descripcion: null, anio: null, alt_texto: null, ancho: 612, alto: 792, solo_lectura: 1 },
]

export const redirecciones: FilaRedireccion[] = [
  { ruta_origen: 'estructura-sia/archivo-de-trámite', ruta_destino: 'estructura-sia/archivo-de-tramite' },
  { ruta_origen: 'inicio-viejo', ruta_destino: 'inicio' },
]
