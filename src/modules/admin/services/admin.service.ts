import { Op, QueryTypes, WhereOptions } from "sequelize"

import db, { sequelize } from "@/config/db/redvida"
import { descifrar, indice as indiceCifrado } from "@/core/utils/cifrado"
import { LOCI_MINIMOS } from "@/modules/hla/services/hla-parser.service"

/**
 * Consultas del panel administrativo.
 *
 * A diferencia del motor de compatibilidad, aquí **sí** se accede a datos
 * personales: es el padrón que opera el equipo del registro. Por eso todas
 * estas rutas exigen permiso. El listado devuelve la CURP (la búsqueda del
 * padrón es por CURP o código, y quien busca necesita ver cuál coincidió) pero
 * nunca el correo, el teléfono ni el domicilio: esos solo salen en el detalle.
 */

export interface FiltrosDonadores {
	page: number
	limit: number
	busqueda?: string | null
	estatus?: string | null
	estadoId?: number | null
	edadMin?: number | null
	edadMax?: number | null
	/** `true` solo tipificados, `false` solo sin tipificar */
	conTipificacion?: boolean | null
}

class AdminService {
	constructor() {
		this.listarDonadores = this.listarDonadores.bind(this)
		this.detalleDonador = this.detalleDonador.bind(this)
		this.cambiarEstatus = this.cambiarEstatus.bind(this)
		this.eliminarDonador = this.eliminarDonador.bind(this)
		this.dashboard = this.dashboard.bind(this)
	}

	/**
	 * Listado paginado **del lado del servidor**.
	 *
	 * Traer el padrón completo al navegador para filtrarlo ahí sería mover miles
	 * de registros con datos personales a un equipo que puede ser compartido.
	 */
	async listarDonadores(filtros: FiltrosDonadores) {
		const where: WhereOptions = {}
		const condiciones: Record<string, unknown> = {}

		if (filtros.estatus) condiciones.estatus = filtros.estatus
		if (filtros.estadoId) condiciones.estado_id = filtros.estadoId

		// La búsqueda acepta código o CURP exactos. No busca por nombre: eso
		// abriría el padrón a exploración libre, y el índice trigram existe para
		// el detalle, no para el listado.
		if (filtros.busqueda) {
			const termino = filtros.busqueda.trim().toUpperCase()
			condiciones[Op.or as unknown as string] = [
				{ codigo_registro: termino },
				// El CURP está cifrado: se busca por su índice ciego, que es
				// determinista. Un término que no sea un CURP produce un índice
				// que sencillamente no coincide con ninguno, sin error.
				{ curp_indice: indiceCifrado(termino) },
			]
		}

		if (filtros.edadMin != null || filtros.edadMax != null) {
			const hoy = new Date()
			const rango: Record<symbol, Date> = {}
			if (filtros.edadMax != null) {
				const limite = new Date(hoy)
				limite.setFullYear(limite.getFullYear() - filtros.edadMax - 1)
				rango[Op.gte] = limite
			}
			if (filtros.edadMin != null) {
				const limite = new Date(hoy)
				limite.setFullYear(limite.getFullYear() - filtros.edadMin)
				rango[Op.lte] = limite
			}
			condiciones.fecha_nacimiento = rango
		}

		Object.assign(where, condiciones)

		const { rows, count } = await db.RV_DONADOR.findAndCountAll({
			where,
			attributes: [
				"id",
				"codigo_registro",
				"nombre",
				"apellido_pat",
				"apellido_mat",
				// Columna cifrada: sin `raw` el modelo no la devuelve en claro, así
				// que se descifra a mano abajo. `toJSON()` la elimina de la salida.
				"curp_cifrado",
				"fecha_nacimiento",
				"sexo_id",
				"estado_id",
				"estatus",
				"email_verificado",
				"activo",
				"ciclo_dato",
				"createdAt",
			],
			order: [["createdAt", "DESC"]],
			limit: filtros.limit,
			offset: (filtros.page - 1) * filtros.limit,
		})

		// Cuántos loci tiene cada donador, en una sola consulta.
		const codigos = rows.map((fila) => fila.codigo_registro)
		const tipificaciones = codigos.length
			? await sequelize.query<{ codigo_registro: string; loci: number }>(
					`SELECT codigo_registro, COUNT(*) AS loci
					   FROM rv_donador_hla
					  WHERE codigo_registro IN (:codigos) AND deletedAt IS NULL
					  GROUP BY codigo_registro`,
					{ type: QueryTypes.SELECT, replacements: { codigos } },
				)
			: []
		const lociPorCodigo = new Map(tipificaciones.map((fila) => [fila.codigo_registro, fila.loci]))

		let donadores = rows.map((instancia) => ({
			...(instancia.toJSON() as Record<string, any>),
			curp: descifrar(instancia.getDataValue("curp_cifrado")),
			loci_tipificados: lociPorCodigo.get(instancia.codigo_registro) ?? 0,
		}))

		// El filtro por tipificación se aplica aquí y no en SQL porque depende de
		// un agregado de otra tabla; a este volumen no justifica complicar la
		// consulta. Si el padrón crece, pasa a un LEFT JOIN con HAVING.
		if (filtros.conTipificacion === true) {
			donadores = donadores.filter((d) => d.loci_tipificados > 0)
		} else if (filtros.conTipificacion === false) {
			donadores = donadores.filter((d) => d.loci_tipificados === 0)
		}

		return { donadores, total: count }
	}

	/** Detalle completo: datos, elegibilidad, consentimiento, HLA y muestras. */
	async detalleDonador(codigoRegistro: string) {
		// Sin `raw: true`: los campos sensibles son atributos virtuales y sus
		// getters solo corren sobre una instancia del modelo. En modo `raw`
		// llegaban las columnas cifradas tal cual, y el panel recibía el texto
		// cifrado en vez del dato —y, peor, el índice ciego, que identifica de
		// forma estable a una persona sin necesidad de descifrar nada—.
		const instancia = await db.RV_DONADOR.findOne({
			where: { codigo_registro: codigoRegistro },
		})
		if (!instancia) throw new Error("Donador not found")

		const donador = instancia.toJSON()
		const donadorId = instancia.id

		const [elegibilidades, consentimientos, perfilHla, muestras] = await Promise.all([
			db.RV_ELEGIBILIDAD.findAll({
				where: { donador_id: donadorId },
				order: [["createdAt", "DESC"]],
				raw: true,
			}),
			db.RV_CONSENTIMIENTO.findAll({
				where: { donador_id: donadorId },
				attributes: ["id", "version_documento", "hash_documento", "pdf_hash", "fecha_aceptacion"],
				order: [["fecha_aceptacion", "DESC"]],
				raw: true,
			}),
			db.RV_DONADOR_HLA.findAll({
				where: { codigo_registro: codigoRegistro },
				attributes: [
					"locus",
					"alelo_1_raw",
					"alelo_2_raw",
					"gl_string",
					"resolucion",
					"metodo",
					"laboratorio",
					"fecha_tipificacion",
					"disponible",
				],
				order: [["locus", "ASC"]],
				raw: true,
			}),
			db.RV_MUESTRA.findAll({
				where: { donador_id: donadorId },
				order: [["fecha_toma", "DESC"]],
				raw: true,
			}),
		])

		const loci = new Set(perfilHla.map((p) => p.locus))

		return {
			donador,
			elegibilidades: elegibilidades.map((fila) => ({ ...fila, id: String(fila.id) })),
			consentimientos: consentimientos.map((fila) => ({ ...fila, id: String(fila.id) })),
			hla: {
				perfiles: perfilHla,
				completo_10_10: LOCI_MINIMOS.every((locus) => loci.has(locus)),
				loci_faltantes: LOCI_MINIMOS.filter((locus) => !loci.has(locus)),
			},
			muestras,
		}
	}

	/**
	 * Suspende o da de baja a un donador.
	 *
	 * El motivo es obligatorio: una baja sin motivo es indefendible ante una
	 * consulta del titular. El trigger `tg_rv_donador_sync_hla` se encarga de
	 * sacar sus perfiles de las búsquedas.
	 */
	async cambiarEstatus(opciones: {
		codigoRegistro: string
		estatus: "disponible" | "suspendido" | "baja"
		motivo: string
		usuarioId?: number | null
	}) {
		if (!opciones.motivo?.trim()) throw new Error("Motivo required")

		const donador = await db.RV_DONADOR.findOne({
			where: { codigo_registro: opciones.codigoRegistro },
		})
		if (!donador) throw new Error("Donador not found")

		await db.RV_DONADOR.update(
			{
				estatus: opciones.estatus,
				motivo_baja: opciones.estatus === "disponible" ? null : opciones.motivo.trim(),
				activo: opciones.estatus !== "baja",
			},
			{ where: { id: donador.id } },
		)

		return {
			codigo_registro: opciones.codigoRegistro,
			estatus_anterior: donador.estatus,
			estatus: opciones.estatus,
		}
	}

	/**
	 * Elimina un donador (borrado lógico) para poder repetir pruebas.
	 *
	 * El borrado lógico basta para liberar su correo y CURP: los índices únicos
	 * de `rv_donador` son filtrados (`WHERE deletedAt IS NULL`). También se
	 * eliminan sus citas —si no, seguirían ocupando el horario— y sus OTP. No se
	 * toca nada de lo inmutable (consentimientos, auditoría).
	 */
	async eliminarDonador(codigoRegistro: string) {
		const donador = await db.RV_DONADOR.findOne({
			where: { codigo_registro: codigoRegistro },
			attributes: ["id", "codigo_registro", "estatus"],
		})
		if (!donador) throw new Error("Donador not found")

		await sequelize.transaction(async (transaction) => {
			await db.RV_CITA.destroy({ where: { donador_id: donador.id }, transaction })
			await db.RV_DONADOR_OTP.destroy({ where: { donador_id: donador.id }, transaction })
			await db.RV_DONADOR.destroy({ where: { id: donador.id }, transaction })
		})

		return { codigo_registro: donador.codigo_registro, estatus_anterior: donador.estatus }
	}

	/** KPIs y series del tablero. Todo agregado: ningún dato individual. */
	async dashboard() {
		const [porEstatus] = await Promise.all([
			sequelize.query<{ estatus: string; total: number }>(
				`SELECT estatus, COUNT(*) AS total
				   FROM rv_donador
				  WHERE deletedAt IS NULL AND ciclo_dato = 'activo'
				  GROUP BY estatus`,
				{ type: QueryTypes.SELECT },
			),
		])

		const conteo = (estatus: string) =>
			porEstatus.find((fila) => fila.estatus === estatus)?.total ?? 0

		const totalActivos = porEstatus.reduce((suma, fila) => suma + fila.total, 0)

		const [porMes, porSexo, porEstado, porEdad, tipificacion, busquedas] = await Promise.all([
			sequelize.query<{ mes: string; total: number }>(
				`SELECT CONVERT(varchar(7), createdAt, 120) AS mes,
				        COUNT(*) AS total
				   FROM rv_donador
				  WHERE deletedAt IS NULL
				    AND createdAt >= DATEADD(MONTH, -12, SYSDATETIMEOFFSET())
				  GROUP BY CONVERT(varchar(7), createdAt, 120)
				  ORDER BY CONVERT(varchar(7), createdAt, 120)`,
				{ type: QueryTypes.SELECT },
			),
			sequelize.query<{ sexo: string; total: number }>(
				`SELECT COALESCE(s.nombre, N'Sin dato') AS sexo, COUNT(*) AS total
				   FROM rv_donador d
				   LEFT JOIN rv_cat_sexo s ON s.id = d.sexo_id
				  WHERE d.deletedAt IS NULL AND d.ciclo_dato = 'activo'
				  GROUP BY COALESCE(s.nombre, N'Sin dato')
				  ORDER BY COUNT(*) DESC`,
				{ type: QueryTypes.SELECT },
			),
			sequelize.query<{ estado: string; total: number }>(
				`SELECT TOP 10 COALESCE(e.nombre_ld2, N'Sin dato') AS estado, COUNT(*) AS total
				   FROM rv_donador d
				   LEFT JOIN hcg_produccion.dbo.ld2 e ON e.codigo_ld2 = d.estado_id
				  WHERE d.deletedAt IS NULL AND d.ciclo_dato = 'activo'
				  GROUP BY COALESCE(e.nombre_ld2, N'Sin dato')
				  ORDER BY COUNT(*) DESC`,
				{ type: QueryTypes.SELECT },
			),
			sequelize.query<{ rango: string; total: number }>(
				`SELECT rango, COUNT(*) AS total
				   FROM (SELECT CASE
				                  WHEN edad < 25 THEN '18-24'
				                  WHEN edad < 35 THEN '25-34'
				                  WHEN edad < 45 THEN '35-44'
				                  ELSE '45-55'
				                END AS rango
				           FROM (SELECT DATEDIFF(YEAR, fecha_nacimiento, GETDATE())
				                        - CASE WHEN DATEADD(YEAR, DATEDIFF(YEAR, fecha_nacimiento, GETDATE()), fecha_nacimiento) > CAST(GETDATE() AS date)
				                               THEN 1 ELSE 0 END AS edad
				                   FROM rv_donador
				                  WHERE deletedAt IS NULL AND ciclo_dato = 'activo') e) r
				  GROUP BY rango ORDER BY rango`,
				{ type: QueryTypes.SELECT },
			),
			// El numerador DEBE filtrarse igual que el denominador. Contar
			// perfiles de donadores borrados o bloqueados contra un total que
			// solo incluye activos produce coberturas por encima del 100%.
			sequelize.query<{ completos: number; parciales: number }>(
				`SELECT
				   ISNULL(SUM(CASE WHEN loci >= 5 THEN 1 ELSE 0 END), 0) AS completos,
				   ISNULL(SUM(CASE WHEN loci BETWEEN 1 AND 4 THEN 1 ELSE 0 END), 0) AS parciales
				 FROM (SELECT h.codigo_registro, COUNT(*) AS loci
				         FROM rv_donador_hla h
				         JOIN rv_donador d ON d.codigo_registro = h.codigo_registro
				        WHERE h.deletedAt IS NULL
				          AND d.deletedAt IS NULL
				          AND d.ciclo_dato = 'activo'
				        GROUP BY h.codigo_registro) t`,
				{ type: QueryTypes.SELECT },
			),
			sequelize.query<{ total: number; con_resultados: number; mejor_promedio: number | null }>(
				`SELECT COUNT(*) AS total,
				        ISNULL(SUM(CASE WHEN total_resultados > 0 THEN 1 ELSE 0 END), 0) AS con_resultados,
				        ROUND(AVG(CAST(mejor_grado AS decimal(10,2))), 1) AS mejor_promedio
				   FROM rv_busqueda
				  WHERE deletedAt IS NULL`,
				{ type: QueryTypes.SELECT },
			),
		])

		const cobertura = tipificacion[0] ?? { completos: 0, parciales: 0 }
		const busqueda = busquedas[0] ?? { total: 0, con_resultados: 0, mejor_promedio: null }

		return {
			kpis: {
				total_registrados: totalActivos,
				pre_registro: conteo("pre_registro"),
				verificados: conteo("verificado"),
				elegibles: conteo("elegible"),
				tipificados: conteo("tipificado"),
				disponibles: conteo("disponible"),
				suspendidos: conteo("suspendido"),
				bajas: conteo("baja"),
			},
			cobertura_tipificacion: {
				completos: cobertura.completos,
				parciales: cobertura.parciales,
				// Se acota a 100 por si acaso: un porcentaje imposible en el
				// tablero destruye la confianza en todo lo demás que muestra.
				porcentaje:
					totalActivos > 0
						? Math.min(100, Math.round((cobertura.completos / totalActivos) * 1000) / 10)
						: 0,
			},
			registros_por_mes: porMes,
			distribucion_sexo: porSexo,
			distribucion_estado: porEstado,
			distribucion_edad: porEdad,
			busquedas: {
				total: busqueda.total,
				con_resultados: busqueda.con_resultados,
				tasa_coincidencia:
					busqueda.total > 0
						? Math.round((busqueda.con_resultados / busqueda.total) * 1000) / 10
						: 0,
				mejor_grado_promedio: busqueda.mejor_promedio,
			},
		}
	}
}

export default new AdminService()
