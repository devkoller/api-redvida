import {
	DataTypes,
	type FindOptions,
	type Includeable,
	type Model,
	type ModelAttributeColumnOptions,
	type ModelStatic,
	type Sequelize,
} from "sequelize"

/**
 * Columna JSON sobre `NVARCHAR(MAX)`.
 *
 * SQL Server 2012 no tiene tipo JSON (el equivalente de `JSONB` de PostgreSQL)
 * y Sequelize no lo soporta para `mssql`, así que el objeto se serializa aquí:
 * al asignar se guarda el texto y al leer se devuelve el objeto ya parseado.
 * El resto del código sigue tratando el atributo como un objeto o arreglo.
 *
 * Límites que hay que tener presentes:
 * - No se puede filtrar ni indexar por el contenido (no existe `JSON_VALUE`
 *   en 2012). Si hace falta buscar dentro, se filtra en memoria.
 * - En SQL directo (`sequelize.query`) el valor llega como **texto**: usar
 *   `parsearJson()`. En consultas de modelo con `raw: true` no hace falta:
 *   `registrarParseoJsonRaw()` lo parsea en un hook `afterFind`.
 */
export function columnaJson(
	campo: string,
	opciones: { allowNull: boolean; defaultValue?: object | unknown[] },
): ModelAttributeColumnOptions {
	const definicion = {
		// Marca propia: la lee `registrarParseoJsonRaw` para saber qué columnas parsear.
		esJson: true,
		type: DataTypes.TEXT,
		allowNull: opciones.allowNull,
		// El default va ya serializado: Sequelize lo asigna sin pasar por el setter.
		...(opciones.defaultValue !== undefined
			? { defaultValue: JSON.stringify(opciones.defaultValue) }
			: {}),
		get(this: { getDataValue(clave: string): unknown }) {
			return parsearJson(this.getDataValue(campo))
		},
		set(this: { setDataValue(clave: string, valor: unknown): void }, valor: unknown) {
			this.setDataValue(campo, valor === null || valor === undefined ? null : JSON.stringify(valor))
		},
	}
	return definicion as ModelAttributeColumnOptions
}

/** Convierte el texto que devuelve SQL Server en objeto; deja pasar lo que ya lo sea. */
export function parsearJson<T = unknown>(valor: unknown): T | null {
	if (valor === null || valor === undefined) return null
	if (typeof valor !== "string") return valor as T
	try {
		return JSON.parse(valor) as T
	} catch {
		return null
	}
}

/** Dirección IP (IPv4 o IPv6, hasta 45 caracteres). Sustituye a `INET` de PostgreSQL. */
export const TIPO_IP = DataTypes.STRING(45)

type Fila = Record<string, unknown>

const camposJsonDe = (modelo: ModelStatic<Model>): string[] =>
	Object.entries(modelo.rawAttributes)
		.filter(([, atributo]) => (atributo as { esJson?: boolean }).esJson === true)
		.map(([nombre]) => nombre)

function parsearFila(fila: Fila, modelo: ModelStatic<Model>, prefijo: string, incluidos?: Includeable[]) {
	for (const campo of camposJsonDe(modelo)) {
		const clave = `${prefijo}${campo}`
		if (typeof fila[clave] === "string") fila[clave] = parsearJson(fila[clave])
	}
	for (const incluido of incluidos ?? []) {
		if (typeof incluido !== "object" || !("model" in incluido) || !incluido.model) continue
		const alias = (incluido as { as?: string }).as ?? incluido.model.name
		parsearFila(fila, incluido.model as ModelStatic<Model>, `${prefijo}${alias}.`, incluido.include)
	}
}

/**
 * Las consultas con `raw: true` esquivan los getters del modelo, así que las
 * columnas JSON llegarían como texto. Este hook las parsea después de cada
 * `find*`, solo cuando la consulta es cruda (si no, ya lo hace el getter).
 */
export function registrarParseoJsonRaw(sequelize: Sequelize): void {
	for (const modelo of Object.values(sequelize.models) as ModelStatic<Model>[]) {
		// Se registra en TODOS los modelos, no solo en los que tienen columnas JSON:
		// un modelo sin ellas puede incluir a otro que sí (raw + include).
		modelo.addHook("afterFind", (resultado: unknown, opciones: FindOptions) => {
			if (!opciones.raw || !resultado) return
			const filas = (Array.isArray(resultado) ? resultado : [resultado]) as Fila[]
			for (const fila of filas) parsearFila(fila, modelo, "", opciones.include as Includeable[] | undefined)
		})
	}
}
