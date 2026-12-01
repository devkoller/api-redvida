/**
 * Cálculos puros sobre el árbol de páginas de un sitio (sin BD, con pruebas en arbol.test.ts).
 *
 * El árbol ES el menú: `padre_id` + `orden`. `ruta` (lo que pide la API pública) se deriva de
 * los slugs de los ancestros y se guarda desnormalizada; cuando cambia un slug o se mueve una
 * página, hay que recalcularla para TODO el subárbol. Eso lo resuelve `recalcularRutas`.
 */

export const PROFUNDIDAD_MAXIMA = 4
export const LARGO_MAXIMO_RUTA = 400

export interface NodoArbol {
  id: number
  padreId: number | null
  slug: string
  ruta: string
  orden: number
}

export type ErrorArbol =
  | { tipo: 'ciclo' }
  | { tipo: 'profundidad'; maximo: number }
  | { tipo: 'ruta_larga'; ruta: string }
  | { tipo: 'ruta_duplicada'; ruta: string; paginaId: number }
  | { tipo: 'padre_inexistente'; padreId: number }

export interface CambioRuta {
  id: number
  rutaAnterior: string
  rutaNueva: string
}

function porId(nodos: NodoArbol[]): Map<number, NodoArbol> {
  return new Map(nodos.map((n) => [n.id, n]))
}

/** Ancestros de `id`, de la raíz al padre. Detecta ciclos. */
export function ancestros(nodos: NodoArbol[], id: number): NodoArbol[] | { tipo: 'ciclo' } {
  const mapa = porId(nodos)
  const cadena: NodoArbol[] = []
  const vistos = new Set<number>([id])
  let actual = mapa.get(id)?.padreId ?? null
  while (actual !== null) {
    if (vistos.has(actual)) return { tipo: 'ciclo' }
    vistos.add(actual)
    const nodo = mapa.get(actual)
    if (!nodo) break
    cadena.unshift(nodo)
    actual = nodo.padreId
  }
  return cadena
}

/**
 * Aplica un cambio (nuevo slug y/o nuevo padre de `id`) y devuelve las rutas que cambian en
 * todo el árbol, o el primer error. No modifica la entrada.
 */
export function recalcularRutas(
  nodos: NodoArbol[],
  id: number,
  cambio: { slug?: string; padreId?: number | null },
): { ok: true; cambios: CambioRuta[] } | { ok: false; error: ErrorArbol } {
  const copia = nodos.map((n) => ({ ...n }))
  const mapa = porId(copia)
  const nodo = mapa.get(id)
  if (!nodo) return { ok: true, cambios: [] }
  if (cambio.slug !== undefined) nodo.slug = cambio.slug
  if (cambio.padreId !== undefined) {
    if (cambio.padreId !== null && !mapa.has(cambio.padreId)) {
      return { ok: false, error: { tipo: 'padre_inexistente', padreId: cambio.padreId } }
    }
    nodo.padreId = cambio.padreId
  }

  // Ciclo: el nuevo padre no puede ser la página ni uno de sus descendientes.
  const cadena = ancestros(copia, id)
  if (!Array.isArray(cadena)) return { ok: false, error: cadena }

  // Ruta de cada nodo a partir de sus ancestros (memoizado).
  const rutas = new Map<number, string>()
  const niveles = new Map<number, number>()
  const resolver = (n: NodoArbol, pila = new Set<number>()): string | null => {
    const hecha = rutas.get(n.id)
    if (hecha !== undefined) return hecha
    if (pila.has(n.id)) return null
    pila.add(n.id)
    let ruta = n.slug
    let nivel = 1
    if (n.padreId !== null) {
      const padre = mapa.get(n.padreId)
      if (padre) {
        const rutaPadre = resolver(padre, pila)
        if (rutaPadre === null) return null
        ruta = `${rutaPadre}/${n.slug}`
        nivel = (niveles.get(padre.id) ?? 1) + 1
      }
    }
    rutas.set(n.id, ruta)
    niveles.set(n.id, nivel)
    return ruta
  }

  const cambios: CambioRuta[] = []
  const usadas = new Map<string, number>()
  for (const n of copia) {
    const ruta = resolver(n)
    if (ruta === null) return { ok: false, error: { tipo: 'ciclo' } }
    if ((niveles.get(n.id) ?? 1) > PROFUNDIDAD_MAXIMA) return { ok: false, error: { tipo: 'profundidad', maximo: PROFUNDIDAD_MAXIMA } }
    if (ruta.length > LARGO_MAXIMO_RUTA) return { ok: false, error: { tipo: 'ruta_larga', ruta } }
    const otra = usadas.get(ruta)
    if (otra !== undefined) return { ok: false, error: { tipo: 'ruta_duplicada', ruta, paginaId: otra === id ? n.id : otra } }
    usadas.set(ruta, n.id)
    if (ruta !== n.ruta) cambios.push({ id: n.id, rutaAnterior: n.ruta, rutaNueva: ruta })
  }
  return { ok: true, cambios }
}

/** Ruta que tendría una página NUEVA bajo `padreId` (null = raíz). */
export function rutaNueva(nodos: NodoArbol[], padreId: number | null, slug: string): string {
  if (padreId === null) return slug
  const padre = nodos.find((n) => n.id === padreId)
  return padre ? `${padre.ruta}/${slug}` : slug
}

/** Nivel (1 = raíz) que tendría una página nueva bajo `padreId`. */
export function nivelBajo(nodos: NodoArbol[], padreId: number | null): number {
  if (padreId === null) return 1
  const cadena = ancestros(nodos, padreId)
  return Array.isArray(cadena) ? cadena.length + 2 : Number.POSITIVE_INFINITY
}

/** Descendientes de `id` (sin incluirlo). */
export function descendientes(nodos: NodoArbol[], id: number): number[] {
  const hijos = new Map<number, number[]>()
  for (const n of nodos) {
    if (n.padreId === null) continue
    hijos.set(n.padreId, [...(hijos.get(n.padreId) ?? []), n.id])
  }
  const salida: number[] = []
  const pila = [...(hijos.get(id) ?? [])]
  while (pila.length > 0) {
    const actual = pila.pop() as number
    salida.push(actual)
    pila.push(...(hijos.get(actual) ?? []))
  }
  return salida
}

/**
 * Nuevo orden de los hermanos al insertar `id` en la posición `indice` (0 = primero) bajo
 * `padreId`. Devuelve [id, orden] para TODOS los hermanos, numerados de 10 en 10 para dejar
 * aire a futuros reordenamientos manuales en la BD.
 */
export function reordenar(nodos: NodoArbol[], id: number, padreId: number | null, indice: number): Array<[number, number]> {
  const hermanos = nodos
    .filter((n) => n.padreId === padreId && n.id !== id)
    .sort((a, b) => a.orden - b.orden || a.id - b.id)
    .map((n) => n.id)
  const pos = Math.max(0, Math.min(indice, hermanos.length))
  hermanos.splice(pos, 0, id)
  return hermanos.map((hid, i) => [hid, (i + 1) * 10])
}

export function mensajeErrorArbol(e: ErrorArbol): string {
  switch (e.tipo) {
    case 'ciclo':
      return 'No puedes mover una página dentro de sí misma ni de una de sus subpáginas.'
    case 'profundidad':
      return `El menú admite como máximo ${e.maximo} niveles.`
    case 'ruta_larga':
      return 'La dirección de la página quedaría demasiado larga. Usa nombres cortos.'
    case 'ruta_duplicada':
      return `Ya existe otra página con la dirección /${e.ruta}.`
    case 'padre_inexistente':
      return 'La página superior no existe.'
  }
}
