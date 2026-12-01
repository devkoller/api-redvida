import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import { environment } from "@/config/environment"

/**
 * URLs firmadas de corta vida para ver archivos (aún no publicados) desde el CMS.
 *
 * Por qué: la vista previa y la biblioteca muestran imágenes y PDF con <img src> y enlaces, y el
 * navegador no manda el header Authorization en esas peticiones. En lugar de exponer los
 * binarios sin auth, la API entrega una firma HMAC por sitio con caducidad (30 min) que el front
 * agrega a la URL. Sin firma válida, el endpoint exige el Bearer como cualquier otro.
 *
 * El secreto viene de SITIO_FIRMA_SECRETO; si no está, se genera uno al arrancar (las
 * firmas dejan de valer al reiniciar, lo cual solo obliga a recargar la pantalla).
 */
const DURACION_MS = 30 * 60 * 1000

const secreto = environment.sitio.firmaSecreto || randomBytes(32).toString('hex')

function calcular(sitioId: number, exp: number): string {
  return createHmac('sha256', secreto).update(`mic:${sitioId}:${exp}`).digest('base64url')
}

export interface FirmaArchivos {
  sitioId: number
  /** Epoch en milisegundos. */
  exp: number
  firma: string
}

export function firmarSitio(sitioId: number, ahora = Date.now()): FirmaArchivos {
  // Redondeado al minuto: varias pantallas abiertas comparten firma y el navegador reaprovecha caché.
  const exp = Math.ceil((ahora + DURACION_MS) / 60_000) * 60_000
  return { sitioId, exp, firma: calcular(sitioId, exp) }
}

export function verificarFirma(sitioId: number, exp: unknown, firma: unknown, ahora = Date.now()): boolean {
  const expNum = Number(exp)
  if (!Number.isFinite(expNum) || expNum < ahora || expNum > ahora + DURACION_MS + 120_000) return false
  if (typeof firma !== 'string' || firma.length === 0 || firma.length > 100) return false
  const esperada = Buffer.from(calcular(sitioId, expNum))
  const recibida = Buffer.from(firma)
  return esperada.length === recibida.length && timingSafeEqual(esperada, recibida)
}
