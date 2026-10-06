import dotenv from "dotenv"

dotenv.config()

import { QueryTypes } from "sequelize"
import { generateSync } from "otplib"

import { sequelize } from "@/config/db/redvida"
import { donadorSintetico, hlaSintetico } from "./generador"

/**
 * Pruebas de carga (RV-9.3).
 *
 *     pnpm carga                 # los tres escenarios
 *     pnpm carga registro        # solo uno
 *
 * Se implementa a mano en vez de con k6 porque los escenarios necesitan datos
 * **válidos y únicos** por petición —una CURP con dígito verificador correcto,
 * un correo que no exista—. Con datos inválidos la prueba mediría el coste de
 * devolver un 400, que no es lo que interesa saber.
 *
 * Objetivos del plan: p95 < 800 ms en lectura, p95 < 2 s en registro, sin 5xx.
 */

const API = process.env.CARGA_API || "http://localhost:3000/v1"
const PASS = process.env.CARGA_PASS || "RedVida.Pruebas.2026!"

interface Medicion {
	ms: number
	status: number
	ok: boolean
}

interface Resumen {
	escenario: string
	objetivoP95: number
	total: number
	exitos: number
	errores4xx: number
	errores5xx: number
	fallosRed: number
	duracionTotalMs: number
	rps: number
	p50: number
	p95: number
	p99: number
	max: number
	codigos: Record<string, number>
}

function resumir(escenario: string, objetivoP95: number, m: Medicion[], totalMs: number): Resumen {
	const tiempos = m.map((x) => x.ms).sort((a, b) => a - b)
	const percentil = (p: number) => tiempos[Math.min(tiempos.length - 1, Math.floor(tiempos.length * p))] ?? 0

	const codigos: Record<string, number> = {}
	for (const x of m) {
		const clave = x.status === 0 ? "red" : String(x.status)
		codigos[clave] = (codigos[clave] ?? 0) + 1
	}

	return {
		escenario,
		objetivoP95,
		total: m.length,
		exitos: m.filter((x) => x.ok).length,
		errores4xx: m.filter((x) => x.status >= 400 && x.status < 500).length,
		errores5xx: m.filter((x) => x.status >= 500).length,
		fallosRed: m.filter((x) => x.status === 0).length,
		duracionTotalMs: totalMs,
		rps: Math.round((m.length / totalMs) * 1000 * 10) / 10,
		p50: percentil(0.5),
		p95: percentil(0.95),
		p99: percentil(0.99),
		max: tiempos[tiempos.length - 1] ?? 0,
		codigos,
	}
}

/** Una petición cronometrada. Nunca lanza: un fallo es un dato, no un aborto. */
async function medir(url: string, init?: RequestInit): Promise<Medicion> {
	const inicio = performance.now()
	try {
		const r = await fetch(url, init)
		// Se consume el cuerpo: sin esto la conexión no se libera y las
		// mediciones de concurrencia salen infladas.
		await r.text()
		return { ms: performance.now() - inicio, status: r.status, ok: r.ok }
	} catch {
		return { ms: performance.now() - inicio, status: 0, ok: false }
	}
}

/**
 * Ejecuta `total` tareas con `concurrencia` en vuelo simultáneamente.
 *
 * Un `Promise.all` de 200 promesas no simula 200 usuarios concurrentes: las
 * lanza todas de golpe y mide una ráfaga instantánea. Este pool mantiene la
 * concurrencia constante, que es como se comporta el tráfico real.
 */
async function conConcurrencia(
	total: number,
	concurrencia: number,
	tarea: (indice: number) => Promise<Medicion>,
): Promise<Medicion[]> {
	const resultados: Medicion[] = []
	let siguiente = 0

	const trabajador = async () => {
		for (;;) {
			const indice = siguiente++
			if (indice >= total) return
			resultados.push(await tarea(indice))
		}
	}

	await Promise.all(Array.from({ length: concurrencia }, trabajador))
	return resultados
}

/**
 * Token de sesión, atravesando el segundo factor si la cuenta lo tiene activo.
 *
 * El MFA es opcional (`ROLES_CON_MFA_OBLIGATORIO` vacío desde RV-8.9): la
 * mayoría de las cuentas de prueba entran directo. Esta función queda lista
 * para cuentas que sí lo hayan activado por su cuenta, leyendo el secreto de
 * la base —que es lo que en producción tendría la aplicación del teléfono—.
 */
async function token(usuario: string): Promise<string> {
	const login = await fetch(`${API}/auth/login`, {
		method: "POST",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify({ usuario, password: PASS }),
	})
	const { data } = (await login.json()) as { data: Record<string, unknown> }
	if (typeof data?.access_token === "string") return data.access_token

	const mfaToken = data?.mfa_token
	if (typeof mfaToken !== "string") {
		throw new Error(`No se pudo autenticar a ${usuario}`)
	}

	let secreto: string | undefined
	if (data.mfa_enrolado) {
		const [fila] = await sequelize.query<{ mfa_secret: string }>(
			`SELECT mfa_secret FROM rv_usuario WHERE usuario = :usuario`,
			{ type: QueryTypes.SELECT, replacements: { usuario } },
		)
		secreto = fila?.mfa_secret
	} else {
		// Primer acceso de un rol con MFA obligatorio: se enrola sobre la marcha.
		const enrol = await fetch(`${API}/auth/mfa/enrolar`, {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ mfa_token: mfaToken }),
		})
		const cuerpo = (await enrol.json()) as { data?: { secreto?: string } }
		secreto = cuerpo.data?.secreto

		if (secreto) {
			const confirmar = await fetch(`${API}/auth/mfa/confirmar`, {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ mfa_token: mfaToken, codigo: generateSync({ secret: secreto }) }),
			})
			const sesion = (await confirmar.json()) as { data?: { access_token?: string } }
			if (sesion.data?.access_token) return sesion.data.access_token
		}
	}

	if (!secreto) throw new Error(`No se pudo resolver el segundo factor de ${usuario}`)

	const verificar = await fetch(`${API}/auth/mfa/verificar`, {
		method: "POST",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify({ mfa_token: mfaToken, codigo: generateSync({ secret: secreto }) }),
	})
	const sesion = (await verificar.json()) as { data?: { access_token?: string } }
	if (!sesion.data?.access_token) throw new Error(`Segundo factor rechazado para ${usuario}`)
	return sesion.data.access_token
}

// ---------------------------------------------------------------------------
// Escenario 1 · Registro público
// ---------------------------------------------------------------------------
// Simula el pico de una campaña de difusión: mucha gente entrando a la vez al
// formulario. Es el escenario que más escribe y el que más tablas toca.
async function escenarioRegistro(total = 200, concurrencia = 200): Promise<Resumen> {
	const inicio = performance.now()
	const m = await conConcurrencia(total, concurrencia, (i) =>
		medir(`${API}/donadores`, {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify(donadorSintetico(i)),
		}),
	)
	return resumir("registro público", 2000, m, performance.now() - inicio)
}

// ---------------------------------------------------------------------------
// Escenario 2 · Búsqueda de compatibilidad
// ---------------------------------------------------------------------------
// El más costoso en cómputo: prefiltro en SQL y emparejamiento en memoria.
async function escenarioBusqueda(total = 200, concurrencia = 50): Promise<Resumen> {
	// `busqueda:execute` lo tienen `clinico` y `admin`; `consulta.prueba` no.
	const jwt = await token("clinico.prueba")

	const inicio = performance.now()
	const m = await conConcurrencia(total, concurrencia, () => {
		const perfil = hlaSintetico()
		return medir(`${API}/compatibilidad/buscar`, {
			method: "POST",
			headers: { "Content-Type": "application/json", Authorization: `Bearer ${jwt}` },
			body: JSON.stringify({
				hla_paciente: perfil,
				criterio: "10/10",
				puntaje_minimo: 6,
			}),
		})
	})
	return resumir("búsqueda de compatibilidad", 800, m, performance.now() - inicio)
}

// ---------------------------------------------------------------------------
// Escenario 3 · Lectura del padrón
// ---------------------------------------------------------------------------
// El uso cotidiano del panel: listar, paginar, abrir fichas. Aquí es donde el
// cifrado en reposo podría notarse, porque cada fila se descifra al leerse.
async function escenarioPadron(total = 300, concurrencia = 30): Promise<Resumen> {
	const jwt = await token("consulta.prueba")

	const inicio = performance.now()
	const m = await conConcurrencia(total, concurrencia, (i) =>
		medir(`${API}/admin/donadores?page=${(i % 5) + 1}&limit=25`, {
			headers: { Authorization: `Bearer ${jwt}` },
		}),
	)
	return resumir("lectura del padrón", 800, m, performance.now() - inicio)
}

// ---------------------------------------------------------------------------

/**
 * Tasa de éxito mínima para que la medición signifique algo.
 *
 * Sin este umbral, un escenario que devuelve 200 errores 400 en 90 ms se
 * reportaba como «CUMPLE»: cumplía el objetivo de latencia, pero midiendo lo
 * rápido que el servidor rechaza peticiones, no lo que tarda en atenderlas.
 * Es el modo más fácil de que una prueba de carga mienta.
 */
const TASA_EXITO_MINIMA = 0.95

function evaluar(r: Resumen): { cumple: boolean; motivos: string[] } {
	const motivos: string[] = []
	const tasa = r.total ? r.exitos / r.total : 0

	if (tasa < TASA_EXITO_MINIMA) {
		motivos.push(
			`solo ${Math.round(tasa * 100)}% de éxitos: la latencia medida no corresponde a operaciones reales`,
		)
	}
	if (r.p95 > r.objetivoP95) motivos.push(`p95 ${Math.round(r.p95)} ms > objetivo ${r.objetivoP95} ms`)
	if (r.errores5xx > 0) motivos.push(`${r.errores5xx} respuestas 5xx`)
	if (r.fallosRed > 0) motivos.push(`${r.fallosRed} fallos de red`)

	return { cumple: motivos.length === 0, motivos }
}

function imprimir(r: Resumen): void {
	const { cumple, motivos } = evaluar(r)
	const marca = cumple ? "✓" : "✗"

	console.log(`\n${marca} ${r.escenario}`)
	console.log(`  peticiones      ${r.total} en ${Math.round(r.duracionTotalMs)} ms  (${r.rps} req/s)`)
	console.log(`  éxitos          ${r.exitos}/${r.total}`)
	console.log(
		`  latencia        p50 ${Math.round(r.p50)} ms · p95 ${Math.round(r.p95)} ms · p99 ${Math.round(r.p99)} ms · máx ${Math.round(r.max)} ms`,
	)
	console.log(
		`  objetivo p95    ${r.objetivoP95} ms → ${r.p95 <= r.objetivoP95 ? "CUMPLE" : "NO CUMPLE"}`,
	)
	console.log(`  códigos         ${JSON.stringify(r.codigos)}`)
	for (const motivo of motivos) console.log(`  ⚠ ${motivo}`)
}

async function main(): Promise<void> {
	const cual = process.argv[2]

	console.log(`\nRedVidaMX · pruebas de carga`)
	console.log(`API: ${API}`)
	console.log(`Objetivos: p95 < 800 ms en lectura, < 2000 ms en registro, sin 5xx`)

	const escenarios: Record<string, () => Promise<Resumen>> = {
		registro: escenarioRegistro,
		// Concurrencia 1: aísla el coste real de UNA búsqueda. Comparado con el
		// escenario concurrente, dice cuánto de la latencia es trabajo y cuánto
		// es espera en la cola de un proceso de un solo hilo.
		busquedaSerial: () => escenarioBusqueda(30, 1),
		busqueda: escenarioBusqueda,
		padron: escenarioPadron,
	}

	const aEjecutar = cual ? { [cual]: escenarios[cual]! } : escenarios
	if (cual && !escenarios[cual]) {
		console.error(`Escenario desconocido. Disponibles: ${Object.keys(escenarios).join(", ")}`)
		process.exit(2)
	}

	const resultados: Resumen[] = []
	for (const ejecutar of Object.values(aEjecutar)) {
		const r = await ejecutar()
		imprimir(r)
		resultados.push(r)
	}

	const fallidos = resultados.filter((r) => !evaluar(r).cumple)

	console.log(
		`\n${fallidos.length === 0 ? "Todos los escenarios cumplen los objetivos." : `${fallidos.length} escenario(s) fuera de objetivo.`}\n`,
	)
	process.exit(fallidos.length === 0 ? 0 : 1)
}

main().catch((error) => {
	console.error("[carga] fallo", error instanceof Error ? error.message : error)
	process.exit(2)
})
