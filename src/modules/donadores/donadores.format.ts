import { createHash } from "crypto"

/**
 * Normalización y validación de datos de identidad del donador.
 *
 * Adaptado de `empleado-server/src/modules/his/donadores/donadores.format.ts`,
 * con dos añadidos que aquí sí importan:
 *
 * - Coherencia del **sexo** contra el carácter 11 de la CURP. En el banco de
 *   sangre no se validaba; aquí sí, porque el sexo entra en el expediente del
 *   donador (NOM-253) y una incoherencia delata un error de captura.
 * - `calcularEdad` con el rango **18–35** de donación de CMH, que la base no
 *   valida por CHECK (depende de la fecha actual, una función no determinista).
 */

// Estructura oficial: 4 letras + AAMMDD + H/M/X + entidad + 3 consonantes
// internas + homoclave + dígito verificador.
const CURP_REGEX =
	/^([A-Z][AEIOUX][A-Z]{2}\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])[HMX](?:AS|B[CS]|C[CLMSH]|D[FG]|G[TR]|HG|JC|M[CNS]|N[ETL]|OC|PL|Q[TR]|S[PLR]|T[CSL]|VZ|YN|ZS|NE)[B-DF-HJ-NP-TV-Z]{3}[A-Z\d])(\d)$/

/** Partículas que el Registro Nacional de Población ignora al armar la CURP. */
const CONECTORES_NOMBRE = new Set([
	"DE", "DEL", "LA", "LAS", "LOS", "Y", "MC", "MAC",
	"VON", "VAN", "DA", "DAS", "DI", "DIE", "DD", "EL",
])

/** Nombres tan comunes que la CURP toma el segundo nombre en su lugar. */
const NOMBRES_COMUNES = new Set(["JOSE", "J", "J.", "MARIA", "MA", "MA."])

export const EDAD_MINIMA = 18
export const EDAD_MAXIMA = 35

// -----------------------------------------------------------------------------
// Normalizadores
// -----------------------------------------------------------------------------

export const normalizeText = (value: unknown): string => String(value ?? "").trim()

export const normalizeUpperNoAccent = (value: unknown): string =>
	normalizeText(value)
		.normalize("NFD")
		.replace(/[\u0300-\u036f]/g, "")
		.toUpperCase()

export const normalizeEmail = (value: unknown): string => normalizeText(value).toLowerCase()

/**
 * SHA-256 del correo normalizado.
 *
 * Es lo que permite verificar unicidad y buscar por correo cuando la columna
 * `email` quede cifrada en RV-8.4, sin tener que descifrar toda la tabla.
 */
export const hashEmail = (value: unknown): string =>
	createHash("sha256").update(normalizeEmail(value)).digest("hex")

/** Deja solo dígitos; útil para teléfonos capturados con guiones y espacios. */
export const normalizePhone = (value: unknown): string | null => {
	const digitos = normalizeText(value).replace(/\D/g, "")
	return digitos.length > 0 ? digitos : null
}

const sanitizarPalabra = (value: string): string =>
	normalizeUpperNoAccent(value)
		.replace(/[^A-ZÑ ]/g, " ")
		.replace(/\s+/g, " ")
		.trim()

const aLetraCurp = (value: string): string => {
	const normalizada = String(value || "").replace(/Ñ/g, "X")
	return /^[A-Z]$/.test(normalizada) ? normalizada : "X"
}

const partirNombre = (value: string): string[] =>
	sanitizarPalabra(value)
		.split(" ")
		.filter(Boolean)
		.filter((palabra) => !CONECTORES_NOMBRE.has(palabra))

const primeraVocalInterna = (value: string): string => {
	const palabra = sanitizarPalabra(value).replace(/[^A-ZÑ]/g, "")
	for (let i = 1; i < palabra.length; i += 1) {
		if ("AEIOU".includes(palabra[i]!)) return aLetraCurp(palabra[i]!)
	}
	return "X"
}

const elegirNombreDePila = (nombres: string): string => {
	const palabras = partirNombre(nombres)
	if (palabras.length === 0) return ""
	if (palabras.length > 1 && NOMBRES_COMUNES.has(palabras[0]!)) return palabras[1]!
	return palabras[0]!
}

// -----------------------------------------------------------------------------
// Fechas y edad
// -----------------------------------------------------------------------------

export const parseDateOnly = (value: unknown): Date | null => {
	const normalizada = normalizeText(value)
	if (!/^\d{4}-\d{2}-\d{2}$/.test(normalizada)) return null
	// Se ancla a mediodía UTC: construir la fecha a medianoche local hace que en
	// husos negativos —como el de Jalisco— el día se corra hacia atrás.
	const fecha = new Date(`${normalizada}T12:00:00Z`)
	return Number.isNaN(fecha.getTime()) ? null : fecha
}

export const toDateOnly = (fecha: Date): string => fecha.toISOString().slice(0, 10)

export const addDays = (fecha: Date, dias: number): Date =>
	new Date(fecha.getTime() + dias * 24 * 60 * 60 * 1000)

export const addMinutes = (fecha: Date, minutos: number): Date =>
	new Date(fecha.getTime() + minutos * 60 * 1000)

export const addMonths = (fecha: Date, meses: number): Date => {
	const siguiente = new Date(fecha)
	siguiente.setMonth(siguiente.getMonth() + meses)
	return siguiente
}

/** Edad cumplida a la fecha de referencia (hoy por omisión). */
export const calcularEdad = (fechaNacimiento: unknown, referencia = new Date()): number | null => {
	const nacimiento = parseDateOnly(fechaNacimiento)
	if (!nacimiento) return null

	let edad = referencia.getUTCFullYear() - nacimiento.getUTCFullYear()
	const mes = referencia.getUTCMonth() - nacimiento.getUTCMonth()
	if (mes < 0 || (mes === 0 && referencia.getUTCDate() < nacimiento.getUTCDate())) {
		edad -= 1
	}
	return edad
}

export const edadEnRango = (fechaNacimiento: unknown, referencia = new Date()): boolean => {
	const edad = calcularEdad(fechaNacimiento, referencia)
	return edad !== null && edad >= EDAD_MINIMA && edad <= EDAD_MAXIMA
}

// -----------------------------------------------------------------------------
// CURP
// -----------------------------------------------------------------------------

const digitoVerificadorCurp = (curp17: string): string => {
	const diccionario = "0123456789ABCDEFGHIJKLMNÑOPQRSTUVWXYZ"
	let suma = 0
	for (let i = 0; i < 17; i += 1) {
		suma += diccionario.indexOf(curp17.charAt(i)) * (18 - i)
	}
	const digito = 10 - (suma % 10)
	return digito === 10 ? "0" : String(digito)
}

/** Estructura, entidad federativa y dígito verificador. No valida la persona. */
export const isValidCurp = (value: unknown): boolean => {
	const curp = normalizeUpperNoAccent(value)
	const coincidencia = curp.match(CURP_REGEX)
	if (!coincidencia) return false
	return coincidencia[2] === digitoVerificadorCurp(coincidencia[1]!)
}

const bloqueNombreEsperado = (persona: {
	nombre: string
	apellidoPat: string
	apellidoMat?: string | null
}): string => {
	const paterno = partirNombre(persona.apellidoPat)[0] || ""
	const materno = partirNombre(persona.apellidoMat || "")[0] || ""
	const nombre = elegirNombreDePila(persona.nombre)

	return [
		aLetraCurp(paterno.charAt(0) || "X"),
		primeraVocalInterna(paterno),
		aLetraCurp(materno.charAt(0) || "X"),
		aLetraCurp(nombre.charAt(0) || "X"),
	].join("")
}

const tokenNacimientoYYMMDD = (value: unknown): string => {
	const fecha = parseDateOnly(value)
	if (!fecha) return ""
	const anio = String(fecha.getUTCFullYear()).slice(2)
	const mes = String(fecha.getUTCMonth() + 1).padStart(2, "0")
	const dia = String(fecha.getUTCDate()).padStart(2, "0")
	return `${anio}${mes}${dia}`
}

/** Clave del catálogo `rv_cat_sexo` → carácter 11 de la CURP. */
const SEXO_A_CURP: Record<string, string> = {
	MASCULINO: "H",
	FEMENINO: "M",
	NO_BINARIO: "X",
}

export interface PersonaCurp {
	nombre: string
	apellidoPat: string
	apellidoMat?: string | null
	fechaNacimiento: string
	/** Clave del catálogo (`MASCULINO`…). Si no se envía, no se valida el sexo. */
	sexoClave?: string | null
}

export interface ResultadoCurp {
	valid: boolean
	estructuraValida: boolean
	nombreCoincide: boolean
	fechaCoincide: boolean
	sexoCoincide: boolean
	bloqueNombreCurp?: string
	bloqueNombreEsperado?: string
	fechaCurp?: string
	fechaEsperada?: string
	sexoCurp?: string
	sexoEsperado?: string
}

/**
 * Coherencia de los primeros 11 caracteres de la CURP contra los datos que la
 * persona capturó: bloque de nombre, fecha de nacimiento y sexo.
 *
 * Devuelve el desglose completo —y no un booleano— para que el controller
 * pueda decir *qué* no coincide. "Su CURP no corresponde con su fecha de
 * nacimiento" es accionable; "CURP inválida" hace que la persona abandone el
 * registro.
 */
export const validateCurpAgainstPersonData = (
	curpValue: unknown,
	persona: PersonaCurp,
): ResultadoCurp => {
	const curp = normalizeUpperNoAccent(curpValue)

	if (!isValidCurp(curp)) {
		return {
			valid: false,
			estructuraValida: false,
			nombreCoincide: false,
			fechaCoincide: false,
			sexoCoincide: false,
		}
	}

	const bloqueCurp = curp.slice(0, 4)
	const bloqueEsperado = bloqueNombreEsperado(persona)
	const fechaCurp = curp.slice(4, 10)
	const fechaEsperada = tokenNacimientoYYMMDD(persona.fechaNacimiento)
	const sexoCurp = curp.charAt(10)
	const sexoEsperado = persona.sexoClave ? SEXO_A_CURP[persona.sexoClave] : undefined

	const nombreCoincide = bloqueCurp === bloqueEsperado
	const fechaCoincide = Boolean(fechaEsperada) && fechaCurp === fechaEsperada
	// Sin clave de sexo no hay nada que contrastar: se da por válido en vez de
	// rechazar por un dato que no se pidió.
	const sexoCoincide = sexoEsperado === undefined || sexoCurp === sexoEsperado

	return {
		valid: nombreCoincide && fechaCoincide && sexoCoincide,
		estructuraValida: true,
		nombreCoincide,
		fechaCoincide,
		sexoCoincide,
		bloqueNombreCurp: bloqueCurp,
		bloqueNombreEsperado: bloqueEsperado,
		fechaCurp,
		fechaEsperada,
		sexoCurp,
		sexoEsperado,
	}
}

/** `RVMX-XXXXXXXXXXXX`, el formato que impone `ck_rv_donador_codigo`. */
export const isValidCodigoRegistro = (value: unknown): boolean =>
	/^RVMX-[A-Z2-7]{12}$/.test(normalizeText(value))

/** Deja el nombre listo para guardar: sin acentos, en mayúsculas, sin dobles espacios. */
export const normalizeNombre = (value: unknown): string =>
	normalizeUpperNoAccent(value).replace(/\s+/g, " ").trim()
