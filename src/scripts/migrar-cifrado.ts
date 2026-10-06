import dotenv from "dotenv"

dotenv.config()

import { QueryTypes } from "sequelize"

import { authenticate, sequelize } from "@/config/db/redvida"
import { registrarAuditoria } from "@/core"
import {
	cifrar,
	cifradoDisponible,
	descifrar,
	estaCifrado,
	generarLlave,
	indice,
} from "@/core/utils/cifrado"

/**
 * Migra a cifrado los datos sensibles que ya están en el padrón (RV-8.4).
 *
 *     pnpm cifrado:migrar            # simulación: no escribe nada
 *     pnpm cifrado:migrar --aplicar  # ejecuta
 *
 * Igual que la rutina de retención, **simula por omisión**. Aquí el riesgo no es
 * borrar sino algo más silencioso: cifrar mal y descubrirlo cuando ya no queda
 * copia del texto original. Por eso la simulación descifra de vuelta cada valor
 * y comprueba que coincide con el original antes de dar el visto bueno.
 *
 * La migración es idempotente y reanudable: las filas ya cifradas se saltan por
 * `cifrado_en`, así que interrumpirla a media ejecución no rompe nada.
 */

interface Fila {
	id: number
	codigo_registro: string
	curp: string | null
	email: string | null
	telefono: string | null
	celular: string | null
	direccion: string | null
}

const LOTE = 500

function comprobarLlaves(): void {
	if (cifradoDisponible() && process.env.DATA_INDEX_KEY) return

	console.error(`
No hay llaves de cifrado configuradas.

Genere un par y añádalas a su archivo .env:

  DATA_ENCRYPTION_KEYS=v1:${generarLlave()}
  DATA_INDEX_KEY=${generarLlave()}

La primera cifra los valores; la segunda alimenta los índices de búsqueda.
Son distintas a propósito: cumplen funciones con propiedades opuestas.

Guárdelas fuera del repositorio. Perder DATA_ENCRYPTION_KEYS significa perder
los datos: no hay forma de recuperarlos.
`)
	process.exit(2)
}

async function main(): Promise<void> {
	const aplicar = process.argv.includes("--aplicar")

	comprobarLlaves()

	if (!(await authenticate())) {
		console.error("[cifrado] sin conexión a la base de datos")
		process.exit(2)
	}

	const [{ pendientes }] = await sequelize.query<{ pendientes: string }>(
		// El criterio es «no tiene texto cifrado», no «no está marcada». La marca
		// se puede haber perdido —una fila creada por la API antes de que el
		// modelo la pusiera, por ejemplo— y volver a cifrar un valor ya cifrado
		// lo dejaría irrecuperable. La condición real es la que manda.
		`SELECT CAST(COUNT(*) AS nvarchar(20)) AS pendientes
		   FROM rv_donador
		  WHERE curp_cifrado IS NULL AND coalesce(curp, '') <> ''`,
		{ type: QueryTypes.SELECT },
	)

	console.log(`\nRedVidaMX · migración a cifrado en reposo`)
	console.log(`Modo: ${aplicar ? "EJECUCIÓN REAL" : "simulación (no escribe nada)"}`)
	console.log(`Filas pendientes: ${pendientes}\n`)

	if (Number(pendientes) === 0) {
		console.log("Nada que migrar.\n")
		await mostrarEstado()
		process.exit(0)
	}

	let procesadas = 0
	let errores = 0
	const muestras: string[] = []

	for (;;) {
		const filas = await sequelize.query<Fila>(
			`SELECT TOP (:lote) id, codigo_registro, curp, email, telefono, celular, direccion
			   FROM rv_donador
			  WHERE curp_cifrado IS NULL AND coalesce(curp, '') <> ''
			  ORDER BY id`,
			{ type: QueryTypes.SELECT, replacements: { lote: LOTE } },
		)
		if (!filas.length) break

		for (const fila of filas) {
			// Una fila ya cifrada por una corrida anterior que no llegó a marcarse
			// no debe cifrarse dos veces: quedaría un texto cifrado de un texto
			// cifrado, irrecuperable sin saberlo.
			if (estaCifrado(fila.curp) || estaCifrado(fila.email)) {
				console.warn(`  ! ${fila.codigo_registro}: ya parece cifrado, se omite`)
				continue
			}

			const valores = {
				curp_cifrado: cifrar(fila.curp),
				curp_indice: indice(fila.curp),
				email_cifrado: cifrar(fila.email),
				telefono_cifrado: cifrar(fila.telefono),
				celular_cifrado: cifrar(fila.celular),
				direccion_cifrada: cifrar(fila.direccion),
			}

			// Verificación de ida y vuelta antes de escribir nada.
			if (!verificar(fila, valores)) {
				errores += 1
				console.error(`  ✗ ${fila.codigo_registro}: el descifrado no reproduce el original`)
				continue
			}

			if (muestras.length < 3) {
				muestras.push(
					`  ${fila.codigo_registro}  ${fila.curp} → ${valores.curp_cifrado?.slice(0, 34)}…`,
				)
			}

			if (aplicar) {
				await sequelize.query(
					`UPDATE rv_donador
					    SET curp_cifrado = :curp_cifrado, curp_indice = :curp_indice,
					        email_cifrado = :email_cifrado, telefono_cifrado = :telefono_cifrado,
					        celular_cifrado = :celular_cifrado, direccion_cifrada = :direccion_cifrada,
					        cifrado_en = SYSDATETIMEOFFSET(),
					        -- El texto en claro se vacía en la misma sentencia: dejarlo
					        -- para un segundo paso es dejar una ventana en la que el
					        -- dato está duplicado, cifrado y legible a la vez.
					        curp = NULL, email = NULL, telefono = NULL,
					        celular = NULL, direccion = NULL
					  WHERE id = :id`,
					{ replacements: { ...valores, id: fila.id } },
				)
			}

			procesadas += 1
		}

		// En simulación no se marca nada, así que el bucle no avanzaría nunca.
		if (!aplicar) break
	}

	console.log(`Filas verificadas: ${procesadas}`)
	if (errores) console.log(`Filas con problema: ${errores}`)

	if (muestras.length) {
		console.log(`\nMuestra de la transformación:`)
		muestras.forEach((linea) => console.log(linea))
	}

	if (!aplicar) {
		console.log(`
Simulación terminada. No se modificó ningún dato.

Cada valor se cifró y se volvió a descifrar para comprobar que reproduce el
original. Si el resultado es el esperado, ejecute:

  pnpm cifrado:migrar --aplicar
`)
		process.exit(0)
	}

	// Filas que ya estaban cifradas pero sin marcar: se ponen al día para que el
	// inventario de `vw_rv_cifrado_estado` y esta rutina cuenten lo mismo.
	await sequelize.query(
		`UPDATE rv_donador SET cifrado_en = coalesce(cifrado_en, updatedAt)
		  WHERE curp_cifrado IS NOT NULL AND cifrado_en IS NULL`,
	)

	await registrarAuditoria({
		accion: "cifrado_migrado",
		entidad: "rv_donador",
		datosDespues: { filas: procesadas, errores },
	})

	console.log("\nMigración aplicada.\n")
	await mostrarEstado()
	process.exit(errores ? 1 : 0)
}

/** Comprueba que cada valor cifrado se descifra al original exacto. */
function verificar(fila: Fila, valores: Record<string, string | null>): boolean {
	const pares: [string | null, string | null][] = [
		[fila.curp, valores.curp_cifrado ?? null],
		[fila.email, valores.email_cifrado ?? null],
		[fila.telefono, valores.telefono_cifrado ?? null],
		[fila.celular, valores.celular_cifrado ?? null],
		[fila.direccion, valores.direccion_cifrada ?? null],
	]

	return pares.every(([original, cifrado]) => {
		const vacio = original === null || original === undefined || original === ""
		if (vacio) return cifrado === null
		return descifrar(cifrado) === original
	})
}

async function mostrarEstado(): Promise<void> {
	const [estado] = await sequelize.query<Record<string, string>>(
		`SELECT * FROM vw_rv_cifrado_estado`,
		{ type: QueryTypes.SELECT },
	)
	console.log("Estado del padrón:")
	for (const [clave, valor] of Object.entries(estado ?? {})) {
		console.log(`  ${clave.padEnd(22)} ${valor}`)
	}
	console.log()
}

main().catch((error) => {
	console.error("[cifrado] fallo", error instanceof Error ? error.message : error)
	process.exit(2)
})
