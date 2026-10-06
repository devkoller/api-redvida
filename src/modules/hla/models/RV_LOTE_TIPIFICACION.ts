import * as Sequelize from "sequelize"
import { DataTypes, Model, Optional } from "sequelize"
import { columnaJson } from "@/config/db/columnas"

export type FormatoLote = "HML" | "CSV" | "XLSX"
export type EstatusLote = "pendiente" | "validando" | "procesando" | "completado" | "fallido"

/**
 * Carga por lotes de tipificaciones desde el laboratorio.
 *
 * `hash_archivo` es único: da idempotencia. Volver a subir el mismo archivo no
 * lo reprocesa, que es exactamente lo que se necesita cuando una carga de
 * 5,000 registros se interrumpe y alguien reintenta.
 */
export interface RV_LOTE_TIPIFICACIONAttributes {
	id: number
	nombre_archivo: string
	formato: FormatoLote
	/** SHA-256 del archivo */
	hash_archivo: string
	laboratorio?: string | null
	total_registros: number
	procesados: number
	errores: number
	estatus: EstatusLote
	log: object
	usuario_id?: number | null
	procesado_en?: Date | null
	createdAt?: Date
	updatedAt?: Date
	deletedAt?: Date | null
}

export type RV_LOTE_TIPIFICACIONPk = "id"
export type RV_LOTE_TIPIFICACIONId = RV_LOTE_TIPIFICACION[RV_LOTE_TIPIFICACIONPk]
export type RV_LOTE_TIPIFICACIONOptionalAttributes =
	| "id"
	| "laboratorio"
	| "total_registros"
	| "procesados"
	| "errores"
	| "estatus"
	| "log"
	| "usuario_id"
	| "procesado_en"
	| "createdAt"
	| "updatedAt"
	| "deletedAt"
export type RV_LOTE_TIPIFICACIONCreationAttributes = Optional<
	RV_LOTE_TIPIFICACIONAttributes,
	RV_LOTE_TIPIFICACIONOptionalAttributes
>

export class RV_LOTE_TIPIFICACION
	extends Model<RV_LOTE_TIPIFICACIONAttributes, RV_LOTE_TIPIFICACIONCreationAttributes>
	implements RV_LOTE_TIPIFICACIONAttributes
{
	declare id: number
	declare nombre_archivo: string
	declare formato: FormatoLote
	declare hash_archivo: string
	declare laboratorio: string | null
	declare total_registros: number
	declare procesados: number
	declare errores: number
	declare estatus: EstatusLote
	declare log: object
	declare usuario_id: number | null
	declare procesado_en: Date | null
	declare createdAt: Date
	declare updatedAt: Date
	declare deletedAt: Date | null

	static initModel(sequelize: Sequelize.Sequelize): typeof RV_LOTE_TIPIFICACION {
		return RV_LOTE_TIPIFICACION.init(
			{
				id: {
					autoIncrement: true,
					type: DataTypes.INTEGER,
					allowNull: false,
					primaryKey: true,
				},
				nombre_archivo: { type: DataTypes.STRING(255), allowNull: false },
				formato: { type: DataTypes.STRING(10), allowNull: false },
				hash_archivo: { type: DataTypes.STRING(64), allowNull: false },
				laboratorio: { type: DataTypes.STRING(150), allowNull: true },
				total_registros: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
				procesados: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
				errores: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
				estatus: {
					type: DataTypes.STRING(15),
					allowNull: false,
					defaultValue: "pendiente",
				},
				log: columnaJson("log", { allowNull: false, defaultValue: [] }),
				usuario_id: {
					type: DataTypes.INTEGER,
					allowNull: true,
					references: { model: "rv_usuario", key: "id" },
				},
				procesado_en: { type: DataTypes.DATE, allowNull: true },
			},
			{
				sequelize,
				tableName: "rv_lote_tipificacion",
				timestamps: true,
				paranoid: true,
			},
		)
	}

	static associate(db: any): void {
		RV_LOTE_TIPIFICACION.belongsTo(db.RV_USUARIO, { foreignKey: "usuario_id", as: "usuario" })
		RV_LOTE_TIPIFICACION.hasMany(db.RV_MUESTRA, { foreignKey: "lote_id", as: "muestras" })
		RV_LOTE_TIPIFICACION.hasMany(db.RV_DONADOR_HLA, { foreignKey: "lote_id", as: "perfiles" })
	}
}

export default RV_LOTE_TIPIFICACION
