import { createHash } from "node:crypto"

import { QueryTypes, type Transaction } from "sequelize"

import db, { sequelize } from "@/config/db/redvida"
import { registrarAuditoria } from "@/core"

/**
 * Rutina de retención y ciclo de vida del dato (RV-8.8).
 *
 * Aplica `rv_retencion_politica`: identifica los registros que superaron su
 * periodo de conservación y ejecuta la acción configurada.
 *
 * Tres reglas gobiernan este módulo, y las tres existen porque **suprimir datos
 * es irreversible**:
 *
 * 1. **Simular antes de aplicar, siempre.** Una ejecución real solo se acepta
 *    referida a una simulación previa. No es una recomendación del manual: la
 *    restricción `ck_rv_retencion_ejecucion_origen` lo impone en la base.
 *
 * 2. **Lo que se aplica es lo que se revisó.** La simulación guarda una huella
 *    del conjunto afectado. Si al ejecutar el conjunto ya no coincide —porque
 *    entró un registro nuevo o cambió el estado de otro— la operación se
 *    detiene. Revisar tres expedientes y borrar tres mil es el accidente que
 *    esto evita.
 *
 * 3. **Sin fundamento legal no se aplica.** Las políticas cuyo fundamento sigue
 *    «por definir» se pueden simular cuantas veces se quiera, pero no ejecutar.
 *    Borrar los datos de una persona apoyándose en una regla que nadie ha
 *    validado jurídicamente es precisamente lo que la ley sanciona.
 */

export type AccionRetencion = "bloquear" | "suprimir" | "anonimizar"

export interface Politica {
	id: number
	entidad: string
	descripcion: string
	periodo_meses: number
	accion_al_vencer: AccionRetencion
	fundamento_legal: string | null
	activo: boolean
	ultima_ejecucion: Date | null
}

/** Un fundamento que empieza así es un pendiente, no un fundamento. */
const FUNDAMENTO_PENDIENTE = /^por definir/i

export const fundamentoConfirmado = (politica: Politica): boolean =>
	!!politica.fundamento_legal && !FUNDAMENTO_PENDIENTE.test(politica.fundamento_legal)

/**
 * Consulta que selecciona los candidatos de cada política.
 *
 * Cada una devuelve `id` y una `etiqueta` legible. La etiqueta es lo que lee
 * quien revisa la simulación: un listado de identificadores numéricos no
 * permite juzgar si la selección es correcta.
 *
 * `:meses` es el periodo de la política, no un valor fijo: cambiar la retención
 * es actualizar una fila, no tocar este archivo.
 */
const CONSULTAS: Record<string, string> = {
	// Donadores que nunca llegaron a tipificarse y llevan el periodo completo
	// sin actividad. Se excluyen los que ya están bloqueados o suprimidos: para
	// esos hay otra política.
	rv_donador_inactivo: `
		SELECT d.id, d.codigo_registro AS etiqueta
		  FROM rv_donador d
		 WHERE d.ciclo_dato = 'activo'
		   AND d.deletedAt IS NULL
		   AND d.updatedAt < DATEADD(MONTH, 0 - :meses, SYSDATETIMEOFFSET())
		   AND NOT EXISTS (
		       SELECT 1 FROM rv_donador_hla h
		        WHERE h.codigo_registro = d.codigo_registro AND h.deletedAt IS NULL)
		 ORDER BY d.id`,

	// Bloqueados que ya cumplieron el plazo de conservación posterior al bloqueo.
	rv_donador_bloqueado: `
		SELECT d.id, d.codigo_registro AS etiqueta
		  FROM rv_donador d
		 WHERE d.ciclo_dato = 'bloqueado'
		   AND d.deletedAt IS NULL
		   AND d.fecha_bloqueo IS NOT NULL
		   AND d.fecha_bloqueo < DATEADD(MONTH, 0 - :meses, SYSDATETIMEOFFSET())
		 ORDER BY d.id`,

	rv_donador_otp: `
		SELECT o.id, (N'OTP #' + CAST(o.id AS nvarchar(20))) AS etiqueta
		  FROM rv_donador_otp o
		 WHERE o.expira_en < DATEADD(MONTH, 0 - :meses, SYSDATETIMEOFFSET())
		 ORDER BY o.id`,

	rv_usuario_sesion: `
		SELECT s.id, (N'sesión #' + CAST(s.id AS nvarchar(20))) AS etiqueta
		  FROM rv_usuario_sesion s
		 WHERE s.expira_en < DATEADD(MONTH, 0 - :meses, SYSDATETIMEOFFSET())
		 ORDER BY s.id`,

	rv_busqueda: `
		SELECT b.id, (N'búsqueda #' + CAST(b.id AS nvarchar(20)) + N' · ' + b.criterio) AS etiqueta
		  FROM rv_busqueda b
		 WHERE b.anonimizada_en IS NULL
		   AND b.createdAt < DATEADD(MONTH, 0 - :meses, SYSDATETIMEOFFSET())
		 ORDER BY b.id`,
}

interface Candidato {
	id: string
	etiqueta: string
}

async function candidatosDe(politica: Politica): Promise<Candidato[]> {
	const consulta = CONSULTAS[politica.entidad]
	if (!consulta) throw new Error("Unknown policy")

	return sequelize.query<Candidato>(consulta, {
		type: QueryTypes.SELECT,
		replacements: { meses: politica.periodo_meses },
	})
}

/**
 * Huella del conjunto afectado.
 *
 * Se calcula sobre los identificadores y sobre la acción: si cambia cualquiera
 * de los dos, la simulación deja de valer. Incluir la acción evita el caso
 * sutil de simular un «bloquear» y aplicar un «suprimir» sobre las mismas filas
 * porque alguien editó la política entremedias.
 */
const huellaDe = (politica: Politica, candidatos: Candidato[]): string =>
	createHash("sha256")
		.update(`${politica.id}:${politica.accion_al_vencer}:${candidatos.map((c) => c.id).join(",")}`)
		.digest("hex")

export async function listarPoliticas(): Promise<
	(Politica & { fundamento_confirmado: boolean; candidatos: number })[]
> {
	const politicas = await sequelize.query<Politica>(
		`SELECT * FROM rv_retencion_politica WHERE deletedAt IS NULL ORDER BY id`,
		{ type: QueryTypes.SELECT },
	)

	return Promise.all(
		politicas.map(async (politica) => ({
			...politica,
			fundamento_confirmado: fundamentoConfirmado(politica),
			candidatos: politica.activo ? (await candidatosDe(politica)).length : 0,
		})),
	)
}

async function obtenerPolitica(politicaId: number): Promise<Politica> {
	const [politica] = await sequelize.query<Politica>(
		`SELECT * FROM rv_retencion_politica WHERE id = :id AND deletedAt IS NULL`,
		{ type: QueryTypes.SELECT, replacements: { id: politicaId } },
	)
	if (!politica) throw new Error("Policy not found")
	return politica
}

export interface Actor {
	usuarioId: number
	usuarioNombre?: string | null
	ip?: string | null
}

/**
 * Simula la aplicación de una política. **No modifica nada.**
 *
 * Devuelve el detalle completo de lo que se haría, y guarda la corrida para que
 * la ejecución real pueda referirse a ella.
 */
export async function simular(politicaId: number, actor: Actor) {
	const politica = await obtenerPolitica(politicaId)
	const candidatos = await candidatosDe(politica)
	const huella = huellaDe(politica, candidatos)

	const [simulacion] = await sequelize.query<{ id: string }>(
		`INSERT INTO rv_retencion_ejecucion
		    (politica_id, simulacion, huella, total_afectados, identificadores, usuario_id, usuario_nombre)
		 OUTPUT INSERTED.id
		 VALUES (:politicaId, 1, :huella, :total, :identificadores, :usuarioId, :usuarioNombre)`,
		{
			type: QueryTypes.SELECT,
			replacements: {
				politicaId: politica.id,
				huella,
				total: candidatos.length,
				identificadores: JSON.stringify(candidatos.map((c) => c.id)),
				usuarioId: actor.usuarioId,
				usuarioNombre: actor.usuarioNombre ?? null,
			},
		},
	)

	await registrarAuditoria({
		usuarioId: actor.usuarioId,
		usuarioNombre: actor.usuarioNombre,
		accion: "retencion_simulada",
		entidad: "rv_retencion_politica",
		entidadId: politica.id,
		datosDespues: {
			entidad: politica.entidad,
			accion: politica.accion_al_vencer,
			afectados: candidatos.length,
		},
		ip: actor.ip,
	})

	return {
		simulacion_id: simulacion!.id,
		politica: {
			id: politica.id,
			entidad: politica.entidad,
			descripcion: politica.descripcion,
			periodo_meses: politica.periodo_meses,
			accion: politica.accion_al_vencer,
			fundamento_legal: politica.fundamento_legal,
			fundamento_confirmado: fundamentoConfirmado(politica),
		},
		huella,
		total_afectados: candidatos.length,
		// Se acota la muestra: revisar diez mil etiquetas en pantalla no ayuda a
		// nadie, y el conjunto completo queda guardado en la ejecución.
		muestra: candidatos.slice(0, 50),
		muestra_truncada: candidatos.length > 50,
		/** FALSE cuando la política no se puede ejecutar todavía, y por qué. */
		aplicable: politica.activo && fundamentoConfirmado(politica) && candidatos.length > 0,
		impedimento: impedimentoDe(politica, candidatos.length),
	}
}

const impedimentoDe = (politica: Politica, afectados: number): string | null => {
	if (!politica.activo) return "La política está desactivada"
	if (!fundamentoConfirmado(politica)) {
		return "El fundamento legal sigue por definir. Se puede simular, pero no aplicar"
	}
	if (afectados === 0) return "No hay registros que hayan vencido su periodo de conservación"
	return null
}

/**
 * Tamaño de cada tanda de ids. Sequelize interpola los valores en el texto de
 * la sentencia; con decenas de miles de ids el `IN (...)` se vuelve inmanejable
 * para SQL Server, así que se parte. Todo corre en la misma transacción.
 */
const TANDA = 1000

async function porTandas(
	ids: string[],
	transaction: Transaction,
	sentencia: string,
): Promise<void> {
	for (let i = 0; i < ids.length; i += TANDA) {
		await sequelize.query(sentencia, {
			replacements: { ids: ids.slice(i, i + TANDA).map(Number) },
			transaction,
		})
	}
}

/** Ejecuta la acción sobre los identificadores seleccionados. */
export async function aplicarAccion(
	politica: Politica,
	ids: string[],
	transaction: Transaction,
): Promise<void> {
	switch (politica.entidad) {
		case "rv_donador_inactivo":
			// Bloquear, no borrar: el dato deja de tratarse pero sigue existiendo
			// mientras corre el plazo de la política de supresión.
			await porTandas(
				ids,
				transaction,
				`UPDATE rv_donador
				    SET ciclo_dato = 'bloqueado', fecha_bloqueo = SYSDATETIMEOFFSET(), estatus = 'baja',
				        motivo_baja = N'Vencimiento del periodo de conservación'
				  WHERE id IN (:ids)`,
			)
			break

		case "rv_donador_bloqueado":
			// Supresión: borrado lógico y marca de la fecha, que es lo que exige
			// `ck_rv_donador_bloqueo` para el ciclo 'suprimido'.
			await porTandas(
				ids,
				transaction,
				`UPDATE rv_donador
				    SET ciclo_dato = 'suprimido', fecha_supresion = SYSDATETIMEOFFSET(), deletedAt = SYSDATETIMEOFFSET()
				  WHERE id IN (:ids)`,
			)
			// El perfil genético se va con el titular: sin identidad asociada
			// dejaría de tener finalidad legítima.
			await porTandas(
				ids,
				transaction,
				`UPDATE rv_donador_hla SET disponible = 0, deletedAt = SYSDATETIMEOFFSET()
				  WHERE codigo_registro IN (
				        SELECT codigo_registro FROM rv_donador WHERE id IN (:ids))`,
			)
			break

		case "rv_donador_otp":
			await porTandas(ids, transaction, `DELETE FROM rv_donador_otp WHERE id IN (:ids)`)
			break

		case "rv_usuario_sesion":
			await porTandas(ids, transaction, `DELETE FROM rv_usuario_sesion WHERE id IN (:ids)`)
			break

		case "rv_busqueda":
			// Anonimizar: se conserva lo que tiene valor estadístico —criterio,
			// resultados, grado, duración— y se borra todo lo que apunta a una
			// persona: quién la hizo, desde dónde, y el genotipo del paciente.
			await porTandas(
				ids,
				transaction,
				`UPDATE rv_busqueda
				    SET usuario_id = NULL, ip = NULL, referencia_caso = NULL,
				        hla_paciente = N'{"anonimizado": true}',
				        anonimizada_en = SYSDATETIMEOFFSET()
				  WHERE id IN (:ids)`,
			)
			break

		default:
			throw new Error("Unknown policy")
	}
}

/**
 * Aplica una política, referida a la simulación que la respalda.
 *
 * Se recalculan los candidatos y se comprueba la huella: si el conjunto cambió
 * desde la simulación, se aborta sin tocar nada. Todo va en una transacción.
 */
export async function aplicar(simulacionId: number, actor: Actor) {
	const [simulacion] = await sequelize.query<{
		id: string
		politica_id: number
		simulacion: boolean
		huella: string
		total_afectados: number
	}>(`SELECT * FROM rv_retencion_ejecucion WHERE id = :id`, {
		type: QueryTypes.SELECT,
		replacements: { id: simulacionId },
	})

	if (!simulacion) throw new Error("Simulation not found")
	if (!simulacion.simulacion) throw new Error("Not a simulation")

	const politica = await obtenerPolitica(simulacion.politica_id)

	if (!politica.activo) throw new Error("Policy inactive")
	if (!fundamentoConfirmado(politica)) throw new Error("Legal basis pending")

	const candidatos = await candidatosDe(politica)
	const huellaActual = huellaDe(politica, candidatos)

	if (huellaActual !== simulacion.huella) {
		// Deliberadamente no se aplica «lo que coincida»: el conjunto revisado y
		// el conjunto real ya no son el mismo, y quien autorizó no autorizó esto.
		const error = new Error("Set changed")
		;(error as { detalle?: unknown }).detalle = {
			simulados: simulacion.total_afectados,
			actuales: candidatos.length,
		}
		throw error
	}

	if (!candidatos.length) throw new Error("Nothing to apply")

	const ids = candidatos.map((c) => c.id)

	await sequelize.transaction(async (transaction) => {
		await aplicarAccion(politica, ids, transaction)

		await sequelize.query(
			`INSERT INTO rv_retencion_ejecucion
			    (politica_id, simulacion, huella, total_afectados, identificadores,
			     simulacion_id, usuario_id, usuario_nombre)
			 VALUES (:politicaId, 0, :huella, :total, :identificadores,
			         :simulacionId, :usuarioId, :usuarioNombre)`,
			{
				replacements: {
					politicaId: politica.id,
					huella: huellaActual,
					total: ids.length,
					identificadores: JSON.stringify(ids),
					simulacionId: simulacion.id,
					usuarioId: actor.usuarioId,
					usuarioNombre: actor.usuarioNombre ?? null,
				},
				transaction,
			},
		)

		await sequelize.query(
			`UPDATE rv_retencion_politica SET ultima_ejecucion = SYSDATETIMEOFFSET() WHERE id = :id`,
			{ replacements: { id: politica.id }, transaction },
		)
	})

	await registrarAuditoria({
		usuarioId: actor.usuarioId,
		usuarioNombre: actor.usuarioNombre,
		accion: "retencion_aplicada",
		entidad: "rv_retencion_politica",
		entidadId: politica.id,
		datosDespues: {
			entidad: politica.entidad,
			accion: politica.accion_al_vencer,
			afectados: ids.length,
			// Los identificadores concretos se guardan para poder reconstruir qué
			// se tocó: sin ellos, «se suprimieron 240 registros» es incomprobable.
			identificadores: ids,
			simulacion_id: simulacion.id,
		},
		ip: actor.ip,
	})

	return {
		politica: politica.entidad,
		accion: politica.accion_al_vencer,
		afectados: ids.length,
		simulacion_id: simulacion.id,
	}
}

/** Historial de corridas, reales y simuladas. */
export async function historial(politicaId?: number) {
	return sequelize.query(
		`SELECT TOP 100 e.id, e.politica_id, p.entidad, p.accion_al_vencer AS accion, e.simulacion,
		        e.total_afectados, e.simulacion_id, e.usuario_nombre, e.createdAt
		   FROM rv_retencion_ejecucion e
		   JOIN rv_retencion_politica p ON p.id = e.politica_id
		  ${politicaId ? "WHERE e.politica_id = :politicaId" : ""}
		  ORDER BY e.id DESC`,
		{ type: QueryTypes.SELECT, replacements: { politicaId } },
	)
}

export default { listarPoliticas, simular, aplicar, historial }
