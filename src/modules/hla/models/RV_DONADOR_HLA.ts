import * as Sequelize from "sequelize"
import { DataTypes, Model, Optional } from "sequelize"

export type ResolucionHla = "baja" | "alta" | "alelica"
export type MetodoHla = "NGS" | "SSO" | "SSP" | "SBT" | "OTRO"

/**
 * Perfil inmunogenético seudonimizado. **No contiene ningún dato personal.**
 *
 * Se vincula por `codigo_registro` — identificador opaco — y no por el `id`
 * del donador. El motor de compatibilidad consulta EXCLUSIVAMENTE esta tabla y
 * devuelve códigos; traducir un código a una persona es un endpoint aparte con
 * permiso `donador:reveal` y registro obligatorio en `rv_revelacion`.
 *
 * `disponible = FALSE` al revocar el consentimiento o bloquear el dato: los
 * índices del motor son parciales sobre `disponible = TRUE`, así que una
 * revocación saca al donador de las búsquedas de inmediato.
 */
export interface RV_DONADOR_HLAAttributes {
	id: string
	codigo_registro: string
	locus: string

	/** Campo 1 del alelo: '02' */
	alelo_1_grupo: string
	/** Campo 2 del alelo: '01'. Obligatorio si la resolución no es baja */
	alelo_1_proteina?: string | null
	alelo_2_grupo: string
	alelo_2_proteina?: string | null

	/** 'A*02:01:01:01' completo, tal como lo entregó el laboratorio */
	alelo_1_raw: string
	alelo_2_raw: string
	/** Genotype List string: preserva la ambigüedad de NGS sin pérdida */
	gl_string?: string | null

	resolucion: ResolucionHla
	metodo: MetodoHla
	laboratorio?: string | null
	lote_id?: number | null
	muestra_id?: number | null
	fecha_tipificacion: string

	disponible: boolean

	createdAt?: Date
	updatedAt?: Date
	deletedAt?: Date | null
}

export type RV_DONADOR_HLAPk = "id"
export type RV_DONADOR_HLAId = RV_DONADOR_HLA[RV_DONADOR_HLAPk]
export type RV_DONADOR_HLAOptionalAttributes =
	| "id"
	| "alelo_1_proteina"
	| "alelo_2_proteina"
	| "gl_string"
	| "laboratorio"
	| "lote_id"
	| "muestra_id"
	| "disponible"
	| "createdAt"
	| "updatedAt"
	| "deletedAt"
export type RV_DONADOR_HLACreationAttributes = Optional<
	RV_DONADOR_HLAAttributes,
	RV_DONADOR_HLAOptionalAttributes
>

export class RV_DONADOR_HLA
	extends Model<RV_DONADOR_HLAAttributes, RV_DONADOR_HLACreationAttributes>
	implements RV_DONADOR_HLAAttributes
{
	declare id: string
	declare codigo_registro: string
	declare locus: string
	declare alelo_1_grupo: string
	declare alelo_1_proteina: string | null
	declare alelo_2_grupo: string
	declare alelo_2_proteina: string | null
	declare alelo_1_raw: string
	declare alelo_2_raw: string
	declare gl_string: string | null
	declare resolucion: ResolucionHla
	declare metodo: MetodoHla
	declare laboratorio: string | null
	declare lote_id: number | null
	declare muestra_id: number | null
	declare fecha_tipificacion: string
	declare disponible: boolean
	declare createdAt: Date
	declare updatedAt: Date
	declare deletedAt: Date | null

	static initModel(sequelize: Sequelize.Sequelize): typeof RV_DONADOR_HLA {
		return RV_DONADOR_HLA.init(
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
				locus: { type: DataTypes.STRING(10), allowNull: false },
				alelo_1_grupo: { type: DataTypes.STRING(6), allowNull: false },
				alelo_1_proteina: { type: DataTypes.STRING(6), allowNull: true },
				alelo_2_grupo: { type: DataTypes.STRING(6), allowNull: false },
				alelo_2_proteina: { type: DataTypes.STRING(6), allowNull: true },
				alelo_1_raw: { type: DataTypes.STRING(50), allowNull: false },
				alelo_2_raw: { type: DataTypes.STRING(50), allowNull: false },
				gl_string: { type: DataTypes.TEXT, allowNull: true },
				resolucion: { type: DataTypes.STRING(10), allowNull: false },
				metodo: { type: DataTypes.STRING(10), allowNull: false },
				laboratorio: { type: DataTypes.STRING(150), allowNull: true },
				lote_id: {
					type: DataTypes.INTEGER,
					allowNull: true,
					references: { model: "rv_lote_tipificacion", key: "id" },
				},
				muestra_id: {
					type: DataTypes.INTEGER,
					allowNull: true,
					references: { model: "rv_muestra", key: "id" },
				},
				fecha_tipificacion: { type: DataTypes.DATEONLY, allowNull: false },
				disponible: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
			},
			{
				sequelize,
				tableName: "rv_donador_hla",
				timestamps: true,
				paranoid: true,
			},
		)
	}

	static associate(db: any): void {
		RV_DONADOR_HLA.belongsTo(db.RV_DONADOR, {
			foreignKey: "codigo_registro",
			targetKey: "codigo_registro",
			as: "donador",
		})
		RV_DONADOR_HLA.belongsTo(db.RV_LOTE_TIPIFICACION, { foreignKey: "lote_id", as: "lote" })
		RV_DONADOR_HLA.belongsTo(db.RV_MUESTRA, { foreignKey: "muestra_id", as: "muestra" })
	}
}

export default RV_DONADOR_HLA
