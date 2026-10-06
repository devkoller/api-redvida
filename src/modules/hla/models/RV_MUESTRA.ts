import * as Sequelize from "sequelize"
import { DataTypes, Model, Optional } from "sequelize"

export type TipoMuestra = "hisopo_bucal" | "sangre_periferica"
export type EstatusMuestra = "tomada" | "enviada" | "recibida" | "procesada" | "rechazada"

/**
 * Trazabilidad de la muestra biológica (NOM-253).
 *
 * Cierra la cadena de custodia donador → muestra → laboratorio → perfil HLA.
 * Sin esta tabla no hay forma de auditar de dónde salió un perfil
 * inmunogenético, que es justo lo que exige la norma.
 *
 * `clues_toma` referencia `rv_cat_clues.clues` y no su `id`: guardar la CLUES
 * literal hace el dato autodescriptivo en exportaciones sectoriales y evita un
 * JOIN en los reportes de NOM-024.
 */
export interface RV_MUESTRAAttributes {
	id: number
	donador_id: number
	/** Etiqueta física de la muestra */
	folio_muestra: string
	tipo_muestra: TipoMuestra
	clues_toma?: string | null
	fecha_toma: Date
	responsable_toma?: string | null
	laboratorio_destino?: string | null
	fecha_envio?: Date | null
	fecha_recepcion?: Date | null
	estatus: EstatusMuestra
	motivo_rechazo?: string | null
	lote_id?: number | null
	registrado_por?: number | null
	createdAt?: Date
	updatedAt?: Date
	deletedAt?: Date | null
}

export type RV_MUESTRAPk = "id"
export type RV_MUESTRAId = RV_MUESTRA[RV_MUESTRAPk]
export type RV_MUESTRAOptionalAttributes =
	| "id"
	| "clues_toma"
	| "responsable_toma"
	| "laboratorio_destino"
	| "fecha_envio"
	| "fecha_recepcion"
	| "estatus"
	| "motivo_rechazo"
	| "lote_id"
	| "registrado_por"
	| "createdAt"
	| "updatedAt"
	| "deletedAt"
export type RV_MUESTRACreationAttributes = Optional<
	RV_MUESTRAAttributes,
	RV_MUESTRAOptionalAttributes
>

export class RV_MUESTRA
	extends Model<RV_MUESTRAAttributes, RV_MUESTRACreationAttributes>
	implements RV_MUESTRAAttributes
{
	declare id: number
	declare donador_id: number
	declare folio_muestra: string
	declare tipo_muestra: TipoMuestra
	declare clues_toma: string | null
	declare fecha_toma: Date
	declare responsable_toma: string | null
	declare laboratorio_destino: string | null
	declare fecha_envio: Date | null
	declare fecha_recepcion: Date | null
	declare estatus: EstatusMuestra
	declare motivo_rechazo: string | null
	declare lote_id: number | null
	declare registrado_por: number | null
	declare createdAt: Date
	declare updatedAt: Date
	declare deletedAt: Date | null

	static initModel(sequelize: Sequelize.Sequelize): typeof RV_MUESTRA {
		return RV_MUESTRA.init(
			{
				id: {
					autoIncrement: true,
					type: DataTypes.INTEGER,
					allowNull: false,
					primaryKey: true,
				},
				donador_id: {
					type: DataTypes.INTEGER,
					allowNull: false,
					references: { model: "rv_donador", key: "id" },
				},
				folio_muestra: { type: DataTypes.STRING(30), allowNull: false },
				tipo_muestra: { type: DataTypes.STRING(25), allowNull: false },
				clues_toma: {
					type: DataTypes.STRING(11),
					allowNull: true,
					references: { model: "rv_cat_clues", key: "clues" },
				},
				fecha_toma: { type: DataTypes.DATE, allowNull: false },
				responsable_toma: { type: DataTypes.STRING(150), allowNull: true },
				laboratorio_destino: { type: DataTypes.STRING(150), allowNull: true },
				fecha_envio: { type: DataTypes.DATE, allowNull: true },
				fecha_recepcion: { type: DataTypes.DATE, allowNull: true },
				estatus: { type: DataTypes.STRING(15), allowNull: false, defaultValue: "tomada" },
				motivo_rechazo: { type: DataTypes.STRING(255), allowNull: true },
				lote_id: {
					type: DataTypes.INTEGER,
					allowNull: true,
					references: { model: "rv_lote_tipificacion", key: "id" },
				},
				registrado_por: {
					type: DataTypes.INTEGER,
					allowNull: true,
					references: { model: "rv_usuario", key: "id" },
				},
			},
			{
				sequelize,
				tableName: "rv_muestra",
				timestamps: true,
				paranoid: true,
			},
		)
	}

	static associate(db: any): void {
		RV_MUESTRA.belongsTo(db.RV_DONADOR, { foreignKey: "donador_id", as: "donador" })
		RV_MUESTRA.belongsTo(db.RV_CAT_CLUES, {
			foreignKey: "clues_toma",
			targetKey: "clues",
			as: "establecimiento",
		})
		RV_MUESTRA.belongsTo(db.RV_LOTE_TIPIFICACION, { foreignKey: "lote_id", as: "lote" })
		RV_MUESTRA.belongsTo(db.RV_USUARIO, { foreignKey: "registrado_por", as: "registradoPor" })
	}
}

export default RV_MUESTRA
