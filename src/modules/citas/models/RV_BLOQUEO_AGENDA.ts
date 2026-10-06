import * as Sequelize from "sequelize"
import { DataTypes, Model, Optional } from "sequelize"
export interface RV_BLOQUEO_AGENDAAttributes { id:number; fecha:string; hora?:string|null; motivo?:string|null; bloqueado_por?:number|null; createdAt?:Date; updatedAt?:Date; deletedAt?:Date|null }
export class RV_BLOQUEO_AGENDA extends Model<RV_BLOQUEO_AGENDAAttributes, Optional<RV_BLOQUEO_AGENDAAttributes,"id"|"motivo"|"bloqueado_por"|"createdAt"|"updatedAt"|"deletedAt">> implements RV_BLOQUEO_AGENDAAttributes {
	declare id:number; declare fecha:string; declare hora:string|null; declare motivo:string|null; declare bloqueado_por:number|null; declare createdAt:Date; declare updatedAt:Date; declare deletedAt:Date|null
	static initModel(sequelize: Sequelize.Sequelize): typeof RV_BLOQUEO_AGENDA { return RV_BLOQUEO_AGENDA.init({ id:{type:DataTypes.INTEGER,autoIncrement:true,primaryKey:true}, fecha:{type:DataTypes.DATEONLY,allowNull:false}, hora:{type:DataTypes.TIME,allowNull:true}, motivo:{type:DataTypes.STRING(255),allowNull:true}, bloqueado_por:{type:DataTypes.INTEGER,allowNull:true} },{sequelize,tableName:"rv_bloqueo_agenda",timestamps:true,paranoid:true}) }
	static associate(db:any):void { RV_BLOQUEO_AGENDA.belongsTo(db.RV_USUARIO,{foreignKey:"bloqueado_por",as:"bloqueadoPor"}) }
}
