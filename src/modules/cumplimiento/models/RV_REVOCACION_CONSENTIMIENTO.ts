import * as Sequelize from "sequelize"
import { DataTypes, Model, Optional } from "sequelize"

export type AlcanceRevocacion = "total" | "solo_contacto"

/**
 * Retiro del registro por parte del titular.
 *
 * **Efecto en cascada, garantizado por la base:** al marcar `procesada = TRUE`
 * con `alcance = 'total'`, el trigger `tg_rv_revocacion_cascada` pone al
 * donador en `ciclo_dato = 'bloqueado'` y `estatus = 'baja'`, y apaga
 * `disponible` en todos sus perfiles HLA. El donador desaparece de las
 * búsquedas de compatibilidad de inmediato.
 *
 * Que esté en la base y no en la aplicación es deliberado: una revocación no
 * puede depender de que un servicio se acuerde de hacer los tres UPDATE.
 */
export interface RV_REVOCACION_CONSENTIMIENTOAttributes {
	id: string
	donador_id: number
	solicitud_arco_id?: string | null
	alcance: AlcanceRevocacion
	motivo?: string | null
	fecha_revocacion: Date
	procesada: boolean
	procesada_por?: number | null
	fecha_procesamiento?: Date | null
	notificado_titular: boolean
	createdAt?: Date
	updatedAt?: Date
	deletedAt?: Date | null
}

export type RV_REVOCACION_CONSENTIMIENTOPk = "id"
export type RV_REVOCACION_CONSENTIMIENTOId =
	RV_REVOCACION_CONSENTIMIENTO[RV_REVOCACION_CONSENTIMIENTOPk]
export type RV_REVOCACION_CONSENTIMIENTOOptionalAttributes =
	| "id"
	| "solicitud_arco_id"
	| "motivo"
	| "fecha_revocacion"
	| "procesada"
	| "procesada_por"
	| "fecha_procesamiento"
	| "notificado_titular"
	| "createdAt"
	| "updatedAt"
	| "deletedAt"
export type RV_REVOCACION_CONSENTIMIENTOCreationAttributes = Optional<
	RV_REVOCACION_CONSENTIMIENTOAttributes,
	RV_REVOCACION_CONSENTIMIENTOOptionalAttributes
>

export class RV_REVOCACION_CONSENTIMIENTO
	extends Model<
		RV_REVOCACION_CONSENTIMIENTOAttributes,
		RV_REVOCACION_CONSENTIMIENTOCreationAttributes
	>
	implements RV_REVOCACION_CONSENTIMIENTOAttributes
{
	declare id: string
	declare donador_id: number
	declare solicitud_arco_id: string | null
	declare alcance: AlcanceRevocacion
	declare motivo: string | null
	declare fecha_revocacion: Date
	declare procesada: boolean
	declare procesada_por: number | null
	declare fecha_procesamiento: Date | null
	declare notificado_titular: boolean
	declare createdAt: Date
	declare updatedAt: Date
	declare deletedAt: Date | null

	static initModel(sequelize: Sequelize.Sequelize): typeof RV_REVOCACION_CONSENTIMIENTO {
		return RV_REVOCACION_CONSENTIMIENTO.init(
			{
				id: {
					autoIncrement: true,
					type: DataTypes.BIGINT,
					allowNull: false,
					primaryKey: true,
				},
				donador_id: {
					type: DataTypes.INTEGER,
					allowNull: false,
					references: { model: "rv_donador", key: "id" },
				},
				solicitud_arco_id: {
					type: DataTypes.BIGINT,
					allowNull: true,
					references: { model: "rv_solicitud_arco", key: "id" },
				},
				alcance: { type: DataTypes.STRING(20), allowNull: false },
				motivo: { type: DataTypes.TEXT, allowNull: true },
				fecha_revocacion: {
					type: DataTypes.DATE,
					allowNull: false,
					defaultValue: DataTypes.NOW,
				},
				procesada: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
				procesada_por: {
					type: DataTypes.INTEGER,
					allowNull: true,
					references: { model: "rv_usuario", key: "id" },
				},
				fecha_procesamiento: { type: DataTypes.DATE, allowNull: true },
				notificado_titular: {
					type: DataTypes.BOOLEAN,
					allowNull: false,
					defaultValue: false,
				},
			},
			{
				sequelize,
				tableName: "rv_revocacion_consentimiento",
				timestamps: true,
				paranoid: true,
			},
		)
	}

	static associate(db: any): void {
		RV_REVOCACION_CONSENTIMIENTO.belongsTo(db.RV_DONADOR, {
			foreignKey: "donador_id",
			as: "donador",
		})
		RV_REVOCACION_CONSENTIMIENTO.belongsTo(db.RV_SOLICITUD_ARCO, {
			foreignKey: "solicitud_arco_id",
			as: "solicitudArco",
		})
		RV_REVOCACION_CONSENTIMIENTO.belongsTo(db.RV_USUARIO, {
			foreignKey: "procesada_por",
			as: "procesadaPor",
		})
	}
}

export default RV_REVOCACION_CONSENTIMIENTO
