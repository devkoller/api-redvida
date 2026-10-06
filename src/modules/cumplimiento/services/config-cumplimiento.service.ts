import db from "@/config/db/redvida"
import { registrarAuditoria } from "@/core"

/**
 * Configuración del régimen de cumplimiento.
 *
 * Es lo que convierte el bloqueante B-1 —quién es el responsable y qué ley
 * aplica— en un cambio de datos. El sistema implementa la obligación más
 * estricta de cada tema; lo que difiere entre regímenes se lee de aquí.
 *
 * La caché es por proceso y con TTL corto: estos valores cambian muy rara vez,
 * pero cuando cambian tienen efectos legales y no conviene que una instancia se
 * quede con un plazo viejo durante horas.
 */

const TTL_MS = 60 * 1000

interface ValorConfig {
	valor: string | null
	tipo: string
	confirmado: boolean
	fundamentoLegal: string | null
}

let cache: Map<string, ValorConfig> | null = null
let cacheExpira = 0

async function cargar(): Promise<Map<string, ValorConfig>> {
	if (cache && Date.now() < cacheExpira) return cache

	const filas = await db.RV_CONFIG_CUMPLIMIENTO.findAll({
		where: { vigente_hasta: null },
		attributes: ["clave", "valor", "tipo", "confirmado", "fundamento_legal"],
		raw: true,
	})

	cache = new Map(
		filas.map((fila) => [
			fila.clave,
			{
				valor: fila.valor,
				tipo: fila.tipo,
				confirmado: fila.confirmado,
				fundamentoLegal: fila.fundamento_legal,
			},
		]),
	)
	cacheExpira = Date.now() + TTL_MS
	return cache
}

export const invalidarCache = (): void => {
	cache = null
	cacheExpira = 0
}

export async function obtenerTexto(clave: string, porOmision = ""): Promise<string> {
	const config = await cargar()
	return config.get(clave)?.valor ?? porOmision
}

export async function obtenerNumero(clave: string, porOmision: number): Promise<number> {
	const config = await cargar()
	const valor = Number(config.get(clave)?.valor)
	return Number.isFinite(valor) ? valor : porOmision
}

/** Claves cuyo valor sigue siendo provisional. Alimenta el aviso del panel. */
export async function clavesSinConfirmar(): Promise<string[]> {
	const config = await cargar()
	return [...config.entries()].filter(([, v]) => !v.confirmado).map(([clave]) => clave)
}

/**
 * Días inhábiles fijos. **Provisional**: falta incorporar el calendario oficial
 * de días inhábiles que publique la autoridad, que incluye periodos
 * vacacionales variables cada año.
 *
 * Mientras tanto se consideran solo sábados, domingos y los días de descanso
 * obligatorio del artículo 74 de la Ley Federal del Trabajo con fecha fija.
 * Calcular de menos aquí es el error seguro: adelanta la fecha límite, nunca la
 * retrasa.
 */
const DIAS_INHABILES_FIJOS = new Set([
	"01-01", // Año nuevo
	"02-05", // Promulgación de la Constitución
	"03-21", // Natalicio de Benito Juárez
	"05-01", // Día del trabajo
	"09-16", // Independencia
	"11-20", // Revolución
	"12-25", // Navidad
])

const esInhabil = (fecha: Date): boolean => {
	const dia = fecha.getUTCDay()
	if (dia === 0 || dia === 6) return true

	const mesDia = `${String(fecha.getUTCMonth() + 1).padStart(2, "0")}-${String(
		fecha.getUTCDate(),
	).padStart(2, "0")}`
	return DIAS_INHABILES_FIJOS.has(mesDia)
}

/**
 * Suma días hábiles a una fecha.
 *
 * Los plazos de las leyes de datos personales se cuentan en días **hábiles**,
 * no naturales. Contarlos como naturales acortaría el plazo real y produciría
 * alertas de vencimiento equivocadas.
 */
export function sumarDiasHabiles(desde: Date, dias: number): Date {
	const fecha = new Date(
		Date.UTC(desde.getUTCFullYear(), desde.getUTCMonth(), desde.getUTCDate(), 12, 0, 0),
	)
	let restantes = dias

	while (restantes > 0) {
		fecha.setUTCDate(fecha.getUTCDate() + 1)
		if (!esInhabil(fecha)) restantes -= 1
	}
	return fecha
}

/**
 * Fecha límite de respuesta para una solicitud ARCO, según el plazo vigente.
 *
 * Antes este campo se guardaba pero nadie lo calculaba. Ahora sale de la
 * configuración, así que cambiar de régimen es actualizar una fila.
 */
export async function calcularFechaLimiteArco(fechaSolicitud = new Date()): Promise<{
	fechaLimite: string
	diasHabiles: number
	confirmado: boolean
}> {
	const config = await cargar()
	const entrada = config.get("plazos.arco_respuesta_dias_habiles")
	const diasHabiles = Number(entrada?.valor) || 20

	const fechaLimite = sumarDiasHabiles(fechaSolicitud, diasHabiles)

	return {
		fechaLimite: fechaLimite.toISOString().slice(0, 10),
		diasHabiles,
		confirmado: entrada?.confirmado ?? false,
	}
}

/** Datos del responsable, para sustituir los marcadores del aviso. */
export async function obtenerResponsable() {
	const config = await cargar()
	const leer = (clave: string) => config.get(clave)?.valor ?? ""

	return {
		nombre: leer("responsable.nombre"),
		domicilio: leer("responsable.domicilio"),
		email: leer("responsable.email_datos"),
		telefono: leer("responsable.telefono"),
		figura: leer("responsable.figura_redvida"),
		regimen: leer("regimen.aplicable"),
		autoridad: leer("autoridad.nombre"),
		autoridadEstatal: leer("autoridad.estatal"),
	}
}

/** Resumen del estado de cumplimiento. Lo consume el panel administrativo. */
export async function resumenCumplimiento() {
	const config = await cargar()
	const pendientes = await clavesSinConfirmar()

	return {
		regimen: config.get("regimen.aplicable")?.valor ?? "por_definir",
		figura_redvida: config.get("responsable.figura_redvida")?.valor ?? "por_definir",
		federacion_rnt: config.get("federacion.rnt")?.valor ?? "por_definir",
		federacion_wmda: config.get("federacion.wmda")?.valor ?? "no",
		plazo_arco_dias_habiles: Number(config.get("plazos.arco_respuesta_dias_habiles")?.valor) || 20,
		claves_sin_confirmar: pendientes,
		total_sin_confirmar: pendientes.length,
		/** TRUE cuando todo está validado y el registro puede abrirse al público. */
		listo_para_produccion: pendientes.length === 0,
	}
}
