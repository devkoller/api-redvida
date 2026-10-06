/**
 * Generador de datos sintéticos válidos para las pruebas de carga (RV-9.3).
 *
 * Las CURP tienen dígito verificador, así que no sirve inventarlas al azar: el
 * servidor las rechazaría en validación y la prueba mediría el coste de
 * devolver un 400, no el de dar de alta a alguien. Aquí se construyen con el
 * mismo algoritmo que usa el Registro Nacional de Población.
 */
import { EDAD_MAXIMA, EDAD_MINIMA } from "@/modules/donadores/donadores.format"

const CONSONANTES = "BCDFGHJKLMNPQRSTVWXYZ"
const ENTIDADES = ["JC", "DF", "MC", "NL", "GT", "PL", "VZ", "BC", "SL", "TC"]

/**
 * Apellidos y nombres de los que se deriva el bloque de nombre de la CURP.
 *
 * El servidor comprueba que los cuatro primeros caracteres correspondan al
 * nombre capturado, así que no basta con aleatorizarlos: hay que construirlos
 * a partir de nombres reales. Se usa un catálogo pequeño y el bloque se calcula
 * con la misma regla del RENAPO.
 */
const PATERNOS = ["PRUEBA", "RAMIREZ", "MENDOZA", "TORRES", "VARGAS", "SALAZAR", "CORTES"]
/**
 * Apellido materno fijo: es la **marca** que identifica un dato sintético.
 *
 * Todo lo que genera este módulo —tanto lo que se inserta por SQL como lo que
 * se da de alta por la API durante el escenario de registro— queda marcado
 * así. Sin eso, las altas del escenario de carga se quedaban en el padrón
 * indistinguibles de un registro real, y limpiarlas obligaba a adivinar.
 */
export const MARCA_SINTETICA = "CARGA"
const MATERNOS = [MARCA_SINTETICA]
const NOMBRES = ["CARGA", "DANIEL", "FERNANDA", "GERARDO", "HELENA", "JULIAN", "KARINA"]

/** Primera vocal interna: la primera vocal después de la letra inicial. */
const primeraVocalInterna = (palabra: string): string => {
	for (let i = 1; i < palabra.length; i += 1) {
		if ("AEIOU".includes(palabra[i]!)) return palabra[i]!
	}
	return "X"
}

/** Primera consonante interna, para los caracteres 14 a 16. */
const primeraConsonanteInterna = (palabra: string): string => {
	for (let i = 1; i < palabra.length; i += 1) {
		const c = palabra[i]!
		if (!"AEIOU".includes(c)) return c === "Ñ" ? "X" : c
	}
	return "X"
}

/** Dígito verificador de la CURP. Idéntico al de `donadores.format.ts`. */
function digitoVerificador(curp17: string): string {
	const diccionario = "0123456789ABCDEFGHIJKLMNÑOPQRSTUVWXYZ"
	let suma = 0
	for (let i = 0; i < 17; i += 1) {
		suma += diccionario.indexOf(curp17.charAt(i)) * (18 - i)
	}
	const digito = 10 - (suma % 10)
	return digito === 10 ? "0" : String(digito)
}

const azar = <T>(lista: readonly T[] | string): T | string =>
	typeof lista === "string"
		? lista[Math.floor(Math.random() * lista.length)]!
		: lista[Math.floor(Math.random() * lista.length)]!

const dosDigitos = (n: number): string => String(n).padStart(2, "0")

export interface DonadorSintetico {
	nombre: string
	apellido_pat: string
	apellido_mat: string
	fecha_nacimiento: string
	sexo_id: 1 | 2
	curp: string
	email: string
}

/**
 * Construye un donador válido y único.
 *
 * `semilla` entra en el correo para garantizar unicidad entre ejecuciones
 * concurrentes; la CURP se aleatoriza en sus 17 primeros caracteres, que dan
 * espacio de sobra para las decenas de miles de altas de una prueba de carga.
 */
export function donadorSintetico(semilla: number | string): DonadorSintetico {
	// Fecha de nacimiento sorteada dentro de la ventana que da exactamente una
	// edad admisible, tomando los límites de `donadores.format` en vez de
	// literales.
	//
	// Antes se restaban los años y luego se aleatorizaba mes y día, lo que
	// producía un 17 cada vez que la fecha caía después del cumpleaños: altas
	// que el servidor rechaza y que una prueba de carga apunta como fallo. Y al
	// estrecharse el rango a 18-35, el sorteo seguía llegando hasta 55.
	const hoy = new Date()
	const masViejo = new Date(hoy)
	masViejo.setFullYear(hoy.getFullYear() - EDAD_MAXIMA - 1)
	masViejo.setDate(masViejo.getDate() + 1)
	const masJoven = new Date(hoy)
	masJoven.setFullYear(hoy.getFullYear() - EDAD_MINIMA)
	const nacimiento = new Date(
		masViejo.getTime() + Math.random() * (masJoven.getTime() - masViejo.getTime()),
	)

	const aa = String(nacimiento.getFullYear()).slice(2)
	const mm = dosDigitos(nacimiento.getMonth() + 1)
	const dd = dosDigitos(nacimiento.getDate())

	const hombre = Math.random() < 0.5
	const sexoCurp = hombre ? "H" : "M"

	const paterno = azar(PATERNOS) as string
	const materno = azar(MATERNOS) as string
	const nombre = azar(NOMBRES) as string

	// Bloque de nombre: inicial del paterno, su primera vocal interna, inicial
	// del materno e inicial del nombre. El servidor lo recalcula y lo compara.
	const iniciales = paterno[0]! + primeraVocalInterna(paterno) + materno[0]! + nombre[0]!
	const internas =
		primeraConsonanteInterna(paterno) +
		primeraConsonanteInterna(materno) +
		primeraConsonanteInterna(nombre)
	// Homoclave: dígito para nacidos antes del 2000, letra a partir de ese año.
	// Con el rango 18-35 la mayoría de los nacimientos ya son posteriores al
	// 2000, así que fijar siempre un dígito daba CURPs inverosímiles.
	const homoclave =
		nacimiento.getFullYear() < 2000
			? String(Math.floor(Math.random() * 10))
			: String.fromCharCode(65 + Math.floor(Math.random() * 26))

	const curp17 = `${iniciales}${aa}${mm}${dd}${sexoCurp}${azar(ENTIDADES)}${internas}${homoclave}`
	const curp = curp17 + digitoVerificador(curp17)

	return {
		nombre,
		apellido_pat: paterno,
		apellido_mat: materno,
		fecha_nacimiento: `${nacimiento.getFullYear()}-${mm}-${dd}`,
		sexo_id: hombre ? 1 : 2,
		curp,
		email: `carga.${semilla}.${Date.now().toString(36)}@ejemplo.mx`,
	}
}

/** Perfil HLA sintético con la nomenclatura que espera el parser. */
export function hlaSintetico(): Record<string, [string, string]> {
	const alelos: Record<string, string[]> = {
		A: ["01:01", "02:01", "03:01", "11:01", "24:02", "26:01", "29:02", "68:01"],
		B: ["07:02", "08:01", "15:01", "35:01", "39:05", "44:03", "51:01", "52:01"],
		C: ["03:04", "04:01", "05:01", "06:02", "07:01", "07:02", "12:03", "16:01"],
		DRB1: ["01:01", "03:01", "04:07", "07:01", "08:02", "11:01", "13:01", "15:01"],
		DQB1: ["02:01", "03:01", "03:02", "04:02", "05:01", "06:02", "06:03", "06:04"],
	}

	const perfil: Record<string, [string, string]> = {}
	for (const [locus, lista] of Object.entries(alelos)) {
		perfil[locus] = [azar(lista) as string, azar(lista) as string]
	}
	return perfil
}
