import { z } from 'zod/v3'
import { esCorreo } from '@redvida/bloques'

const texto = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Máximo ${max} caracteres.`)
    .nullish()
    .transform((v) => (v ? v : null))

/** Lo que puede cambiar quien administra el sitio. */
export const configSitioSchema = z.object({
  nombre: z.string().trim().min(3, 'El nombre es obligatorio.').max(200),
  nombreCorto: texto(50),
  descripcion: texto(500),
  contactoCorreo: texto(200).refine((v) => v === null || esCorreo(v), 'El correo de contacto no es válido.'),
  contactoTelefono: texto(100),
  contactoDireccion: texto(300),
  pieTexto: texto(1000),
  logoArchivoId: z.number().int().positive().nullish().transform((v) => v ?? null),
  tema: z.enum(['redvida']).default('redvida'),
})
export type ConfigSitio = z.output<typeof configSitioSchema>
