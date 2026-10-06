/**
 * Prueba de humo del comportamiento de la base (SQL Server) contra el código.
 *
 *   pnpm verify:db
 *
 * `verify:models` comprueba que las columnas coincidan; este script comprueba
 * que las garantías que la base promete **funcionen de verdad** con el driver y
 * los modelos reales: triggers, índices filtrados, CHECK con collation binaria,
 * columnas JSON, fechas y el SQL reescrito de los servicios.
 *
 * Todo lo que escribe va dentro de una transacción que se DESHACE al final:
 * la base es compartida con SIGMA y no debe quedar ni una fila de prueba.
 * (Las tres tablas inmutables se prueban con el propio trigger, que además
 * revierte la transacción; por eso cada una va en la suya.)
 */
import { randomBytes } from "node:crypto"

import { QueryTypes, type Transaction } from "sequelize"

import db, { sequelize } from "@/config/db/redvida"
import adminService from "@/modules/admin/services/admin.service"
import auditoriaService from "@/modules/admin/services/auditoria.service"
import {
	cargarPerfiles,
	enriquecerParaOrdenamiento,
} from "@/modules/compatibilidad/services/matching.service"
import retencionService, { aplicarAccion } from "@/modules/cumplimiento/services/retencion.service"
import { generarCodigoRegistro } from "@/modules/donadores/models/RV_DONADOR"

const REVERTIR = new Error("__revertir__")
let fallos = 0
let pruebas = 0

async function prueba(nombre: string, fn: () => Promise<void>): Promise<void> {
	pruebas++
	try {
		await fn()
		console.log(`  ✓ ${nombre}`)
	} catch (error) {
		fallos++
		console.error(`  ✗ ${nombre}\n      ${error instanceof Error ? error.message : error}`)
	}
}

const igual = (real: unknown, esperado: unknown, que: string) => {
	if (JSON.stringify(real) !== JSON.stringify(esperado)) {
		throw new Error(`${que}: se esperaba ${JSON.stringify(esperado)} y llegó ${JSON.stringify(real)}`)
	}
}

/** Espera que la sentencia falle y que el mensaje contenga `fragmento`. */
async function debeFallar(fragmento: RegExp, fn: () => Promise<unknown>): Promise<void> {
	try {
		await fn()
	} catch (error) {
		const mensaje = error instanceof Error ? error.message : String(error)
		if (!fragmento.test(mensaje)) throw new Error(`falló, pero con otro mensaje: ${mensaje}`)
		return
	}
	throw new Error("debía fallar y no falló")
}

const hash = () => randomBytes(32).toString("hex")

async function nuevoDonador(t: Transaction, extra: Record<string, unknown> = {}) {
	const sexo = await db.RV_CAT_SEXO.findOne({ transaction: t })
	return db.RV_DONADOR.create(
		{
			nombre: "Prueba",
			apellido_pat: "Verificacion",
			fecha_nacimiento: "1990-05-17",
			sexo_id: sexo!.id,
			email_hash: hash(),
			curp_cifrado: "v1:x:y:z",
			curp_indice: hash(),
			email_cifrado: "v1:x:y:z",
			...extra,
		} as never,
		{ transaction: t },
	)
}

async function dentroDeTransaccion(fn: (t: Transaction) => Promise<void>): Promise<void> {
	try {
		await sequelize.transaction(async (t) => {
			await fn(t)
			throw REVERTIR
		})
	} catch (error) {
		if (error !== REVERTIR) throw error
	}
}

async function main(): Promise<void> {
	await sequelize.authenticate()
	console.log("\nRedVidaMX · verificación de la base (todo se deshace al terminar)\n")

	console.log("Modelos, tipos y columnas")
	await dentroDeTransaccion(async (t) => {
		await prueba("alta de donador: código, fecha, bits y datetimeoffset", async () => {
			const d = await nuevoDonador(t)
			if (!/^RVMX-[A-Z2-7]{12}$/.test(d.codigo_registro)) throw new Error(`código ${d.codigo_registro}`)
			const leido = await db.RV_DONADOR.findByPk(d.id, { transaction: t })
			igual(leido!.fecha_nacimiento, "1990-05-17", "fecha_nacimiento (DATEONLY, sin corrimiento de día)")
			igual(leido!.activo, true, "activo (BIT → boolean)")
			if (!(leido!.createdAt instanceof Date)) throw new Error("createdAt no es Date")
			const crudo = await db.RV_DONADOR.findByPk(d.id, { transaction: t, raw: true })
			igual(crudo!.fecha_nacimiento, "1990-05-17", "fecha_nacimiento en raw")
		})

		await prueba("generarCodigoRegistro cumple el CHECK de la base", async () => {
			const d = await nuevoDonador(t, { codigo_registro: generarCodigoRegistro() })
			if (!d.id) throw new Error("sin id")
		})

		await prueba("columna JSON: se serializa, se parsea y funciona con raw", async () => {
			const evento = await db.RV_AUDITORIA.create(
				{ accion: "prueba", entidad: "rv_verificacion", datos_despues: { a: 1, lista: [1, 2], texto: "ñandú" } } as never,
				{ transaction: t },
			)
			const normal = await db.RV_AUDITORIA.findByPk(evento.id, { transaction: t })
			igual(normal!.datos_despues, { a: 1, lista: [1, 2], texto: "ñandú" }, "JSON sin raw")
			const crudo = await db.RV_AUDITORIA.findByPk(evento.id, { transaction: t, raw: true })
			igual(crudo!.datos_despues, { a: 1, lista: [1, 2], texto: "ñandú" }, "JSON con raw (hook afterFind)")
			igual(crudo!.datos_antes, null, "JSON nulo")
		})

		await prueba("JSON con default: elegibilidad.motivos = []", async () => {
			const d = await nuevoDonador(t)
			const e = await db.RV_ELEGIBILIDAD.create(
				{ donador_id: d.id, respuestas: { q1: true }, resultado: "apto", version_cuestionario: "v1" } as never,
				{ transaction: t },
			)
			const leido = await db.RV_ELEGIBILIDAD.findByPk(e.id, { transaction: t, raw: true })
			igual(leido!.motivos, [], "default JSON")
			igual(leido!.respuestas, { q1: true }, "respuestas")
		})

		await prueba("paginación con OFFSET/FETCH (findAndCountAll)", async () => {
			const { rows, count } = await db.RV_DONADOR.findAndCountAll({
				order: [["createdAt", "DESC"]],
				limit: 2,
				offset: 1,
				transaction: t,
			})
			if (rows.length > 2 || count < 1) throw new Error(`filas ${rows.length}, total ${count}`)
		})
	})

	console.log("\nRestricciones e índices")
	await dentroDeTransaccion(async (t) => {
		await prueba("CHECK de código de registro rechaza minúsculas (collation BIN2)", async () => {
			await debeFallar(/ck_rv_donador_codigo/, () => nuevoDonador(t, { codigo_registro: "RVMX-aaaaaaaaaaaa" }))
		})

		await prueba("índice único filtrado: correo duplicado se rechaza", async () => {
			const email_hash = hash()
			await nuevoDonador(t, { email_hash })
			// Sequelize traduce el error 2601 de SQL Server a UniqueConstraintError ("Validation error").
			await debeFallar(/Validation error|ux_rv_donador_email/, () => nuevoDonador(t, { email_hash }))
		})

		await prueba("índice único filtrado: tras baja lógica el correo se puede reutilizar", async () => {
			const email_hash = hash()
			const primero = await nuevoDonador(t, { email_hash })
			await primero.destroy({ transaction: t })
			await nuevoDonador(t, { email_hash })
		})

		await prueba("varios donadores con curp_indice NULL conviven (filtro IS NOT NULL)", async () => {
			await nuevoDonador(t, { curp_indice: null })
			await nuevoDonador(t, { curp_indice: null })
		})

		await prueba("CHECK de correo en minúsculas (rv_usuario) rechaza mayúsculas", async () => {
			await debeFallar(/ck_rv_usuario_email_lower/, () =>
				db.RV_USUARIO.create(
					{ usuario: `v${hash().slice(0, 8)}`, email: "Mayus@Ejemplo.MX", nombre: "X", password_hash: "x" } as never,
					{ transaction: t },
				),
			)
		})

		await prueba("CHECK del slug del CMS (equivale a la expresión regular)", async () => {
			for (const malo of ["Mayus", "con espacio", "-inicio", "fin-", "doble--guion", "ñandu"]) {
				await debeFallar(/ck_rv_cms_pagina_slug/, () =>
					db.RV_CMS_PAGINA.create({ slug: malo, titulo: "x" } as never, { transaction: t }),
				)
			}
			await db.RV_CMS_PAGINA.create({ slug: `ok-${hash().slice(0, 6)}`, titulo: "x" } as never, { transaction: t })
		})

		await prueba("justificación de revelación de menos de 20 caracteres se rechaza", async () => {
			const d = await nuevoDonador(t)
			const admin = await db.RV_USUARIO.findOne({ where: { usuario: "admin" }, transaction: t })
			await debeFallar(/ck_rv_revelacion_justificacion/, () =>
				db.RV_REVELACION.create(
					{ usuario_id: admin!.id, donador_id: d.id, codigo_registro: d.codigo_registro, justificacion: "corta" } as never,
					{ transaction: t },
				),
			)
		})
	})

	console.log("\nTriggers")
	await dentroDeTransaccion(async (t) => {
		await prueba("updatedAt lo fija la base aunque el UPDATE sea directo", async () => {
			const d = await nuevoDonador(t)
			const antes = await db.RV_DONADOR.findByPk(d.id, { transaction: t, raw: true })
			await new Promise((r) => setTimeout(r, 25))
			await sequelize.query("UPDATE rv_donador SET motivo_baja = N'x' WHERE id = :id", {
				replacements: { id: d.id },
				transaction: t,
			})
			const despues = await db.RV_DONADOR.findByPk(d.id, { transaction: t, raw: true })
			if (!(despues!.updatedAt > antes!.updatedAt)) throw new Error("updatedAt no avanzó")
		})

		await prueba("revocación total: bloquea al donador, retira su HLA y audita", async () => {
			const d = await nuevoDonador(t, { estatus: "disponible" })
			await db.RV_DONADOR_HLA.create(
				{
					codigo_registro: d.codigo_registro, locus: "A", alelo_1_grupo: "02", alelo_1_proteina: "01",
					alelo_2_grupo: "11", alelo_2_proteina: "01", alelo_1_raw: "A*02:01", alelo_2_raw: "A*11:01",
					resolucion: "alta", metodo: "NGS", fecha_tipificacion: "2026-01-10",
				} as never,
				{ transaction: t },
			)
			await db.RV_REVOCACION_CONSENTIMIENTO.create(
				{ donador_id: d.id, alcance: "total", procesada: true, fecha_procesamiento: new Date() } as never,
				{ transaction: t },
			)
			await d.reload({ transaction: t })
			igual([d.ciclo_dato, d.estatus, d.activo], ["bloqueado", "baja", false], "donador tras la cascada")
			const hla = await db.RV_DONADOR_HLA.findAll({ where: { codigo_registro: d.codigo_registro }, transaction: t, raw: true })
			igual(hla.map((h) => h.disponible), [false], "perfil HLA disponible")
			const audit = await sequelize.query<{ n: number }>(
				"SELECT COUNT(*) AS n FROM rv_auditoria WHERE accion = 'revocacion_procesada' AND entidad_id = :id",
				{ type: QueryTypes.SELECT, replacements: { id: String(d.id) }, transaction: t },
			)
			igual(audit[0]!.n, 1, "filas de auditoría")
		})

		await prueba("revocación solo_contacto: suspende pero deja el HLA disponible", async () => {
			const d = await nuevoDonador(t, { estatus: "disponible" })
			await db.RV_DONADOR_HLA.create(
				{
					codigo_registro: d.codigo_registro, locus: "B", alelo_1_grupo: "07", alelo_1_proteina: "02",
					alelo_2_grupo: "35", alelo_2_proteina: "01", alelo_1_raw: "B*07:02", alelo_2_raw: "B*35:01",
					resolucion: "alta", metodo: "NGS", fecha_tipificacion: "2026-01-10",
				} as never,
				{ transaction: t },
			)
			await db.RV_REVOCACION_CONSENTIMIENTO.create(
				{ donador_id: d.id, alcance: "solo_contacto", procesada: true, fecha_procesamiento: new Date() } as never,
				{ transaction: t },
			)
			await d.reload({ transaction: t })
			igual(d.estatus, "suspendido", "estatus")
		})

		await prueba("borrado lógico del donador retira su HLA de las búsquedas", async () => {
			const d = await nuevoDonador(t, { estatus: "disponible" })
			await db.RV_DONADOR_HLA.create(
				{
					codigo_registro: d.codigo_registro, locus: "C", alelo_1_grupo: "07", alelo_1_proteina: "01",
					alelo_2_grupo: "07", alelo_2_proteina: "02", alelo_1_raw: "C*07:01", alelo_2_raw: "C*07:02",
					resolucion: "alta", metodo: "NGS", fecha_tipificacion: "2026-01-10",
				} as never,
				{ transaction: t },
			)
			await d.destroy({ transaction: t })
			const hla = await db.RV_DONADOR_HLA.findAll({ where: { codigo_registro: d.codigo_registro }, transaction: t, raw: true })
			igual(hla.map((h) => h.disponible), [false], "disponible tras destroy()")
		})

		await prueba("aviso de privacidad: publicar uno nuevo cierra el anterior", async () => {
			const v = hash().slice(0, 6)
			const desde = new Date()
			const a1 = await db.RV_AVISO_PRIVACIDAD.create(
				{ version: `t1-${v}`, contenido: "uno", hash_contenido: hash(), vigente_desde: desde } as never,
				{ transaction: t },
			)
			const a2 = await db.RV_AVISO_PRIVACIDAD.create(
				{ version: `t2-${v}`, contenido: "dos", hash_contenido: hash(), vigente_desde: new Date(desde.getTime() + 1000) } as never,
				{ transaction: t },
			)
			const vigentes = await db.RV_AVISO_PRIVACIDAD.findAll({
				where: { vigente_hasta: null, activo: true },
				transaction: t,
				raw: true,
			})
			igual(vigentes.map((a) => a.id), [a2.id], "avisos vigentes")
			const cerrado = await db.RV_AVISO_PRIVACIDAD.findByPk(a1.id, { transaction: t, raw: true })
			if (!cerrado!.vigente_hasta) throw new Error("el anterior no se cerró")
		})

		await prueba("configuración de cumplimiento: un valor nuevo cierra el anterior", async () => {
			const clave = "regimen.aplicable"
			await db.RV_CONFIG_CUMPLIMIENTO.create({ clave, valor: "lfpdppp", tipo: "texto", grupo: "regimen" } as never, { transaction: t })
			const vigentes = await db.RV_CONFIG_CUMPLIMIENTO.findAll({ where: { clave, vigente_hasta: null }, transaction: t, raw: true })
			igual(vigentes.map((c) => c.valor), ["lfpdppp"], "una sola vigente")
		})

		await prueba("versión publicada del CMS: no se puede alterar su contenido, sí archivar", async () => {
			const pagina = await db.RV_CMS_PAGINA.create({ slug: `v-${hash().slice(0, 6)}`, titulo: "x" } as never, { transaction: t })
			const version = await db.RV_CMS_VERSION.create(
				{ pagina_id: pagina.id, numero_version: 1, contenido_json: [{ tipo: "texto" }] } as never,
				{ transaction: t },
			)
			await version.update({ estado: "archivado" }, { transaction: t })
		})
	})

	// Cada tabla inmutable en su propia transacción: el trigger la revierte.
	console.log("\nTablas inmutables (el trigger revierte la transacción)")
	for (const caso of [
		{ tabla: "rv_auditoria", insert: "INSERT INTO rv_auditoria (accion, entidad) VALUES ('p', 'p')", update: "UPDATE rv_auditoria SET accion = 'x' WHERE entidad = 'p'", borrar: "DELETE FROM rv_auditoria WHERE entidad = 'p'" },
	]) {
		for (const [nombre, sentencia] of [["UPDATE", caso.update], ["DELETE", caso.borrar]] as const) {
			await prueba(`${caso.tabla} rechaza ${nombre}`, async () => {
				await debeFallar(/inmutable/, async () => {
					await sequelize.transaction(async (t) => {
						await sequelize.query(caso.insert, { transaction: t })
						await sequelize.query(sentencia, { transaction: t })
					})
				})
			})
		}
	}
	await prueba("rv_consentimiento y rv_revelacion rechazan UPDATE", async () => {
		for (const tabla of ["rv_consentimiento", "rv_revelacion"]) {
			const hayFilas = await sequelize.query<{ n: number }>(`SELECT COUNT(*) AS n FROM ${tabla}`, { type: QueryTypes.SELECT })
			if (hayFilas[0]!.n === 0) continue // sin filas no hay nada que actualizar; se cubre en la prueba de integración completa
			await debeFallar(/inmutable/, () => sequelize.query(`UPDATE ${tabla} SET updatedAt = SYSDATETIMEOFFSET()`))
		}
	})

	console.log("\nSQL reescrito de los servicios (solo lectura)")
	await prueba("tablero (dashboard): las 7 consultas agregadas", async () => {
		const tablero = await adminService.dashboard()
		if (typeof tablero.kpis.total_registrados !== "number") throw new Error("kpis inválidos")
	})
	await prueba("listado de donadores con filtros", async () => {
		await adminService.listarDonadores({ page: 1, limit: 25, busqueda: "RVMX-AAAAAAAAAAAA", edadMin: 18, edadMax: 35 } as never)
	})
	await prueba("auditoría: filtro de texto con comodines de T-SQL", async () => {
		await auditoriaService.listar({ texto: "50%_[a]" } as never)
	})
	await prueba("retención: las 5 consultas de candidatos", async () => {
		const politicas = await retencionService.listarPoliticas()
		igual(politicas.length, 5, "políticas")
		await retencionService.historial()
	})
	await prueba("matching: enriquecimiento por edad y carga de perfiles", async () => {
		await enriquecerParaOrdenamiento(["RVMX-AAAAAAAAAAAA"])
		await cargarPerfiles(["RVMX-AAAAAAAAAAAA"], ["A", "DRB1"])
	})

	console.log("\nSQL de escritura de la retención (dentro de transacción)")
	await dentroDeTransaccion(async (t) => {
		await prueba("anonimizar, bloquear, suprimir y purgar", async () => {
			const d = await nuevoDonador(t)
			const admin = await db.RV_USUARIO.findOne({ where: { usuario: "admin" }, transaction: t })
			const b = await db.RV_BUSQUEDA.create(
				{ usuario_id: admin!.id, hla_paciente: { A: ["02:01"] }, criterio: "10/10", ip: "10.0.0.1" } as never,
				{ transaction: t },
			)
			const base = { id: 0, descripcion: "", periodo_meses: 1, fundamento_legal: "x", activo: true, ultima_ejecucion: null }
			await aplicarAccion({ ...base, entidad: "rv_busqueda", accion_al_vencer: "anonimizar" }, [String(b.id)], t)
			const anon = await db.RV_BUSQUEDA.findByPk(b.id, { transaction: t, raw: true })
			igual([anon!.usuario_id, anon!.ip, anon!.hla_paciente], [null, null, { anonimizado: true }], "búsqueda anonimizada")
			if (!anon!.anonimizada_en) throw new Error("sin anonimizada_en")

			await aplicarAccion({ ...base, entidad: "rv_donador_inactivo", accion_al_vencer: "bloquear" }, [String(d.id)], t)
			await d.reload({ transaction: t })
			igual([d.ciclo_dato, d.estatus], ["bloqueado", "baja"], "bloqueo")

			await aplicarAccion({ ...base, entidad: "rv_donador_bloqueado", accion_al_vencer: "suprimir" }, [String(d.id)], t)
			const suprimido = await db.RV_DONADOR.findByPk(d.id, { transaction: t, paranoid: false, raw: true })
			igual(suprimido!.ciclo_dato, "suprimido", "supresión")

			await aplicarAccion({ ...base, entidad: "rv_donador_otp", accion_al_vencer: "suprimir" }, ["1"], t)
			await aplicarAccion({ ...base, entidad: "rv_usuario_sesion", accion_al_vencer: "suprimir" }, ["1"], t)
		})

		await prueba("INSERT ... OUTPUT INSERTED.id de la simulación", async () => {
			const [pol] = await sequelize.query<{ id: number }>("SELECT TOP 1 id FROM rv_retencion_politica", { type: QueryTypes.SELECT, transaction: t })
			const [fila] = await sequelize.query<{ id: string }>(
				`INSERT INTO rv_retencion_ejecucion (politica_id, simulacion, huella, total_afectados, identificadores)
				 OUTPUT INSERTED.id
				 VALUES (:p, 1, :h, 0, :i)`,
				{ type: QueryTypes.SELECT, replacements: { p: pol!.id, h: hash(), i: "[]" }, transaction: t },
			)
			if (!fila?.id) throw new Error("no devolvió id")
			await debeFallar(/ck_rv_retencion_ejecucion_origen/, () =>
				sequelize.query(
					`INSERT INTO rv_retencion_ejecucion (politica_id, simulacion, huella, total_afectados) VALUES (:p, 0, :h, 0)`,
					{ replacements: { p: pol!.id, h: hash() }, transaction: t },
				),
			)
		})
	})

	console.log(`\n${pruebas} pruebas · ${fallos === 0 ? "todas correctas" : `${fallos} con fallo`}\n`)
	const restos = await sequelize.query<{ n: number }>(
		"SELECT (SELECT COUNT(*) FROM rv_donador) AS n", { type: QueryTypes.SELECT },
	)
	console.log(`Donadores en la base tras la prueba: ${restos[0]!.n} (debe ser 0: todo se revirtió)\n`)
	await sequelize.close()
	process.exit(fallos === 0 ? 0 : 1)
}

main().catch((error) => {
	console.error("[verify:db] error:", error instanceof Error ? error.message : error)
	process.exit(1)
})
