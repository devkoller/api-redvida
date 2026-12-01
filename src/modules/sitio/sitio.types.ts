import type { ClavePlantillaPagina, ExtensionArchivo } from '@redvida/bloques'

/** Lo que el middleware de auth deja en `req.sigmaAuth` (solo lo que usamos). */
export interface Usuario {
  /** Sigma_User.id como string (claim `sub`). */
  sub: string
  username: string
  displayName?: string
  permissionCodes: string[]
}

export type RolSitio = 'editor' | 'publicador' | 'administrador'
export type EstadoSitio = 'borrador' | 'activo' | 'inactivo'
export type EstadoPagina = 'borrador' | 'publicada' | 'con_cambios' | 'despublicada'

export interface Sitio {
  id: number
  clave: string
  nombre: string
  nombreCorto: string | null
  descripcion: string | null
  dominio: string | null
  tema: string
  logoArchivoId: number | null
  contactoCorreo: string | null
  contactoTelefono: string | null
  contactoDireccion: string | null
  pieTexto: string | null
  estado: EstadoSitio
  creadoPor: string
  createdAt: string | null
  updatedAt: string | null
}

export interface SitioResumen extends Sitio {
  /** Rol de quien consulta; 'admin' = entra por `.admin` sin ser miembro. */
  miRol: RolSitio | 'admin'
  paginas: number
  paginasPublicadas: number
  archivos: number
}

export interface Miembro {
  id: number
  sitioId: number
  userId: number
  username: string
  nombre: string
  rol: RolSitio
  otorgadoPor: string
  createdAt: string | null
}

export interface Pagina {
  id: number
  sitioId: number
  padreId: number | null
  slug: string
  ruta: string
  tituloMenu: string
  orden: number
  enMenu: boolean
  esInicio: boolean
  /** RedVida: plantilla de la página (`narrativa` = escena 3D, estructura fija); null = normal. */
  plantilla: ClavePlantillaPagina | null
  estado: EstadoPagina
  versionBorradorId: number | null
  versionPublicadaId: number | null
  borradorNumero: number | null
  publicadaNumero: number | null
  publicadaEn: string | null
  publicadaPor: string | null
  creadaPor: string
  updatedAt: string | null
}

export interface VersionResumen {
  id: number
  paginaId: number
  numero: number
  titulo: string
  origen: 'edicion' | 'restauracion' | 'importacion'
  restauradaDeId: number | null
  nota: string | null
  autor: string
  createdAt: string | null
  esBorrador: boolean
  esPublicada: boolean
}

export interface Version extends VersionResumen {
  descripcion: string | null
  /** 026: autor que se muestra, fecha de la nota (AAAA-MM-DD) y portada. */
  firma: string | null
  fechaNota: string | null
  imagenId: number | null
  esquemaVersion: number
  /** Bloques ya validados (salida de validarBloques). */
  bloques: unknown[]
}

export interface Archivo {
  id: number
  sitioId: number
  sha256: string
  nombreOriginal: string
  nombreDescarga: string
  titulo: string
  descripcion: string | null
  mime: string
  extension: ExtensionArchivo
  bytes: number
  anio: number | null
  etiquetas: string[]
  altTexto: string | null
  ancho: number | null
  alto: number | null
  /** Solo PDF (080): en el sitio se ve en el visor, sin descargar ni imprimir. */
  soloLectura: boolean
  driveIdOrigen: string | null
  subidoPor: string
  createdAt: string | null
  updatedAt: string | null
  /** Lo usa la versión publicada de una página publicada (o es el logo de un sitio activo). */
  publico: boolean
  /** Páginas (no borradas) cuyo borrador o versión publicada lo usa. */
  usos: number
}

export interface UsoArchivo {
  paginaId: number
  ruta: string
  tituloMenu: string
  enBorrador: boolean
  enPublicada: boolean
}
