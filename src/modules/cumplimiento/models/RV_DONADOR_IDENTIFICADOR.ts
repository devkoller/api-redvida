import * as Sequelize from "sequelize"
import { DataTypes, Model, Optional } from "sequelize"

/**
 * Identificadores del donador en registros externos.
 *
 * Se vincula por `codigo_registro`, igual que el perfil HLA: un identificador
 * de intercambio no necesita conocer la identidad de la persona.
 *
 * Se modela como tabla y no como columnas de `rv_donador` para que incorporar
 * un registro nuevo no exija una migración. El día que se resuelva el
 * bloqueante B-2 basta con activar la fila del catálogo correspondiente.
 */
export interface RV_DONADOR_IDENTIFICADORAttributes {
	id: string
	codigo_registro: string
	registro_externo_id: number
	identificador: string
	/** Cuándo se comunicó al registro externo. NULL = solo asignado localmente */
	fecha_sincronizacion?: Date | null
	asignado_por?: number | null
	notas?: string | null
	createdAt?: Date
	updatedAt?: Date
	deletedAt?: Date | null
}

export type RV_DONADOR_IDENTIFICADORPk = "id"
export type RV_DONADOR_IDENTIFICADORId =
	RV_DONADOR_IDENTIFICADOR[RV_DONADOR_IDENTIFICADORPk]
export type RV_DONADOR_IDENTIFICADOROptionalAttributes =
	| "id"
	| "fecha_sincronizacion"
	| "asignado_por"
	| "notas"
	| "createdAt"
	| "updatedAt"
	| "deletedAt"
export type RV_DONADOR_IDENTIFICADORCreationAttributes = Optional<
	RV_DONADOR_IDENTIFICADORAttributes,
	RV_DONADOR_IDENTIFICADOROptionalAttributes
>

export class RV_DONADOR_IDENTIFICADOR
	extends Model<
		RV_DONADOR_IDENTIFICADORAttributes,
		RV_DONADOR_IDENTIFICADORCreationAttributes
	>
	implements RV_DONADOR_IDENTIFICADORAttributes
{
	declare id: string
	declare codigo_registro: string
	declare registro_externo_id: number
	declare identificador: string
	declare fecha_sincronizacion: Date | null
	declare asignado_por: number | null
	declare notas: string | null
	declare createdAt: Date
	declare updatedAt: Date
	declare deletedAt: Date | null

	static initModel(sequelize: Sequelize.Sequelize): typeof RV_DONADOR_IDENTIFICADOR {
		return RV_DONADOR_IDENTIFICADOR.init(
			{
				id: {
					autoIncrement: true,
					type: DataTypes.BIGINT,
					allowNull: false,
					primaryKey: true,
				},
				codigo_registro: {
					type: DataTypes.STRING(20),
					allowNull: false,
					references: { model: "rv_donador", key: "codigo_registro" },
				},
				registro_externo_id: {
					type: DataTypes.INTEGER,
					allowNull: false,
					references: { model: "rv_cat_registro_externo", key: "id" },
				},
				identificador: { type: DataTypes.STRING(50), allowNull: false },
				fecha_sincronizacion: { type: DataTypes.DATE, allowNull: true },
				asignado_por: {
					type: DataTypes.INTEGER,
					allowNull: true,
					references: { model: "rv_usuario", key: "id" },
				},
				notas: { type: DataTypes.STRING(500), allowNull: true },
			},
			{
				sequelize,
				tableName: "rv_donador_identificador",
				timestamps: true,
				paranoid: true,
			},
		)
	}

	static associate(db: any): void {
		RV_DONADOR_IDENTIFICADOR.belongsTo(db.RV_DONADOR, {
			foreignKey: "codigo_registro",
			targetKey: "codigo_registro",
			as: "donador",
		})
		RV_DONADOR_IDENTIFICADOR.belongsTo(db.RV_CAT_REGISTRO_EXTERNO, {
			foreignKey: "registro_externo_id",
			as: "registroExterno",
		})
	}
}

export default RV_DONADOR_IDENTIFICADOR
