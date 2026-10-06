import { XMLParser } from "fast-xml-parser"
import * as XLSX from "xlsx"

/**
 * Lectura de los formatos con los que el laboratorio entrega tipificaciones.
 *
 * Su única responsabilidad es convertir CSV, XLSX o HML en una lista uniforme
 * de `FilaCruda`. **No valida nomenclatura HLA ni toca la base de datos**: de
 * eso se encarga la ingesta, que así puede tratar los tres formatos igual.
 */

export type FormatoLote = "CSV" | "XLSX" | "HML"

/** Una fila tal como viene del archivo, sin interpretar. */
export interface FilaCruda {
	/** 1-indexado y referido al archivo original, para que el reporte de errores sea accionable */
	linea: number
	codigo_registro: string
	locus: string
	alelo_1: string
	alelo_2: string
	gl_string?: string
	metodo?: string
	laboratorio?: string
	fecha?: string
}

export class ArchivoParseError extends Error {
	constructor(message: string) {
		super(message)
		this.name = "ArchivoParseError"
	}
}

/** Nombres de columna que se aceptan para cada campo, ya normalizados. */
const ALIAS: Record<keyof Omit<FilaCruda, "linea">, string[]> = {
	codigo_registro: ["codigo_registro", "codigo", "donor_id", "donorid", "id_donador"],
	locus: ["locus", "loci", "gen"],
	alelo_1: ["alelo_1", "alelo1", "allele_1", "allele1", "a1"],
	alelo_2: ["alelo_2", "alelo2", "allele_2", "allele2", "a2"],
	gl_string: ["gl_string", "glstring", "gl"],
	metodo: ["metodo", "método", "method", "tecnica", "técnica"],
	laboratorio: ["laboratorio", "lab", "laboratory"],
	fecha: ["fecha", "fecha_tipificacion", "date", "typing_date"],
}

const normalizarEncabezado = (valor: string): string =>
	String(valor ?? "")
		.trim()
		.toLowerCase()
		.normalize("NFD")
		.replace(/[\u0300-\u036f]/g, "")
		.replace(/[\s-]+/g, "_")

/** Mapea los encabezados del archivo a los campos canónicos. */
function mapearColumnas(encabezados: string[]): Map<keyof Omit<FilaCruda, "linea">, number> {
	const normalizados = encabezados.map(normalizarEncabezado)
	const mapa = new Map<keyof Omit<FilaCruda, "linea">, number>()

	for (const [campo, alias] of Object.entries(ALIAS) as [
		keyof Omit<FilaCruda, "linea">,
		string[],
	][]) {
		const indice = normalizados.findIndex((encabezado) => alias.includes(encabezado))
		if (indice >= 0) mapa.set(campo, indice)
	}

	const obligatorias: (keyof Omit<FilaCruda, "linea">)[] = [
		"codigo_registro",
		"locus",
		"alelo_1",
		"alelo_2",
	]
	const faltantes = obligatorias.filter((campo) => !mapa.has(campo))
	if (faltantes.length > 0) {
		throw new ArchivoParseError(
			`Al archivo le faltan columnas obligatorias: ${faltantes.join(", ")}. ` +
				`Encabezados encontrados: ${encabezados.join(", ")}`,
		)
	}

	return mapa
}

const valorDe = (
	fila: unknown[],
	mapa: Map<keyof Omit<FilaCruda, "linea">, number>,
	campo: keyof Omit<FilaCruda, "linea">,
): string => {
	const indice = mapa.get(campo)
	if (indice === undefined) return ""
	return String(fila[indice] ?? "").trim()
}

const construirFila = (
	fila: unknown[],
	mapa: Map<keyof Omit<FilaCruda, "linea">, number>,
	linea: number,
): FilaCruda => ({
	linea,
	codigo_registro: valorDe(fila, mapa, "codigo_registro"),
	locus: valorDe(fila, mapa, "locus"),
	alelo_1: valorDe(fila, mapa, "alelo_1"),
	alelo_2: valorDe(fila, mapa, "alelo_2"),
	gl_string: valorDe(fila, mapa, "gl_string") || undefined,
	metodo: valorDe(fila, mapa, "metodo") || undefined,
	laboratorio: valorDe(fila, mapa, "laboratorio") || undefined,
	fecha: valorDe(fila, mapa, "fecha") || undefined,
})

// -----------------------------------------------------------------------------
// CSV
// -----------------------------------------------------------------------------

/**
 * Divide una línea de CSV respetando comillas.
 *
 * Se implementa a mano en vez de traer una dependencia: el formato que entrega
 * el laboratorio es plano —sin saltos de línea dentro de las celdas— y una
 * librería completa de CSV sería más superficie de la que hace falta.
 */
function partirLineaCsv(linea: string, separador: string): string[] {
	const celdas: string[] = []
	let actual = ""
	let enComillas = false

	for (let i = 0; i < linea.length; i++) {
		const caracter = linea[i]!

		if (caracter === '"') {
			// Comilla doble escapada dentro de un campo entrecomillado.
			if (enComillas && linea[i + 1] === '"') {
				actual += '"'
				i++
			} else {
				enComillas = !enComillas
			}
			continue
		}

		if (caracter === separador && !enComillas) {
			celdas.push(actual)
			actual = ""
			continue
		}

		actual += caracter
	}
	celdas.push(actual)
	return celdas.map((celda) => celda.trim())
}

function parsearCsv(contenido: string): FilaCruda[] {
	// El BOM que agrega Excel al guardar como CSV rompe el primer encabezado.
	const texto = contenido.replace(/^﻿/, "")
	const lineas = texto.split(/\r?\n/).filter((linea) => linea.trim().length > 0)

	if (lineas.length === 0) throw new ArchivoParseError("El archivo CSV está vacío")

	// Detección del separador: el laboratorio puede entregar coma, punto y coma
	// o tabulador según la configuración regional de quien exportó.
	const encabezadoCrudo = lineas[0]!
	const candidatos = [",", ";", "\t"]
	const separador =
		candidatos.reduce((mejor, actual) =>
			encabezadoCrudo.split(actual).length > encabezadoCrudo.split(mejor).length ? actual : mejor,
		) ?? ","

	const encabezados = partirLineaCsv(encabezadoCrudo, separador)
	const mapa = mapearColumnas(encabezados)

	const filas: FilaCruda[] = []
	for (let i = 1; i < lineas.length; i++) {
		const celdas = partirLineaCsv(lineas[i]!, separador)
		// `i + 1` porque la línea 1 es el encabezado y el usuario cuenta desde 1.
		filas.push(construirFila(celdas, mapa, i + 1))
	}

	return filas
}

// -----------------------------------------------------------------------------
// XLSX
// -----------------------------------------------------------------------------

function parsearXlsx(buffer: Buffer): FilaCruda[] {
	const libro = XLSX.read(buffer, { type: "buffer", cellDates: false })
	const nombreHoja = libro.SheetNames[0]
	if (!nombreHoja) throw new ArchivoParseError("El archivo no contiene ninguna hoja")

	const hoja = libro.Sheets[nombreHoja]!
	const matriz = XLSX.utils.sheet_to_json<unknown[]>(hoja, {
		header: 1,
		blankrows: false,
		defval: "",
		raw: false,
	})

	if (matriz.length === 0) throw new ArchivoParseError("La hoja está vacía")

	const encabezados = (matriz[0] ?? []).map((celda) => String(celda ?? ""))
	const mapa = mapearColumnas(encabezados)

	return matriz
		.slice(1)
		.map((fila, indice) => construirFila(fila, mapa, indice + 2))
		.filter((fila) => fila.codigo_registro.length > 0 || fila.locus.length > 0)
}

// -----------------------------------------------------------------------------
// HML
// -----------------------------------------------------------------------------

const comoArreglo = <T>(valor: T | T[] | undefined): T[] => {
	if (valor === undefined || valor === null) return []
	return Array.isArray(valor) ? valor : [valor]
}

/**
 * HML — *Histoimmunogenetics Markup Language*, el XML con el que los
 * laboratorios reportan tipificación.
 *
 * Se recorre la estructura `hml > sample > typing > allele-assignment` y se
 * extrae la GL String de cada locus. La implementación cubre el subconjunto que
 * se usa en la práctica; un HML con estructuras poco comunes producirá filas
 * vacías, no una excepción, y quedará reportado como error de fila.
 */
function parsearHml(contenido: string): FilaCruda[] {
	const parser = new XMLParser({
		ignoreAttributes: false,
		attributeNamePrefix: "@",
		// Sin esto, un id numérico como "0012" se convertiría a 12.
		parseAttributeValue: false,
		parseTagValue: false,
		trimValues: true,
	})

	let documento: any
	try {
		documento = parser.parse(contenido)
	} catch (error) {
		throw new ArchivoParseError(
			`El archivo HML no es XML válido: ${error instanceof Error ? error.message : ""}`,
		)
	}

	const hml = documento?.hml ?? documento?.["hml:hml"]
	if (!hml) throw new ArchivoParseError("El archivo no tiene un elemento raíz <hml>")

	const filas: FilaCruda[] = []
	let contador = 1

	for (const muestra of comoArreglo<any>(hml.sample)) {
		const codigoRegistro = String(muestra?.["@id"] ?? muestra?.["@center-code"] ?? "").trim()

		for (const typing of comoArreglo<any>(muestra?.typing)) {
			const laboratorio = String(typing?.["@gene-family"] ?? "").trim() || undefined
			const fecha = String(typing?.["@date"] ?? "").trim() || undefined
			const metodo = typing?.["typing-method"]?.sbt?.["@locus"] ? "SBT" : "NGS"

			for (const asignacion of comoArreglo<any>(typing?.["allele-assignment"])) {
				for (const glstring of comoArreglo<any>(asignacion?.["glstring"])) {
					const texto = String(typeof glstring === "string" ? glstring : (glstring?.["#text"] ?? ""))
						.trim()
					if (!texto) continue

					// De la GL String se extrae el locus y las dos copias; la
					// interpretación fina la hace el parser de nomenclatura.
					const [copia1 = "", copia2 = ""] = texto.split("^")[0]!.split("+")
					const locus = (copia1.match(/(?:HLA-)?([A-Z]{1,4}[0-9]?)\*/i)?.[1] ?? "").toUpperCase()

					filas.push({
						linea: contador++,
						codigo_registro: codigoRegistro,
						locus,
						alelo_1: copia1.trim(),
						alelo_2: (copia2 || copia1).trim(),
						gl_string: texto,
						metodo,
						laboratorio,
						fecha,
					})
				}
			}
		}
	}

	if (filas.length === 0) {
		throw new ArchivoParseError("El archivo HML no contiene ninguna tipificación legible")
	}

	return filas
}

// -----------------------------------------------------------------------------

/** Deduce el formato por la extensión del nombre de archivo. */
export function formatoPorNombre(nombre: string): FormatoLote {
	const extension = nombre.toLowerCase().split(".").pop() ?? ""
	if (extension === "csv" || extension === "txt" || extension === "tsv") return "CSV"
	if (extension === "xlsx" || extension === "xls") return "XLSX"
	if (extension === "hml" || extension === "xml") return "HML"
	throw new ArchivoParseError(
		`Extensión no admitida: ".${extension}". Se aceptan CSV, XLSX y HML`,
	)
}

export function parsearArchivo(buffer: Buffer, formato: FormatoLote): FilaCruda[] {
	switch (formato) {
		case "CSV":
			return parsearCsv(buffer.toString("utf8"))
		case "XLSX":
			return parsearXlsx(buffer)
		case "HML":
			return parsearHml(buffer.toString("utf8"))
	}
}
