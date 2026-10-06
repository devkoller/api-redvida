import { Sequelize } from "sequelize"

// Catálogos
import { RV_CAT_SEXO } from "@/modules/catalogos/models/RV_CAT_SEXO"
import { RV_CAT_ESTADO_CIVIL } from "@/modules/catalogos/models/RV_CAT_ESTADO_CIVIL"
import { RV_CAT_ESCOLARIDAD } from "@/modules/catalogos/models/RV_CAT_ESCOLARIDAD"
import { RV_CAT_OCUPACION } from "@/modules/catalogos/models/RV_CAT_OCUPACION"
import { RV_CAT_PAIS } from "@/modules/catalogos/models/RV_CAT_PAIS"
import { RV_CAT_ESTADO } from "@/modules/catalogos/models/RV_CAT_ESTADO"
import { RV_CAT_MUNICIPIO } from "@/modules/catalogos/models/RV_CAT_MUNICIPIO"
import { RV_CAT_CLUES } from "@/modules/catalogos/models/RV_CAT_CLUES"
import { RV_CAT_LOCUS_HLA } from "@/modules/catalogos/models/RV_CAT_LOCUS_HLA"
import { RV_ALELO_REFERENCIA } from "@/modules/catalogos/models/RV_ALELO_REFERENCIA"
import { RV_CAT_MOTIVO_INELEGIBILIDAD } from "@/modules/catalogos/models/RV_CAT_MOTIVO_INELEGIBILIDAD"

// RBAC y auditoría
import { RV_USUARIO } from "@/modules/admin/models/RV_USUARIO"
import { RV_USUARIO_SESION } from "@/modules/admin/models/RV_USUARIO_SESION"
import { RV_ROL } from "@/modules/admin/models/RV_ROL"
import { RV_PERMISO } from "@/modules/admin/models/RV_PERMISO"
import { RV_USUARIO_ROL } from "@/modules/admin/models/RV_USUARIO_ROL"
import { RV_ROL_PERMISO } from "@/modules/admin/models/RV_ROL_PERMISO"
import { RV_AUDITORIA } from "@/modules/admin/models/RV_AUDITORIA"

// Cumplimiento normativo
import { RV_AVISO_PRIVACIDAD } from "@/modules/cumplimiento/models/RV_AVISO_PRIVACIDAD"
import { RV_SOLICITUD_ARCO } from "@/modules/cumplimiento/models/RV_SOLICITUD_ARCO"
import { RV_REVOCACION_CONSENTIMIENTO } from "@/modules/cumplimiento/models/RV_REVOCACION_CONSENTIMIENTO"
import { RV_VULNERACION } from "@/modules/cumplimiento/models/RV_VULNERACION"
import { RV_RETENCION_POLITICA } from "@/modules/cumplimiento/models/RV_RETENCION_POLITICA"
import { RV_CONFIG_CUMPLIMIENTO } from "@/modules/cumplimiento/models/RV_CONFIG_CUMPLIMIENTO"
import { RV_CAT_REGISTRO_EXTERNO } from "@/modules/cumplimiento/models/RV_CAT_REGISTRO_EXTERNO"
import { RV_DONADOR_IDENTIFICADOR } from "@/modules/cumplimiento/models/RV_DONADOR_IDENTIFICADOR"

// Donadores
import { RV_DONADOR } from "@/modules/donadores/models/RV_DONADOR"
import { RV_DONADOR_OTP } from "@/modules/donadores/models/RV_DONADOR_OTP"
import { RV_ELEGIBILIDAD } from "@/modules/donadores/models/RV_ELEGIBILIDAD"
import { RV_CAT_PREGUNTA_ELEGIBILIDAD } from "@/modules/donadores/models/RV_CAT_PREGUNTA_ELEGIBILIDAD"
import { RV_CONSENTIMIENTO } from "@/modules/consentimiento/models/RV_CONSENTIMIENTO"
import { RV_CONSENTIMIENTO_DOCUMENTO } from "@/modules/consentimiento/models/RV_CONSENTIMIENTO_DOCUMENTO"
import { RV_CITA } from "@/modules/citas/models/RV_CITA"
import { RV_BLOQUEO_AGENDA } from "@/modules/citas/models/RV_BLOQUEO_AGENDA"
import { RV_CONFIG_AGENDA } from "@/modules/citas/models/RV_CONFIG_AGENDA"

// HLA y muestras
import { RV_LOTE_TIPIFICACION } from "@/modules/hla/models/RV_LOTE_TIPIFICACION"
import { RV_MUESTRA } from "@/modules/hla/models/RV_MUESTRA"
import { RV_DONADOR_HLA } from "@/modules/hla/models/RV_DONADOR_HLA"

// Compatibilidad
import { RV_BUSQUEDA } from "@/modules/compatibilidad/models/RV_BUSQUEDA"
import { RV_BUSQUEDA_RESULTADO } from "@/modules/compatibilidad/models/RV_BUSQUEDA_RESULTADO"
import { RV_REVELACION } from "@/modules/compatibilidad/models/RV_REVELACION"

// CMS
import { RV_CMS_MEDIA } from "@/modules/cms/models/RV_CMS_MEDIA"
import { RV_CMS_PAGINA } from "@/modules/cms/models/RV_CMS_PAGINA"
import { RV_CMS_VERSION } from "@/modules/cms/models/RV_CMS_VERSION"
import { RV_CMS_BLOQUE } from "@/modules/cms/models/RV_CMS_BLOQUE"
import { RV_CMS_MENU } from "@/modules/cms/models/RV_CMS_MENU"
import { RV_CMS_CONFIG } from "@/modules/cms/models/RV_CMS_CONFIG"

/**
 * Registra los 39 modelos contra la instancia de Sequelize y resuelve sus
 * asociaciones.
 *
 * El orden de `initModel` es indistinto —las asociaciones se aplican en una
 * segunda pasada, cuando todos los modelos ya existen—, pero se mantiene el
 * orden del DDL de `sql/` para que ambos archivos se lean en paralelo.
 */
export function initModels(sequelize: Sequelize) {
	const db = {
		// Catálogos
		RV_CAT_SEXO: RV_CAT_SEXO.initModel(sequelize),
		RV_CAT_ESTADO_CIVIL: RV_CAT_ESTADO_CIVIL.initModel(sequelize),
		RV_CAT_ESCOLARIDAD: RV_CAT_ESCOLARIDAD.initModel(sequelize),
		RV_CAT_OCUPACION: RV_CAT_OCUPACION.initModel(sequelize),
		RV_CAT_PAIS: RV_CAT_PAIS.initModel(sequelize),
		RV_CAT_ESTADO: RV_CAT_ESTADO.initModel(sequelize),
		RV_CAT_MUNICIPIO: RV_CAT_MUNICIPIO.initModel(sequelize),
		RV_CAT_CLUES: RV_CAT_CLUES.initModel(sequelize),
		RV_CAT_LOCUS_HLA: RV_CAT_LOCUS_HLA.initModel(sequelize),
		RV_ALELO_REFERENCIA: RV_ALELO_REFERENCIA.initModel(sequelize),
		RV_CAT_MOTIVO_INELEGIBILIDAD: RV_CAT_MOTIVO_INELEGIBILIDAD.initModel(sequelize),

		// RBAC y auditoría
		RV_USUARIO: RV_USUARIO.initModel(sequelize),
		RV_USUARIO_SESION: RV_USUARIO_SESION.initModel(sequelize),
		RV_ROL: RV_ROL.initModel(sequelize),
		RV_PERMISO: RV_PERMISO.initModel(sequelize),
		RV_USUARIO_ROL: RV_USUARIO_ROL.initModel(sequelize),
		RV_ROL_PERMISO: RV_ROL_PERMISO.initModel(sequelize),
		RV_AUDITORIA: RV_AUDITORIA.initModel(sequelize),

		// Cumplimiento normativo
		RV_AVISO_PRIVACIDAD: RV_AVISO_PRIVACIDAD.initModel(sequelize),
		RV_SOLICITUD_ARCO: RV_SOLICITUD_ARCO.initModel(sequelize),
		RV_REVOCACION_CONSENTIMIENTO: RV_REVOCACION_CONSENTIMIENTO.initModel(sequelize),
		RV_VULNERACION: RV_VULNERACION.initModel(sequelize),
		RV_RETENCION_POLITICA: RV_RETENCION_POLITICA.initModel(sequelize),
		RV_CONFIG_CUMPLIMIENTO: RV_CONFIG_CUMPLIMIENTO.initModel(sequelize),
		RV_CAT_REGISTRO_EXTERNO: RV_CAT_REGISTRO_EXTERNO.initModel(sequelize),
		RV_DONADOR_IDENTIFICADOR: RV_DONADOR_IDENTIFICADOR.initModel(sequelize),

		// Donadores
		RV_DONADOR: RV_DONADOR.initModel(sequelize),
		RV_DONADOR_OTP: RV_DONADOR_OTP.initModel(sequelize),
		RV_ELEGIBILIDAD: RV_ELEGIBILIDAD.initModel(sequelize),
		RV_CAT_PREGUNTA_ELEGIBILIDAD: RV_CAT_PREGUNTA_ELEGIBILIDAD.initModel(sequelize),
		RV_CONSENTIMIENTO: RV_CONSENTIMIENTO.initModel(sequelize),
		RV_CONSENTIMIENTO_DOCUMENTO: RV_CONSENTIMIENTO_DOCUMENTO.initModel(sequelize),
		RV_CITA: RV_CITA.initModel(sequelize),
		RV_BLOQUEO_AGENDA: RV_BLOQUEO_AGENDA.initModel(sequelize),
		RV_CONFIG_AGENDA: RV_CONFIG_AGENDA.initModel(sequelize),

		// HLA y muestras
		RV_LOTE_TIPIFICACION: RV_LOTE_TIPIFICACION.initModel(sequelize),
		RV_MUESTRA: RV_MUESTRA.initModel(sequelize),
		RV_DONADOR_HLA: RV_DONADOR_HLA.initModel(sequelize),

		// Compatibilidad
		RV_BUSQUEDA: RV_BUSQUEDA.initModel(sequelize),
		RV_BUSQUEDA_RESULTADO: RV_BUSQUEDA_RESULTADO.initModel(sequelize),
		RV_REVELACION: RV_REVELACION.initModel(sequelize),

		// CMS
		RV_CMS_MEDIA: RV_CMS_MEDIA.initModel(sequelize),
		RV_CMS_PAGINA: RV_CMS_PAGINA.initModel(sequelize),
		RV_CMS_VERSION: RV_CMS_VERSION.initModel(sequelize),
		RV_CMS_BLOQUE: RV_CMS_BLOQUE.initModel(sequelize),
		RV_CMS_MENU: RV_CMS_MENU.initModel(sequelize),
		RV_CMS_CONFIG: RV_CMS_CONFIG.initModel(sequelize),
	}

	Object.values(db).forEach((model: any) => {
		if (typeof model?.associate === "function") {
			model.associate(db)
		}
	})

	return db
}

export type DB = ReturnType<typeof initModels>
