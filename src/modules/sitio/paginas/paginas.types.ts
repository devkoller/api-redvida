import { z } from 'zod/v3'
import { esSlugValido } from '@redvida/bloques'

const slug = z
  .string()
  .trim()
  .toLowerCase()
  .refine(esSlugValido, 'La dirección solo admite minúsculas sin acentos, números y guiones (p. ej. "archivo-de-tramite").')

export const crearPaginaSchema = z.object({
  titulo: z.string().trim().min(1, 'El título es obligatorio.').max(300),
  /** Si se omite, se genera del título. */
  slug: slug.optional(),
  padreId: z.number().int().positive().nullish().transform((v) => v ?? null),
  enMenu: z.boolean().default(true),
  esInicio: z.boolean().default(false),
  /** RedVida: 'noticia' crea una noticia (autor, fecha, portada). La narrativa no se crea desde el panel. */
  plantilla: z.enum(['noticia']).nullish().transform((v) => v ?? null),
})
/** `plantilla` opcional para quien llama desde código (scripts); la ruta siempre lo trae. */
export type CrearPagina = Omit<z.output<typeof crearPaginaSchema>, 'plantilla'> & { plantilla?: 'noticia' | null }

export const estructuraSchema = z
  .object({
    tituloMenu: z.string().trim().min(1, 'La etiqueta del menú es obligatoria.').max(150).optional(),
    slug: slug.optional(),
    enMenu: z.boolean().optional(),
    esInicio: z.literal(true).optional(),
  })
  .refine((v) => Object.values(v).some((x) => x !== undefined), 'No hay cambios.')
export type Estructura = z.output<typeof estructuraSchema>

export const moverSchema = z.object({
  padreId: z.number().int().positive().nullable(),
  /** Posición entre los hermanos (0 = primera). */
  indice: z.number().int().min(0).max(10_000),
})

export const guardarSchema = z.object({
  titulo: z.string().trim().min(1, 'El título es obligatorio.').max(300),
  descripcion: z.string().trim().max(500).nullish().transform((v) => v || null),
  /** Se valida con @redvida/bloques en el service. */
  bloques: z.unknown(),
  nota: z.string().trim().max(500).nullish().transform((v) => v || null),
  /** Versión sobre la que se editó: si alguien guardó otra mientras tanto, 409 (no se pisa). */
  basadaEnVersionId: z.number().int().positive().nullable(),
  /** RedVida (026): autor que se muestra, fecha de la nota y portada / imagen al compartir. */
  firma: z.string().trim().max(200).nullish().transform((v) => v || null),
  fechaNota: z
    .string()
    .trim()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'La fecha debe ser AAAA-MM-DD.')
    .nullish()
    .or(z.literal(''))
    .transform((v) => v || null),
  imagenId: z.number().int().positive().nullish().transform((v) => v ?? null),
})
/** Los datos de noticia (026) son opcionales para quien llama desde código. */
export type Guardar = Omit<z.output<typeof guardarSchema>, 'firma' | 'fechaNota' | 'imagenId'> & {
  firma?: string | null
  fechaNota?: string | null
  imagenId?: number | null
}

const motivo = z.string().trim().min(5, 'Escribe el motivo (mínimo 5 caracteres).').max(500)

export const publicarSchema = z.object({
  motivo,
  /** La versión que la persona revisó: si el borrador cambió desde entonces, 409. */
  versionId: z.number().int().positive(),
})

export const despublicarSchema = z.object({ motivo })

export const eliminarSchema = z.object({ motivo: motivo.optional() })

export const restaurarSchema = z.object({
  basadaEnVersionId: z.number().int().positive().nullable(),
  nota: z.string().trim().max(500).nullish().transform((v) => v || null),
})
