import { randomBytes } from "node:crypto"
import * as Sequelize from "sequelize"
import { DataTypes, Model, Optional } from "sequelize"

export type EstatusDonador =
	| "pre_registro"
	| "verificado"
	| "elegible"
	| "tipificado"
	| "disponible"
	| "suspendido"
	| "baja"

/** LGPDPPSO: cancelar un dato no lo borra de inmediato, pasa por bloqueo. */
export type CicloDato = "activo" | "bloqueado" | "suprimido"

/**
 * Identidad y contacto del donador.
 *
 * Es el lado *personal* de la separación identidad ↔ genética: el perfil HLA
 * vive en `rv_donador_hla` y se une por `codigo_registro`, nunca por `id`. El
 * motor de compatibilidad no toca esta tabla.
 */
export interface RV_DONADORAttributes {
	id: number
	/** `RVMX-` + 12 caracteres base32. Opaco, no derivado de dato personal alguno */
	codigo_registro: string

	nombre: string
	apellido_pat: string
	apellido_mat?: string | null
	fecha_nacimiento: string
	sexo_id: number
	curp: string
	/** Columnas reales que respaldan los campos virtuales cifrados. */
	curp_cifrado?: string | null
	curp_indice?: string | null
	email_cifrado?: string | null
	telefono_cifrado?: string | null
	celular_cifrado?: string | null
	direccion_cifrada?: string | null
	cifrado_en?: Date | null
	estado_civil_id?: number | null
	escolaridad_id?: number | null
	ocupacion_id?: number | null

	email: string
	/** SHA-256 del correo normalizado: permite unicidad y búsqueda sin descifrar */
	email_hash: string
	telefono?: string | null
	celular?: string | null

	direccion?: string | null
	codigo_postal?: string | null
	pais_id?: number | null
	estado_id?: number | null
	municipio_id?: number | null

	estatus: EstatusDonador
	email_verificado: boolean
	activo: boolean
	motivo_baja?: string | null

	ciclo_dato: CicloDato
	fecha_bloqueo?: Date | null
	fecha_supresion?: Date | null

	/** Qué versión del aviso estaba vigente cuando esta persona entregó sus datos */
	aviso_privacidad_id?: number | null

	/**
	 * Declaró estar dispuesta a donar a cualquier paciente compatible
	 * (sección 1 del cuestionario de elegibilidad). Se guarda con su fecha: el
	 * día que se le llame para una donación real, «¿lo aceptó, y cuándo?» tiene
	 * que responderse con un registro y no con una suposición.
	 */
	acepta_donar: boolean
	fecha_acepta_donar?: Date | null

	/**
	 * Datos clínicos. Se capturan en la toma de muestra, no en el registro en
	 * línea, por eso todos admiten NULL. Cada uno se justifica por sí mismo en
	 * el proceso de donación (ver `sql/11_config_cumplimiento.sql`).
	 */
	grupo_sanguineo?: string | null
	rh?: string | null
	peso_kg?: string | null
	cmv_serologia?: string | null
	fecha_datos_clinicos?: Date | null

	createdAt?: Date
	updatedAt?: Date
	deletedAt?: Date | null
}

import { cifrar, descifrar, indice } from "@/core/utils/cifrado"

/**
 * Define un atributo virtual respaldado por una columna cifrada.
 *
 * Leerlo descifra; escribirlo cifra y, si se indica `columnaIndice`, calcula
 * también el HMAC determinista que permite buscar por ese valor.
 *
 * Se hace en el modelo y no en el servicio a propósito: así ninguna consulta
 * puede olvidarse de descifrar, ni ningún alta guardar en claro por descuido.
 * El precio es que estos campos dejan de servir en un `where`, y por eso las
 * búsquedas van por la columna de índice.
 */
/** Columnas que respaldan el cifrado y nunca deben salir de la API. */
const COLUMNAS_INTERNAS = [
	"curp_cifrado",
	"curp_indice",
	"email_cifrado",
	"email_hash",
	"telefono_cifrado",
	"celular_cifrado",
	"direccion_cifrada",
] as const

const campoCifrado = (columnaCifrada: string, columnaIndice?: string) => ({
	type: DataTypes.VIRTUAL,
	get(this: Model): string | null {
		return descifrar(this.getDataValue(columnaCifrada as never) as unknown as string | null)
	},
	set(this: Model, valor: string | null) {
		this.setDataValue(columnaCifrada as never, cifrar(valor) as never)
		if (columnaIndice) {
			this.setDataValue(columnaIndice as never, indice(valor) as never)
		}
		// Un registro nuevo nace cifrado y hay que marcarlo como tal. Sin esto,
		// el script de migración lo trataría como pendiente en cada corrida y
		// volvería a cifrar un valor ya cifrado.
		this.setDataValue("cifrado_en" as never, new Date() as never)
	},
})

export type RV_DONADORPk = "id"
export type RV_DONADORId = RV_DONADOR[RV_DONADORPk]
export type RV_DONADOROptionalAttributes =
	| "id"
	| "codigo_registro"
	| "apellido_mat"
	| "estado_civil_id"
	| "escolaridad_id"
	| "ocupacion_id"
	| "curp_cifrado"
	| "curp_indice"
	| "email_cifrado"
	| "telefono_cifrado"
	| "celular_cifrado"
	| "direccion_cifrada"
	| "cifrado_en"
	| "telefono"
	| "celular"
	| "direccion"
	| "codigo_postal"
	| "pais_id"
	| "estado_id"
	| "municipio_id"
	| "estatus"
	| "email_verificado"
	| "activo"
	| "motivo_baja"
	| "ciclo_dato"
	| "fecha_bloqueo"
	| "fecha_supresion"
	| "aviso_privacidad_id"
	| "acepta_donar"
	| "fecha_acepta_donar"
	| "grupo_sanguineo"
	| "rh"
	| "peso_kg"
	| "cmv_serologia"
	| "fecha_datos_clinicos"
	| "createdAt"
	| "updatedAt"
	| "deletedAt"
export type RV_DONADORCreationAttributes = Optional<
	RV_DONADORAttributes,
	RV_DONADOROptionalAttributes
>

const ALFABETO_BASE32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567"

/**
 * Identificador opaco del donador: `RVMX-` + 12 caracteres base32 (RFC 4648).
 * No se deriva del id ni de ningún dato personal. 32 símbolos = 5 bits, así
 * que `& 31` sobre un byte aleatorio es uniforme (sin sesgo de módulo).
 */
export function generarCodigoRegistro(): string {
	const bytes = randomBytes(12)
	let codigo = "RVMX-"
	for (const byte of bytes) codigo += ALFABETO_BASE32[byte & 31]
	return codigo
}

export class RV_DONADOR
	extends Model<RV_DONADORAttributes, RV_DONADORCreationAttributes>
	implements RV_DONADORAttributes
{
	declare id: number
	declare codigo_registro: string
	declare nombre: string
	declare apellido_pat: string
	declare apellido_mat: string | null
	declare fecha_nacimiento: string
	declare sexo_id: number
	/**
	 * Campos sensibles.
	 *
	 * `curp`, `email`, `telefono`, `celular` y `direccion` son **virtuales**: no
	 * existen como tales en la base. Leerlos descifra la columna `*_cifrado` y
	 * escribirlos la cifra, de modo que el resto de la aplicación sigue tratando
	 * con texto legible sin saber que hay cifrado de por medio.
	 *
	 * La consecuencia que hay que tener presente: **no se pueden usar en un
	 * `where`**. Para buscar por CURP se filtra por `curp_indice` y por correo
	 * con `email_hash`; ambos son deterministas y están indexados.
	 */
	declare curp: string
	declare curp_cifrado: string | null
	declare curp_indice: string | null
	declare email_cifrado: string | null
	declare telefono_cifrado: string | null
	declare celular_cifrado: string | null
	declare direccion_cifrada: string | null
	declare cifrado_en: Date | null
	declare estado_civil_id: number | null
	declare escolaridad_id: number | null
	declare ocupacion_id: number | null
	declare email: string
	declare email_hash: string
	declare telefono: string | null
	declare celular: string | null
	declare direccion: string | null
	declare codigo_postal: string | null
	declare pais_id: number | null
	declare estado_id: number | null
	declare municipio_id: number | null
	declare estatus: EstatusDonador
	declare email_verificado: boolean
	declare activo: boolean
	declare motivo_baja: string | null
	declare ciclo_dato: CicloDato
	declare fecha_bloqueo: Date | null
	declare fecha_supresion: Date | null
	declare aviso_privacidad_id: number | null
	declare acepta_donar: boolean
	declare fecha_acepta_donar: Date | null
	declare grupo_sanguineo: string | null
	declare rh: string | null
	// DECIMAL: el driver de SQL Server puede devolverlo como number o string
	// según la ruta de lectura; se declara string por prudencia.
	declare peso_kg: string | null
	declare cmv_serologia: string | null
	declare fecha_datos_clinicos: Date | null
	declare createdAt: Date
	declare updatedAt: Date
	declare deletedAt: Date | null

	static initModel(sequelize: Sequelize.Sequelize): typeof RV_DONADOR {
		return RV_DONADOR.init(
			{
				id: {
					autoIncrement: true,
					type: DataTypes.INTEGER,
					allowNull: false,
					primaryKey: true,
				},
				codigo_registro: {
					type: DataTypes.STRING(20),
					allowNull: false,
					// Se genera en Node (`generarCodigoRegistro`). SQL Server no permite
					// funciones con NEWID()/RAND() dentro de una UDF escalar, así que no hay
					// equivalente de `fn_generar_codigo_registro()` de PostgreSQL; la
					// columna sí tiene un DEFAULT con NEWID() para altas por SQL directo
					// (carga masiva, scripts). El CHECK de formato y el índice único
					// protegen en cualquier caso.
					defaultValue: generarCodigoRegistro,
				},
				nombre: { type: DataTypes.STRING(50), allowNull: false },
				apellido_pat: { type: DataTypes.STRING(50), allowNull: false },
				apellido_mat: { type: DataTypes.STRING(50), allowNull: true },
				fecha_nacimiento: {
					// DATEONLY: una fecha de nacimiento no tiene hora y convertirla a
					// timestamp la desplazaría un día según la zona horaria.
					type: DataTypes.DATEONLY,
					allowNull: false,
				},
				sexo_id: {
					type: DataTypes.INTEGER,
					allowNull: false,
					references: { model: "rv_cat_sexo", key: "id" },
				},
				curp: campoCifrado("curp_cifrado", "curp_indice"),
				curp_cifrado: { type: DataTypes.TEXT, allowNull: true },
				curp_indice: { type: DataTypes.STRING(64), allowNull: true },
				estado_civil_id: {
					type: DataTypes.INTEGER,
					allowNull: true,
					references: { model: "rv_cat_estado_civil", key: "id" },
				},
				escolaridad_id: {
					type: DataTypes.INTEGER,
					allowNull: true,
					references: { model: "rv_cat_escolaridad", key: "id" },
				},
				ocupacion_id: {
					type: DataTypes.INTEGER,
					allowNull: true,
					references: { model: "rv_cat_ocupacion", key: "id" },
				},
				email: campoCifrado("email_cifrado"),
				email_cifrado: { type: DataTypes.TEXT, allowNull: true },
				email_hash: { type: DataTypes.STRING(64), allowNull: false },
				telefono: campoCifrado("telefono_cifrado"),
				telefono_cifrado: { type: DataTypes.TEXT, allowNull: true },
				celular: campoCifrado("celular_cifrado"),
				celular_cifrado: { type: DataTypes.TEXT, allowNull: true },
				direccion: campoCifrado("direccion_cifrada"),
				direccion_cifrada: { type: DataTypes.TEXT, allowNull: true },
				cifrado_en: { type: DataTypes.DATE, allowNull: true },
				codigo_postal: { type: DataTypes.STRING(10), allowNull: true },
				pais_id: { type: DataTypes.INTEGER, allowNull: true },
				estado_id: { type: DataTypes.INTEGER, allowNull: true },
				municipio_id: { type: DataTypes.INTEGER, allowNull: true },
				estatus: {
					type: DataTypes.STRING(20),
					allowNull: false,
					defaultValue: "pre_registro",
				},
				email_verificado: {
					type: DataTypes.BOOLEAN,
					allowNull: false,
					defaultValue: false,
				},
				activo: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
				motivo_baja: { type: DataTypes.STRING(255), allowNull: true },
				ciclo_dato: {
					type: DataTypes.STRING(15),
					allowNull: false,
					defaultValue: "activo",
				},
				fecha_bloqueo: { type: DataTypes.DATE, allowNull: true },
				fecha_supresion: { type: DataTypes.DATE, allowNull: true },
				aviso_privacidad_id: {
					type: DataTypes.INTEGER,
					allowNull: true,
					references: { model: "rv_aviso_privacidad", key: "id" },
				},
				acepta_donar: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
				fecha_acepta_donar: { type: DataTypes.DATE, allowNull: true },
				grupo_sanguineo: { type: DataTypes.STRING(3), allowNull: true },
				rh: { type: DataTypes.STRING(1), allowNull: true },
				peso_kg: { type: DataTypes.DECIMAL(5, 2), allowNull: true },
				cmv_serologia: { type: DataTypes.STRING(15), allowNull: true },
				fecha_datos_clinicos: { type: DataTypes.DATE, allowNull: true },
			},
			{
				sequelize,
				tableName: "rv_donador",
				timestamps: true,
				paranoid: true,
			},
		)
	}


	/**
	 * Representación JSON del donador.
	 *
	 * Elimina las columnas crudas del cifrado. No es cosmética: además del texto
	 * cifrado, **`curp_indice` y `email_hash` son identificadores seudónimos
	 * estables**. Quien los recibiera podría correlacionar a la misma persona
	 * entre respuestas, o comprobar si una CURP concreta está en el padrón
	 * comparando hashes, sin necesitar ninguna llave.
	 *
	 * Se hace aquí, en el modelo, para que valga para todos los endpoints
	 * presentes y futuros. Las consultas con `raw: true` esquivan este método:
	 * en esos casos hay que seleccionar los atributos a mano.
	 */
	override toJSON(): Record<string, unknown> {
		const datos = super.toJSON() as unknown as Record<string, unknown>

		for (const columna of COLUMNAS_INTERNAS) delete datos[columna]
		return datos
	}

	static associate(db: any): void {
		RV_DONADOR.belongsTo(db.RV_CAT_SEXO, { foreignKey: "sexo_id", as: "sexo" })
		RV_DONADOR.belongsTo(db.RV_CAT_ESTADO_CIVIL, {
			foreignKey: "estado_civil_id",
			as: "estadoCivil",
		})
		RV_DONADOR.belongsTo(db.RV_CAT_ESCOLARIDAD, {
			foreignKey: "escolaridad_id",
			as: "escolaridad",
		})
		RV_DONADOR.belongsTo(db.RV_CAT_OCUPACION, { foreignKey: "ocupacion_id", as: "ocupacion" })
		// `pais_id`/`estado_id`/`municipio_id` guardan `codigo_ld1/2/3` de
		// `hcg_produccion` (otra base): no hay FK ni asociación posible.
		RV_DONADOR.belongsTo(db.RV_AVISO_PRIVACIDAD, {
			foreignKey: "aviso_privacidad_id",
			as: "avisoPrivacidad",
		})

		RV_DONADOR.hasMany(db.RV_DONADOR_OTP, { foreignKey: "donador_id", as: "otps" })
		RV_DONADOR.hasMany(db.RV_ELEGIBILIDAD, { foreignKey: "donador_id", as: "elegibilidades" })
		RV_DONADOR.hasMany(db.RV_CONSENTIMIENTO, {
			foreignKey: "donador_id",
			as: "consentimientos",
		})
		RV_DONADOR.hasMany(db.RV_MUESTRA, { foreignKey: "donador_id", as: "muestras" })
		// El vínculo con el perfil HLA es por `codigo_registro`, no por `id`:
		// es la separación identidad ↔ genética expresada en el modelo.
		RV_DONADOR.hasMany(db.RV_DONADOR_HLA, {
			foreignKey: "codigo_registro",
			sourceKey: "codigo_registro",
			as: "perfilHla",
		})
	}
}

export default RV_DONADOR
