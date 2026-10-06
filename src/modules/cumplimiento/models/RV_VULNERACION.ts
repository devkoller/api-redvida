import * as Sequelize from "sequelize"
import { DataTypes, Model, Optional } from "sequelize"
import { columnaJson } from "@/config/db/columnas"

export type TipoVulneracion =
	| "perdida"
	| "acceso_no_autorizado"
	| "alteracion"
	| "destruccion"
	| "divulgacion"

export type SeveridadVulneracion = "baja" | "media" | "alta" | "critica"

/**
 * Registro de incidentes de seguridad (data breach log).
 *
 * La ley obliga a documentar la vulneración y a notificar al titular. Sin esta
 * tabla el deber de notificación no se puede acreditar.
 */
export interface RV_VULNERACIONAttributes {
	id: string
	fecha_ocurrencia?: Date | null
	fecha_deteccion: Date
	tipo: TipoVulneracion
	severidad: SeveridadVulneracion
	descripcion: string
	datos_afectados: object
	titulares_afectados: number
	acciones_correctivas?: string | null
	notificado_titulares: boolean
	fecha_notificacion?: Date | null
	notificado_autoridad: boolean
	fecha_notif_autoridad?: Date | null
	cerrada: boolean
	registrado_por?: number | null
	createdAt?: Date
	updatedAt?: Date
	deletedAt?: Date | null
}

export type RV_VULNERACIONPk = "id"
export type RV_VULNERACIONId = RV_VULNERACION[RV_VULNERACIONPk]
export type RV_VULNERACIONOptionalAttributes =
	| "id"
	| "fecha_ocurrencia"
	| "fecha_deteccion"
	| "severidad"
	| "datos_afectados"
	| "titulares_afectados"
	| "acciones_correctivas"
	| "notificado_titulares"
	| "fecha_notificacion"
	| "notificado_autoridad"
	| "fecha_notif_autoridad"
	| "cerrada"
	| "registrado_por"
	| "createdAt"
	| "updatedAt"
	| "deletedAt"
export type RV_VULNERACIONCreationAttributes = Optional<
	RV_VULNERACIONAttributes,
	RV_VULNERACIONOptionalAttributes
>

export class RV_VULNERACION
	extends Model<RV_VULNERACIONAttributes, RV_VULNERACIONCreationAttributes>
	implements RV_VULNERACIONAttributes
{
	declare id: string
	declare fecha_ocurrencia: Date | null
	declare fecha_deteccion: Date
	declare tipo: TipoVulneracion
	declare severidad: SeveridadVulneracion
	declare descripcion: string
	declare datos_afectados: object
	declare titulares_afectados: number
	declare acciones_correctivas: string | null
	declare notificado_titulares: boolean
	declare fecha_notificacion: Date | null
	declare notificado_autoridad: boolean
	declare fecha_notif_autoridad: Date | null
	declare cerrada: boolean
	declare registrado_por: number | null
	declare createdAt: Date
	declare updatedAt: Date
	declare deletedAt: Date | null

	static initModel(sequelize: Sequelize.Sequelize): typeof RV_VULNERACION {
		return RV_VULNERACION.init(
			{
				id: {
					autoIncrement: true,
					type: DataTypes.BIGINT,
					allowNull: false,
					primaryKey: true,
				},
				fecha_ocurrencia: { type: DataTypes.DATE, allowNull: true },
				fecha_deteccion: {
					type: DataTypes.DATE,
					allowNull: false,
					defaultValue: DataTypes.NOW,
				},
				tipo: { type: DataTypes.STRING(30), allowNull: false },
				severidad: { type: DataTypes.STRING(10), allowNull: false, defaultValue: "media" },
				descripcion: { type: DataTypes.TEXT, allowNull: false },
				datos_afectados: columnaJson("datos_afectados", { allowNull: false, defaultValue: [] }),
				titulares_afectados: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
				acciones_correctivas: { type: DataTypes.TEXT, allowNull: true },
				notificado_titulares: {
					type: DataTypes.BOOLEAN,
					allowNull: false,
					defaultValue: false,
				},
				fecha_notificacion: { type: DataTypes.DATE, allowNull: true },
				notificado_autoridad: {
					type: DataTypes.BOOLEAN,
					allowNull: false,
					defaultValue: false,
				},
				fecha_notif_autoridad: { type: DataTypes.DATE, allowNull: true },
				cerrada: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
				registrado_por: {
					type: DataTypes.INTEGER,
					allowNull: true,
					references: { model: "rv_usuario", key: "id" },
				},
			},
			{
				sequelize,
				tableName: "rv_vulneracion",
				timestamps: true,
				paranoid: true,
			},
		)
	}

	static associate(db: any): void {
		RV_VULNERACION.belongsTo(db.RV_USUARIO, {
			foreignKey: "registrado_por",
			as: "registradaPor",
		})
	}
}

export default RV_VULNERACION
