import * as Sequelize from "sequelize"
import { DataTypes, Model, Optional } from "sequelize"

export type AmbitoRegistro = "nacional" | "internacional"

/**
 * Registros con los que RedVidaMX puede federarse: el RNT que opera CENATRA a
 * nivel nacional, y WMDA a nivel internacional.
 *
 * `activo = false` en ambos hasta que exista la definición institucional
 * (bloqueante B-2). La tabla existe para no tener que migrar el esquema el día
 * que se resuelva: activar la federación será cambiar una fila.
 */
export interface RV_CAT_REGISTRO_EXTERNOAttributes {
	id: number
	clave: string
	nombre: string
	ambito: AmbitoRegistro
	/** Expresión regular que debe cumplir el identificador de este registro */
	formato_regex?: string | null
	descripcion?: string | null
	activo: boolean
	createdAt?: Date
	updatedAt?: Date
	deletedAt?: Date | null
}

export type RV_CAT_REGISTRO_EXTERNOPk = "id"
export type RV_CAT_REGISTRO_EXTERNOId = RV_CAT_REGISTRO_EXTERNO[RV_CAT_REGISTRO_EXTERNOPk]
export type RV_CAT_REGISTRO_EXTERNOOptionalAttributes =
	| "id"
	| "formato_regex"
	| "descripcion"
	| "activo"
	| "createdAt"
	| "updatedAt"
	| "deletedAt"
export type RV_CAT_REGISTRO_EXTERNOCreationAttributes = Optional<
	RV_CAT_REGISTRO_EXTERNOAttributes,
	RV_CAT_REGISTRO_EXTERNOOptionalAttributes
>

export class RV_CAT_REGISTRO_EXTERNO
	extends Model<RV_CAT_REGISTRO_EXTERNOAttributes, RV_CAT_REGISTRO_EXTERNOCreationAttributes>
	implements RV_CAT_REGISTRO_EXTERNOAttributes
{
	declare id: number
	declare clave: string
	declare nombre: string
	declare ambito: AmbitoRegistro
	declare formato_regex: string | null
	declare descripcion: string | null
	declare activo: boolean
	declare createdAt: Date
	declare updatedAt: Date
	declare deletedAt: Date | null

	static initModel(sequelize: Sequelize.Sequelize): typeof RV_CAT_REGISTRO_EXTERNO {
		return RV_CAT_REGISTRO_EXTERNO.init(
			{
				id: {
					autoIncrement: true,
					type: DataTypes.INTEGER,
					allowNull: false,
					primaryKey: true,
				},
				clave: { type: DataTypes.STRING(30), allowNull: false },
				nombre: { type: DataTypes.STRING(150), allowNull: false },
				ambito: { type: DataTypes.STRING(20), allowNull: false },
				formato_regex: { type: DataTypes.STRING(200), allowNull: true },
				descripcion: { type: DataTypes.STRING(500), allowNull: true },
				activo: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
			},
			{
				sequelize,
				tableName: "rv_cat_registro_externo",
				timestamps: true,
				paranoid: true,
			},
		)
	}

	static associate(db: any): void {
		RV_CAT_REGISTRO_EXTERNO.hasMany(db.RV_DONADOR_IDENTIFICADOR, {
			foreignKey: "registro_externo_id",
			as: "identificadores",
		})
	}
}

export default RV_CAT_REGISTRO_EXTERNO
