import dotenv from "dotenv"

dotenv.config()

import { createHash } from "node:crypto"

import { QueryTypes } from "sequelize"

import { sequelize } from "@/config/db/redvida"
import { cifrar, indice } from "@/core/utils/cifrado"
import { MARCA_SINTETICA, donadorSintetico, hlaSintetico } from "./generador"

/**
 * Padrón sintético para las pruebas de carga (RV-9.3).
 *
 *     pnpm carga:sembrar 5000
 *     pnpm carga:sembrar --limpiar
 *
 * Medir la búsqueda de compatibilidad contra tres donadores no dice nada: el
 * prefiltro devuelve el padrón entero y el emparejamiento en memoria no llega a
 * notarse. El riesgo #3 del plan —«el volumen degrada la búsqueda»— solo se
 * puede evaluar con un padrón del tamaño que se espera tener.
 *
 * Los registros se insertan por SQL y no por la API: pasar 5.000 altas por el
 * endpoint tardaría minutos y mediría el registro, no la búsqueda. Van marcados
 * con `apellido_mat = 'CARGA_SINTETICO'` para poder borrarlos después sin tocar
 * datos reales.
 */

const MARCA = MARCA_SINTETICA
const LOTE = 500

async function limpiar(): Promise<void> {
	// Dos sentencias en un lote: primero los perfiles (FK por codigo_registro) y
	// luego los donadores. `@@ROWCOUNT` refleja el último DELETE.
	const [{ borrados }] = await sequelize.query<{ borrados: number }>(
		`DELETE FROM rv_donador_hla
		  WHERE codigo_registro IN (SELECT codigo_registro FROM rv_donador WHERE apellido_mat = :marca);
		 DELETE FROM rv_donador WHERE apellido_mat = :marca;
		 SELECT @@ROWCOUNT AS borrados;`,
		{ type: QueryTypes.SELECT, replacements: { marca: MARCA } },
	)

	console.log(`  ${borrados} donadores sintéticos eliminados`)
}

async function sembrar(cantidad: number): Promise<void> {
	const [{ sexo1 }] = await sequelize.query<{ sexo1: number }>(
		`SELECT MIN(id) AS sexo1 FROM rv_cat_sexo`,
		{ type: QueryTypes.SELECT },
	)

	let insertados = 0
	const inicio = Date.now()

	for (let base = 0; base < cantidad; base += LOTE) {
		const tanda = Math.min(LOTE, cantidad - base)
		const donadores = Array.from({ length: tanda }, (_, i) => donadorSintetico(`s${base + i}`))

		await sequelize.transaction(async (transaction) => {
			for (const d of donadores) {
				const [fila] = await sequelize.query<{ codigo_registro: string }>(
					`INSERT INTO rv_donador
					     (nombre, apellido_pat, apellido_mat, fecha_nacimiento, sexo_id,
					      curp_cifrado, curp_indice, email_cifrado, email_hash,
					      estatus, email_verificado, cifrado_en)
					 OUTPUT INSERTED.codigo_registro
					 VALUES (:nombre, :paterno, :marca, :nacimiento, :sexo,
					         :curpCifrado, :curpIndice, :emailCifrado, :emailHash,
					         'disponible', 1, SYSDATETIMEOFFSET())`,
					{
						type: QueryTypes.SELECT,
						transaction,
						replacements: {
							nombre: d.nombre,
							paterno: d.apellido_pat,
							marca: MARCA,
							nacimiento: d.fecha_nacimiento,
							sexo: d.sexo_id === 1 ? sexo1 : sexo1 + 1,
							curpCifrado: cifrar(d.curp),
							curpIndice: indice(d.curp),
							emailCifrado: cifrar(d.email),
							// El hash del correo usa SHA-256, no el HMAC del índice.
							emailHash: createHash("sha256").update(d.email.toLowerCase()).digest("hex"),
						},
					},
				)

				const perfil = hlaSintetico()
				for (const [locus, [a1, a2]] of Object.entries(perfil)) {
					await sequelize.query(
						`INSERT INTO rv_donador_hla
						     (codigo_registro, locus, alelo_1_grupo, alelo_1_proteina,
						      alelo_2_grupo, alelo_2_proteina, alelo_1_raw, alelo_2_raw,
						      resolucion, metodo, fecha_tipificacion, disponible)
						 VALUES (:codigo, :locus, :g1, :p1, :g2, :p2, :raw1, :raw2,
						         'alta', 'NGS', CAST(GETDATE() AS date), 1)`,
						{
							transaction,
							replacements: {
								codigo: fila!.codigo_registro,
								locus,
								g1: a1.split(":")[0],
								p1: a1.split(":")[1],
								g2: a2.split(":")[0],
								p2: a2.split(":")[1],
								raw1: `${locus}*${a1}`,
								raw2: `${locus}*${a2}`,
							},
						},
					)
				}
				insertados += 1
			}
		})

		process.stdout.write(`\r  ${insertados}/${cantidad} donadores…`)
	}

	const segundos = ((Date.now() - inicio) / 1000).toFixed(1)
	console.log(`\n  ${insertados} donadores con perfil HLA completo en ${segundos} s`)
}

async function main(): Promise<void> {
	try {
		await sequelize.authenticate()
	} catch (error) {
		console.error("[sembrar] sin conexión a la base de datos.", error instanceof Error ? error.message : "")
		process.exit(2)
	}

	console.log("\nRedVidaMX · padrón sintético para pruebas de carga\n")

	if (process.argv.includes("--limpiar")) {
		await limpiar()
		process.exit(0)
	}

	const cantidad = Number(process.argv[2]) || 5000

	// Se limpia primero: sembrar dos veces duplicaría el padrón y las medidas
	// dejarían de ser comparables entre corridas.
	await limpiar()
	await sembrar(cantidad)

	const [conteo] = await sequelize.query<{ donadores: number; perfiles: number }>(
		`SELECT (SELECT COUNT(*) FROM rv_donador WHERE deletedAt IS NULL) AS donadores,
		        (SELECT COUNT(*) FROM rv_donador_hla WHERE disponible = 1) AS perfiles`,
		{ type: QueryTypes.SELECT },
	)
	console.log(`\n  padrón total: ${conteo!.donadores} donadores · ${conteo!.perfiles} perfiles HLA\n`)
	process.exit(0)
}

main().catch((error) => {
	console.error("\n[sembrar] fallo", error instanceof Error ? error.message : error)
	process.exit(2)
})
