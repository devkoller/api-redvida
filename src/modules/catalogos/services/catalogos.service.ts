import { Op, Order, WhereOptions } from "sequelize"

import db from "@/config/db/redvida"
import produccion from "@/config/db/produccion"

/**
 * Lectura de catálogos con caché en memoria.
 *
 * Los catálogos casi no cambian y el frontend los pide en cada carga del
 * formulario de registro. Sin caché, cada visita al alta dispara siete
 * consultas que siempre devuelven lo mismo.
 *
 * La caché es por proceso y con TTL: no hay invalidación distribuida porque no
 * hace falta —un cambio de catálogo tarda como mucho el TTL en propagarse, y
 * los catálogos los edita un administrador, no el flujo público—. Si algún día
 * hay varias instancias y eso molesta, `invalidar()` está expuesto para
 * llamarse desde el módulo de administración.
 */

const TTL_MS = 10 * 60 * 1000

interface EntradaCache {
	datos: unknown
	expiraEn: number
}

const cache = new Map<string, EntradaCache>()

const leerCache = (clave: string): unknown | null => {
	const entrada = cache.get(clave)
	if (!entrada) return null
	if (Date.now() > entrada.expiraEn) {
		cache.delete(clave)
		return null
	}
	return entrada.datos
}

const escribirCache = (clave: string, datos: unknown): void => {
	cache.set(clave, { datos, expiraEn: Date.now() + TTL_MS })
}

/** Vacía la caché completa o solo las entradas de un catálogo. */
export const invalidar = (tipo?: string): void => {
	if (!tipo) {
		cache.clear()
		return
	}
	for (const clave of cache.keys()) {
		if (clave === tipo || clave.startsWith(`${tipo}:`)) cache.delete(clave)
	}
}

/** Segundos de `Cache-Control` que se anuncian al cliente. */
export const CACHE_MAX_AGE = Math.floor(TTL_MS / 1000)

interface DefinicionCatalogo {
	modelo: any
	atributos: string[]
	orden: Order
}

/**
 * Catálogos expuestos públicamente. Es una lista blanca a propósito: el `:tipo`
 * de la ruta viene del cliente y no debe poder alcanzar cualquier modelo.
 */
const CATALOGOS: Record<string, DefinicionCatalogo> = {
	sexo: {
		modelo: db.RV_CAT_SEXO,
		atributos: ["id", "clave", "nombre", "orden"],
		orden: [["orden", "ASC"], ["nombre", "ASC"]],
	},
	estado_civil: {
		modelo: db.RV_CAT_ESTADO_CIVIL,
		atributos: ["id", "clave", "nombre", "orden"],
		orden: [["orden", "ASC"], ["nombre", "ASC"]],
	},
	escolaridad: {
		modelo: db.RV_CAT_ESCOLARIDAD,
		atributos: ["id", "clave", "nombre", "orden"],
		orden: [["orden", "ASC"], ["nombre", "ASC"]],
	},
	ocupacion: {
		modelo: db.RV_CAT_OCUPACION,
		atributos: ["id", "clave", "nombre", "orden"],
		orden: [["orden", "ASC"], ["nombre", "ASC"]],
	},
	locus_hla: {
		modelo: db.RV_CAT_LOCUS_HLA,
		atributos: [
			"id",
			"clave",
			"nombre",
			"clase",
			"requerido_8_8",
			"requerido_10_10",
			"requerido_12_12",
			"orden",
		],
		orden: [["orden", "ASC"]],
	},
	motivo_inelegibilidad: {
		modelo: db.RV_CAT_MOTIVO_INELEGIBILIDAD,
		atributos: ["id", "clave", "descripcion", "tipo", "periodo_dias", "requiere_fecha", "orden"],
		orden: [["orden", "ASC"]],
	},
	clues: {
		modelo: db.RV_CAT_CLUES,
		atributos: ["id", "clues", "nombre", "institucion", "estado_id", "municipio_id", "es_centro_toma"],
		orden: [["nombre", "ASC"]],
	},
}

/**
 * Catálogos geográficos: viven en `hcg_produccion` (`ld1`/`ld2`/`ld3`), no en
 * las tablas `rv_cat_*`. Se siguen sirviendo con la forma `{ id, nombre, … }`
 * que ya espera el frontend; `id` es el `codigo_ldN` de origen y `clave` el
 * código oficial.
 */
const GEOGRAFICOS = ["pais"]

export const TIPOS_DISPONIBLES = [...Object.keys(CATALOGOS), ...GEOGRAFICOS]

/** Las filas de relleno de SIGMA (`[Sin Descripción]`, `[Sin Datos]`) no son opciones. */
const SIN_PLACEHOLDER = (campo: string): WhereOptions => ({ [campo]: { [Op.notLike]: "[[]%" } })

/** México es el caso de uso casi total: va primero, el resto alfabético. */
const CODIGO_MEXICO = 229

class CatalogosService {
	constructor() {
		this.listar = this.listar.bind(this)
		this.paises = this.paises.bind(this)
		this.municipiosPorEstado = this.municipiosPorEstado.bind(this)
		this.estadosPorPais = this.estadosPorPais.bind(this)
	}

	/** Todos los registros activos de un catálogo. */
	async listar(tipo: string): Promise<unknown[]> {
		if (tipo === "pais") return this.paises()

		const definicion = CATALOGOS[tipo]
		if (!definicion) throw new Error("Catalog not found")

		const enCache = leerCache(tipo)
		if (enCache) return enCache as unknown[]

		const filas = await definicion.modelo.findAll({
			attributes: definicion.atributos,
			where: { activo: true } as WhereOptions,
			order: definicion.orden,
			raw: true,
		})

		escribirCache(tipo, filas)
		return filas
	}

	/** Países (`ld1`), con México al frente. */
	async paises(): Promise<unknown[]> {
		const enCache = leerCache("pais")
		if (enCache) return enCache as unknown[]

		const filas = await produccion.LD1.findAll({
			attributes: ["codigo_ld1", "nombre_ld1", "cod_oficial_ld1"],
			where: SIN_PLACEHOLDER("nombre_ld1"),
			order: [["nombre_ld1", "ASC"]],
			raw: true,
		})

		const paises = filas
			.map((f) => ({
				id: f.codigo_ld1,
				clave: f.cod_oficial_ld1 ?? "",
				nombre: (f.nombre_ld1 ?? "").trim(),
				orden: f.codigo_ld1 === CODIGO_MEXICO ? 0 : 1,
			}))
			// "Mexico" sin acento en origen: se corrige solo en lo que se muestra.
			.map((p) => (p.id === CODIGO_MEXICO ? { ...p, nombre: "México" } : p))
			.sort((a, b) => a.orden - b.orden || a.nombre.localeCompare(b.nombre, "es"))

		escribirCache("pais", paises)
		return paises
	}

	/** Estados de un país (`ld2`) — el primer nivel del select dependiente. */
	async estadosPorPais(paisId: number): Promise<unknown[]> {
		const clave = `estado:pais:${paisId}`
		const enCache = leerCache(clave)
		if (enCache) return enCache as unknown[]

		const filas = await produccion.LD2.findAll({
			attributes: ["codigo_ld2", "codigo_ld1", "nombre_ld2", "cod_oficial_ld2"],
			where: { codigo_ld1: paisId, ...SIN_PLACEHOLDER("nombre_ld2") },
			order: [["nombre_ld2", "ASC"]],
			raw: true,
		})

		const estados = filas.map((f, indice) => ({
			id: f.codigo_ld2,
			pais_id: f.codigo_ld1,
			clave: f.cod_oficial_ld2 ?? "",
			nombre: (f.nombre_ld2 ?? "").trim(),
			orden: indice,
		}))

		escribirCache(clave, estados)
		return estados
	}

	/** Municipios de un estado (`ld3`) — el segundo nivel del select dependiente. */
	async municipiosPorEstado(estadoId: number): Promise<unknown[]> {
		const clave = `municipio:estado:${estadoId}`
		const enCache = leerCache(clave)
		if (enCache) return enCache as unknown[]

		const filas = await produccion.LD3.findAll({
			attributes: ["codigo_ld3", "codigo_ld2", "nombre_ld3", "cod_oficial_ld3"],
			where: { codigo_ld2: estadoId, ...SIN_PLACEHOLDER("nombre_ld3") },
			order: [["nombre_ld3", "ASC"]],
			raw: true,
		})

		const municipios = filas.map((f) => ({
			id: f.codigo_ld3,
			estado_id: f.codigo_ld2,
			clave: f.cod_oficial_ld3 ?? "",
			nombre: (f.nombre_ld3 ?? "").trim(),
		}))

		escribirCache(clave, municipios)
		return municipios
	}
}

export default new CatalogosService()
