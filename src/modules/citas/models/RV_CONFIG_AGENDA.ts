import * as Sequelize from "sequelize"
import { DataTypes, Model } from "sequelize"
export interface RV_CONFIG_AGENDAAttributes { id:number; hora_inicio:string; hora_fin:string; intervalo_minutos:number; actualizado_por?:number|null; createdAt?:Date; updatedAt?:Date; deletedAt?:Date|null }
export class RV_CONFIG_AGENDA extends Model<RV_CONFIG_AGENDAAttributes, RV_CONFIG_AGENDAAttributes> implements RV_CONFIG_AGENDAAttributes {
	declare id:number; declare hora_inicio:string; declare hora_fin:string; declare intervalo_minutos:number; declare actualizado_por:number|null; declare createdAt:Date; declare updatedAt:Date; declare deletedAt:Date|null
	static initModel(sequelize: Sequelize.Sequelize): typeof RV_CONFIG_AGENDA { return RV_CONFIG_AGENDA.init({id:{type:DataTypes.INTEGER,primaryKey:true},hora_inicio:{type:DataTypes.TIME,allowNull:false},hora_fin:{type:DataTypes.TIME,allowNull:false},intervalo_minutos:{type:DataTypes.SMALLINT,allowNull:false},actualizado_por:{type:DataTypes.INTEGER,allowNull:true}},{sequelize,tableName:"rv_config_agenda",timestamps:true,paranoid:true}) }
}
