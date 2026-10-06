import * as Sequelize from "sequelize"
import { DataTypes, Model, Optional } from "sequelize"

export type TipoArco =
	| "acceso"
	| "rectificacion"
	| "cancelacion"
	| "oposicion"
	| "portabilidad"
	| "revocacion"

export type EstatusArco =
	| "recibida"
	| "en_analisis"
	| "prevencion"
	| "procedente"
	| "improcedente"
	| "atendida"

/**
 * Ejercicio de derechos ARCO del titular.
 *
 * `fecha_limite_respuesta` no es decorativa: la ley fija plazos y el panel debe
 * alertar cuando una solicitud se acerca al vencimiento. Es la diferencia entre
 * cumplir y ser sancionado.
 */
export interface RV_SOLICITUD_ARCOAttributes {
	id: string
	/** Folio público que se le entrega al titular */
	folio: string
	/** NULL mientras no se acredite al titular */
	donador_id?: number | null
	tipo: TipoArco

	solicitante_nombre: string
	solicitante_email: string
	solicitante_telefono?: string | null
	/** Acreditación de identidad, en almacenamiento cifrado */
	identificacion_path?: string | null
	descripcion: string

	estatus: EstatusArco
	/** Inicia el cómputo del plazo legal */
	fecha_solicitud: Date
	fecha_limite_respuesta: string
	fecha_respuesta?: Date | null
	respuesta?: string | null
	usuario_atiende?: number | null

	createdAt?: Date
	updatedAt?: Date
	deletedAt?: Date | null
}

export type RV_SOLICITUD_ARCOPk = "id"
export type RV_SOLICITUD_ARCOId = RV_SOLICITUD_ARCO[RV_SOLICITUD_ARCOPk]
export type RV_SOLICITUD_ARCOOptionalAttributes =
	| "id"
	| "donador_id"
	| "solicitante_telefono"
	| "identificacion_path"
	| "estatus"
	| "fecha_solicitud"
	| "fecha_respuesta"
	| "respuesta"
	| "usuario_atiende"
	| "createdAt"
	| "updatedAt"
	| "deletedAt"
export type RV_SOLICITUD_ARCOCreationAttributes = Optional<
	RV_SOLICITUD_ARCOAttributes,
	RV_SOLICITUD_ARCOOptionalAttributes
>

export class RV_SOLICITUD_ARCO
	extends Model<RV_SOLICITUD_ARCOAttributes, RV_SOLICITUD_ARCOCreationAttributes>
	implements RV_SOLICITUD_ARCOAttributes
{
	declare id: string
	declare folio: string
	declare donador_id: number | null
	declare tipo: TipoArco
	declare solicitante_nombre: string
	declare solicitante_email: string
	declare solicitante_telefono: string | null
	declare identificacion_path: string | null
	declare descripcion: string
	declare estatus: EstatusArco
	declare fecha_solicitud: Date
	declare fecha_limite_respuesta: string
	declare fecha_respuesta: Date | null
	declare respuesta: string | null
	declare usuario_atiende: number | null
	declare createdAt: Date
	declare updatedAt: Date
	declare deletedAt: Date | null

	static initModel(sequelize: Sequelize.Sequelize): typeof RV_SOLICITUD_ARCO {
		return RV_SOLICITUD_ARCO.init(
			{
				id: {
					autoIncrement: true,
					type: DataTypes.BIGINT,
					allowNull: false,
					primaryKey: true,
				},
				folio: { type: DataTypes.STRING(20), allowNull: false },
				donador_id: {
					type: DataTypes.INTEGER,
					allowNull: true,
					references: { model: "rv_donador", key: "id" },
				},
				tipo: { type: DataTypes.STRING(15), allowNull: false },
				solicitante_nombre: { type: DataTypes.STRING(200), allowNull: false },
				solicitante_email: { type: DataTypes.STRING(150), allowNull: false },
				solicitante_telefono: { type: DataTypes.STRING(30), allowNull: true },
				identificacion_path: { type: DataTypes.STRING(500), allowNull: true },
				descripcion: { type: DataTypes.TEXT, allowNull: false },
				estatus: {
					type: DataTypes.STRING(20),
					allowNull: false,
					defaultValue: "recibida",
				},
				fecha_solicitud: {
					type: DataTypes.DATE,
					allowNull: false,
					defaultValue: DataTypes.NOW,
				},
				fecha_limite_respuesta: { type: DataTypes.DATEONLY, allowNull: false },
				fecha_respuesta: { type: DataTypes.DATE, allowNull: true },
				respuesta: { type: DataTypes.TEXT, allowNull: true },
				usuario_atiende: {
					type: DataTypes.INTEGER,
					allowNull: true,
					references: { model: "rv_usuario", key: "id" },
				},
			},
			{
				sequelize,
				tableName: "rv_solicitud_arco",
				timestamps: true,
				paranoid: true,
			},
		)
	}

	static associate(db: any): void {
		RV_SOLICITUD_ARCO.belongsTo(db.RV_DONADOR, { foreignKey: "donador_id", as: "donador" })
		RV_SOLICITUD_ARCO.belongsTo(db.RV_USUARIO, {
			foreignKey: "usuario_atiende",
			as: "atendidaPor",
		})
		RV_SOLICITUD_ARCO.hasMany(db.RV_REVOCACION_CONSENTIMIENTO, {
			foreignKey: "solicitud_arco_id",
			as: "revocaciones",
		})
	}
}

export default RV_SOLICITUD_ARCO
