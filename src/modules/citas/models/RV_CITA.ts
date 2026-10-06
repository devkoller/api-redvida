import * as Sequelize from "sequelize"
import { DataTypes, Model, Optional } from "sequelize"

export type EstatusCita = "programada" | "atendida" | "cancelada"
export interface RV_CITAAttributes { id: number; donador_id: number; fecha: string; hora: string; estatus: EstatusCita; motivo_cancelacion?: string | null; atendida_por?: number | null; cancelada_por?: number | null; createdAt?: Date; updatedAt?: Date; deletedAt?: Date | null }
export type RV_CITACreationAttributes = Optional<RV_CITAAttributes, "id" | "estatus" | "motivo_cancelacion" | "atendida_por" | "cancelada_por" | "createdAt" | "updatedAt" | "deletedAt">
export class RV_CITA extends Model<RV_CITAAttributes, RV_CITACreationAttributes> implements RV_CITAAttributes {
	declare id: number; declare donador_id: number; declare fecha: string; declare hora: string; declare estatus: EstatusCita; declare motivo_cancelacion: string | null; declare atendida_por: number | null; declare cancelada_por: number | null; declare createdAt: Date; declare updatedAt: Date; declare deletedAt: Date | null
	static initModel(sequelize: Sequelize.Sequelize): typeof RV_CITA { return RV_CITA.init({ id:{ type:DataTypes.INTEGER, autoIncrement:true, primaryKey:true }, donador_id:{ type:DataTypes.INTEGER, allowNull:false }, fecha:{ type:DataTypes.DATEONLY, allowNull:false }, hora:{ type:DataTypes.TIME, allowNull:false }, estatus:{ type:DataTypes.STRING(20), allowNull:false, defaultValue:"programada" }, motivo_cancelacion:{ type:DataTypes.STRING(255), allowNull:true }, atendida_por:{ type:DataTypes.INTEGER, allowNull:true }, cancelada_por:{ type:DataTypes.INTEGER, allowNull:true } }, { sequelize, tableName:"rv_cita", timestamps:true, paranoid:true }) }
	static associate(db: any): void { RV_CITA.belongsTo(db.RV_DONADOR,{ foreignKey:"donador_id", as:"donador" }); RV_CITA.belongsTo(db.RV_USUARIO,{ foreignKey:"atendida_por", as:"atendidaPor" }) }
}
