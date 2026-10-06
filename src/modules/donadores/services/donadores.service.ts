import { createHash, randomInt } from "crypto"
import { Op, Transaction } from "sequelize"

import db, { sequelize } from "@/config/db/redvida"
import { Mailer } from "@/core"
import { RV_DONADOR, EstatusDonador } from "../models/RV_DONADOR"
import {
	EDAD_MAXIMA,
	EDAD_MINIMA,
	addMinutes,
	calcularEdad,
	hashEmail,
	isValidCurp,
	normalizeEmail,
	normalizeNombre,
	normalizePhone,
	normalizeText,
	normalizeUpperNoAccent,
	parseDateOnly,
	validateCurpAgainstPersonData,
} from "../donadores.format"
import {
	clavesVigentes as clavesVigentesElegibilidad,
	evaluar as evaluarElegibilidad,
} from "./elegibilidad-catalogo.service"
import { plantillaOtp } from "./correo.templates"
import { indice as indiceCifrado } from "@/core/utils/cifrado"

/**
 * Toda la lógica de negocio del ciclo de registro del donador.
 *
 * Contrato de capas: es la única capa que toca modelos, y lanza `Error` con
 * mensajes técnicos **estables en inglés** que el controller traduce a código
 * HTTP y texto en español. Cambiar uno de esos mensajes rompe el controller,
 * así que se tratan como parte de la firma pública del servicio.
 */

const OTP_LONGITUD = 6
const OTP_VIGENCIA_MINUTOS = 10
const OTP_MAX_INTENTOS = 5

const hashOtp = (valor: string): string =>
	createHash("sha256").update(String(valor)).digest("hex")

/**
 * `randomInt` es criptográficamente seguro; `Math.random()` no, y un OTP
 * predecible convierte la verificación de correo en un adorno.
 */
const generarOtp = (): string =>
	String(randomInt(0, 10 ** OTP_LONGITUD)).padStart(OTP_LONGITUD, "0")

export interface AltaDonadorPayload {
	nombre: string
	apellido_pat: string
	apellido_mat?: string | null
	fecha_nacimiento: string
	sexo_id: number
	curp: string
	email: string
	telefono?: string | null
	celular?: string | null
	direccion?: string | null
	codigo_postal?: string | null
	pais_id?: number | null
	estado_id?: number | null
	municipio_id?: number | null
	estado_civil_id?: number | null
	escolaridad_id?: number | null
	ocupacion_id?: number | null
	/** Sección 1 del cuestionario de elegibilidad. La validación exige `true`. */
	acepta_donar: boolean
}

export interface ResultadoElegibilidadServicio {
	resultado: "apto" | "no_apto_temporal" | "no_apto_permanente"
	motivos: { clave: string; descripcion: string; bloqueado_hasta?: string }[]
	bloqueado_hasta: string | null
	version_cuestionario: string
}

class DonadoresService {
	constructor() {
		this.create = this.create.bind(this)
		this.requestOtpByEmail = this.requestOtpByEmail.bind(this)
		this.verifyOtpByEmail = this.verifyOtpByEmail.bind(this)
		this.evaluateEligibility = this.evaluateEligibility.bind(this)
		this.getCurrentEligibility = this.getCurrentEligibility.bind(this)
		this.getStatusByCodigo = this.getStatusByCodigo.bind(this)
		this.activateById = this.activateById.bind(this)
	}

	// -------------------------------------------------------------------------
	// RV-2.3 · Alta
	// -------------------------------------------------------------------------

	/**
	 * Alta de donador. Devuelve **solo** `{ id, codigo_registro, estatus }`:
	 * el endpoint es público y no debe devolver datos personales ni siquiera
	 * los que acaba de recibir.
	 */
	async create(payload: AltaDonadorPayload, ip?: string | null) {
		const nombre = normalizeNombre(payload.nombre)
		const apellidoPat = normalizeNombre(payload.apellido_pat)
		const apellidoMat = payload.apellido_mat ? normalizeNombre(payload.apellido_mat) : null
		const curp = normalizeUpperNoAccent(payload.curp)
		const email = normalizeEmail(payload.email)
		const emailHash = hashEmail(email)
		const fechaNacimiento = normalizeText(payload.fecha_nacimiento)

		if (!parseDateOnly(fechaNacimiento)) throw new Error("Invalid birth date")

		// Edad al momento del registro. No lo valida la base: depende de la
		// fecha actual y un CHECK con función no determinista no es fiable.
		const edad = calcularEdad(fechaNacimiento)
		if (edad === null || edad < EDAD_MINIMA || edad > EDAD_MAXIMA) {
			throw new Error("Age out of range")
		}

		if (!isValidCurp(curp)) throw new Error("Invalid CURP")

		const sexo = await db.RV_CAT_SEXO.findOne({
			where: { id: payload.sexo_id, activo: true },
			raw: true,
		})
		if (!sexo) throw new Error("Invalid sexo")

		const coherencia = validateCurpAgainstPersonData(curp, {
			nombre,
			apellidoPat,
			apellidoMat,
			fechaNacimiento,
			sexoClave: sexo.clave,
		})
		if (!coherencia.fechaCoincide) throw new Error("CURP birth date mismatch")
		if (!coherencia.sexoCoincide) throw new Error("CURP sex mismatch")
		if (!coherencia.nombreCoincide) throw new Error("CURP name mismatch")

		// Unicidad explícita antes de insertar: los índices únicos parciales de la
		// base son la garantía real, pero comprobar aquí permite decir *cuál* de
		// los dos campos está repetido en vez de un error de constraint.
		const atributos = ["id", "codigo_registro", "estatus", "email_verificado", "activo", "ciclo_dato"]
		const [porEmail, porCurp] = await Promise.all([
			db.RV_DONADOR.findOne({ where: { email_hash: emailHash }, attributes: atributos, raw: true }),
			// Por `curp_indice` y no por `curp`: el segundo es un campo virtual
			// que se descifra al leer, así que no sirve en un WHERE.
			db.RV_DONADOR.findOne({
				where: { curp_indice: indiceCifrado(curp) },
				attributes: atributos,
				raw: true,
			}),
		])

		// Registro "en el limbo": la persona capturó sus datos pero nunca validó
		// el correo. Si el correo y la CURP que escribe son los del mismo registro
		// sin verificar, se retoma en vez de rechazarla: se manda un código nuevo
		// y avanza al paso de verificación. Hace falta que ambos coincidan; con
		// solo uno cualquiera podría reabrir el registro ajeno. No se pisan los
		// datos ya guardados.
		const pendiente = porEmail ?? porCurp
		if (
			porEmail &&
			porCurp &&
			porEmail.id === porCurp.id &&
			pendiente &&
			!pendiente.email_verificado &&
			pendiente.activo &&
			pendiente.ciclo_dato === "activo"
		) {
			const envio = await this.emitirOtp(pendiente.id, email, nombre, ip)
			return {
				id: pendiente.id,
				codigo_registro: pendiente.codigo_registro,
				estatus: pendiente.estatus,
				otp_enviado: envio.enviado,
				expira_en_minutos: OTP_VIGENCIA_MINUTOS,
				reanudado: true,
			}
		}

		if (porEmail) throw new Error("Email already registered")
		if (porCurp) throw new Error("CURP already registered")

		const avisoVigente = await db.RV_AVISO_PRIVACIDAD.findOne({
			where: { vigente_hasta: null, activo: true },
			attributes: ["id"],
			raw: true,
		})

		const donador = await sequelize.transaction(async (transaction: Transaction) => {
			const creado = await db.RV_DONADOR.create(
				{
					nombre,
					apellido_pat: apellidoPat,
					apellido_mat: apellidoMat,
					fecha_nacimiento: fechaNacimiento,
					sexo_id: payload.sexo_id,
					curp,
					email,
					email_hash: emailHash,
					telefono: normalizePhone(payload.telefono),
					celular: normalizePhone(payload.celular),
					direccion: payload.direccion ? normalizeText(payload.direccion) : null,
					codigo_postal: payload.codigo_postal ? normalizeText(payload.codigo_postal) : null,
					pais_id: payload.pais_id ?? null,
					estado_id: payload.estado_id ?? null,
					municipio_id: payload.municipio_id ?? null,
					estado_civil_id: payload.estado_civil_id ?? null,
					escolaridad_id: payload.escolaridad_id ?? null,
					ocupacion_id: payload.ocupacion_id ?? null,
					estatus: "pre_registro",
					email_verificado: false,
					// Deja constancia de qué aviso estaba vigente al entregar los datos.
					aviso_privacidad_id: avisoVigente?.id ?? null,
					// La validación ya exigió `true`; se guarda con su fecha para poder
					// responder «¿lo aceptó, y cuándo?» sin depender de la memoria de nadie.
					acepta_donar: payload.acepta_donar === true,
					fecha_acepta_donar: new Date(),
				},
				{ transaction },
			)
			return creado
		})

		// El OTP va fuera de la transacción a propósito: si el correo falla, el
		// alta ya es válida y la persona puede pedir un reenvío. Meterlo dentro
		// haría que un SMTP caído revirtiera un registro correcto.
		const envio = await this.emitirOtp(donador.id, email, nombre, ip)

		return {
			id: donador.id,
			codigo_registro: donador.codigo_registro,
			estatus: donador.estatus,
			otp_enviado: envio.enviado,
			expira_en_minutos: OTP_VIGENCIA_MINUTOS,
			reanudado: false,
		}
	}

	// -------------------------------------------------------------------------
	// RV-2.4 · OTP
	// -------------------------------------------------------------------------

	/** Invalida el OTP vivo, emite uno nuevo y lo manda por correo. */
	async emitirOtp(
		donadorId: number,
		email: string,
		nombre: string,
		ip?: string | null,
	): Promise<{ enviado: boolean }> {
		const ahora = new Date()
		const otp = generarOtp()

		await sequelize.transaction(async (transaction: Transaction) => {
			// Un índice único parcial garantiza un solo OTP vivo por donador, así
			// que hay que cerrar el anterior antes de insertar.
			await db.RV_DONADOR_OTP.update(
				{ usado: true, usado_en: ahora },
				{ where: { donador_id: donadorId, usado: false }, transaction },
			)

			await db.RV_DONADOR_OTP.create(
				{
					donador_id: donadorId,
					otp_hash: hashOtp(otp),
					expira_en: addMinutes(ahora, OTP_VIGENCIA_MINUTOS),
					ip_solicitud: ip ?? null,
				},
				{ transaction },
			)
		})

		const enviado = await Mailer.send({
			to: email,
			subject: "Su código de verificación · RedVida",
			html: plantillaOtp({ nombre, otp, minutos: OTP_VIGENCIA_MINUTOS }),
			text: `Su código de verificación es ${otp}. Vence en ${OTP_VIGENCIA_MINUTOS} minutos.`,
		})

		// Sin SMTP configurado (desarrollo), el código se imprime para poder
		// seguir el flujo. Nunca en producción: `assertProductionSecrets()`
		// exige MAIL_HOST antes de arrancar.
		if (!enviado) {
			console.warn(`[otp] correo no enviado — código para ${email}: ${otp}`)
		}

		return { enviado }
	}

	/** Reenvía el OTP a un correo ya registrado. */
	async requestOtpByEmail(emailInput: string, ip?: string | null) {
		const email = normalizeEmail(emailInput)
		const donador = await db.RV_DONADOR.findOne({
			where: { email_hash: hashEmail(email) },
		})

		// No se distingue "no existe" de "ya verificado" hacia afuera: el
		// controller responde igual en ambos casos para no convertir este
		// endpoint en un oráculo que confirme qué correos están registrados.
		if (!donador) throw new Error("Donador not found")
		if (donador.email_verificado) throw new Error("Email already verified")
		if (!donador.activo || donador.ciclo_dato !== "activo") throw new Error("Donador not active")

		const envio = await this.emitirOtp(donador.id, email, donador.nombre, ip)
		return { otp_enviado: envio.enviado, expira_en_minutos: OTP_VIGENCIA_MINUTOS }
	}

	/**
	 * Inicio de sesión del portal: pide un OTP para un correo ya registrado.
	 * Responde igual exista o no el correo, para no confirmar qué correos están
	 * en el padrón.
	 */
	async requestPortalOtp(emailInput: string, ip?: string | null): Promise<void> {
		const email = normalizeEmail(emailInput)
		const donador = await db.RV_DONADOR.findOne({ where: { email_hash: hashEmail(email) } })
		if (!donador || !donador.activo || donador.ciclo_dato !== "activo") return

		// Frena el bombardeo de correos a un tercero: no se reemite si hay un OTP de hace menos de un minuto.
		const reciente = await db.RV_DONADOR_OTP.findOne({
			where: { donador_id: donador.id, usado: false, createdAt: { [Op.gt]: new Date(Date.now() - 60_000) } },
			attributes: ["id"],
			raw: true,
		})
		if (reciente) return

		await this.emitirOtp(donador.id, email, donador.nombre, ip)
	}

	/** Verifica el OTP y avanza al donador a `verificado`. */
	async verifyOtpByEmail(emailInput: string, otpInput: string, opciones: { portal?: boolean } = {}) {
		const email = normalizeEmail(emailInput)
		const otp = normalizeText(otpInput)
		const ahora = new Date()

		const donador = await db.RV_DONADOR.findOne({ where: { email_hash: hashEmail(email) } })
		if (!donador) throw new Error("Donador not found")
		if (opciones.portal) {
			if (!donador.activo || donador.ciclo_dato !== "activo") throw new Error("Donador not found")
		} else if (donador.email_verificado) throw new Error("Email already verified")

		const fila = await db.RV_DONADOR_OTP.findOne({
			where: {
				donador_id: donador.id,
				usado: false,
				expira_en: { [Op.gt]: ahora },
			},
			order: [["id", "DESC"]],
		})
		if (!fila) throw new Error("OTP expired or not found")

		if (hashOtp(otp) !== fila.otp_hash) {
			const intentos = Number(fila.intentos) + 1
			const agotados = intentos >= OTP_MAX_INTENTOS

			await db.RV_DONADOR_OTP.update(
				{
					intentos,
					// Al agotar intentos se quema el OTP: reintentar exige pedir uno
					// nuevo, que es lo que hace inviable la fuerza bruta sobre 6 dígitos.
					usado: agotados,
					usado_en: agotados ? ahora : null,
				},
				{ where: { id: fila.id } },
			)

			if (agotados) throw new Error("OTP attempts exceeded")
			throw new Error("OTP invalid")
		}

		await sequelize.transaction(async (transaction: Transaction) => {
			await db.RV_DONADOR_OTP.update(
				{ usado: true, usado_en: ahora },
				{ where: { id: fila.id }, transaction },
			)
			// Quien ya había avanzado más allá de `verificado` conserva su estatus.
			if (!donador.email_verificado) {
				await db.RV_DONADOR.update(
					{ email_verificado: true, estatus: "verificado" },
					{ where: { id: donador.id }, transaction },
				)
			}
		})

		return {
			id: donador.id,
			codigo_registro: donador.codigo_registro,
			estatus: (donador.email_verificado ? donador.estatus : "verificado") as EstatusDonador,
			email_verificado: true,
		}
	}

	// -------------------------------------------------------------------------
	// RV-2.5 · Elegibilidad
	// -------------------------------------------------------------------------

	/**
	 * Evalúa el cuestionario e **inserta una fila nueva** en `rv_elegibilidad`.
	 * Nunca actualiza: el histórico completo es lo que permite explicar meses
	 * después por qué una persona quedó diferida.
	 */
	async evaluateEligibility(input: {
		donadorId: number
		respuestas: Record<string, boolean>
		fechasEvento?: Record<string, string>
	}): Promise<ResultadoElegibilidadServicio & { donador_id: number; estatus: EstatusDonador }> {
		const { donadorId, respuestas, fechasEvento = {} } = input

		const donador = await db.RV_DONADOR.findByPk(donadorId)
		if (!donador) throw new Error("Donador not found")
		if (!donador.email_verificado) throw new Error("Email not verified")
		if (!donador.activo || donador.ciclo_dato !== "activo") throw new Error("Donador not active")

		// Todas las preguntas VIGENTES deben venir contestadas. Una pregunta
		// ausente no es un "no": es un cuestionario incompleto, y darlo por
		// negativo sería declarar apta a una persona que nunca respondió.
		const clavesVigentes = await clavesVigentesElegibilidad()
		const faltantes = clavesVigentes.filter((clave) => typeof respuestas?.[clave] !== "boolean")
		if (faltantes.length > 0) {
			throw new Error(`Eligibility incomplete: ${faltantes.join(",")}`)
		}

		// Las reglas de descarte/diferimiento viven en `rv_cat_pregunta_elegibilidad`,
		// editables desde el panel (`elegibilidad-catalogo.service.ts`).
		const evaluacion = await evaluarElegibilidad(respuestas, fechasEvento)
		return this.persistirElegibilidad(donador, respuestas, evaluacion)
	}

	private async persistirElegibilidad(
		donador: RV_DONADOR,
		respuestas: Record<string, boolean>,
		resultado: ResultadoElegibilidadServicio,
	) {
		let estatus: EstatusDonador = donador.estatus

		await sequelize.transaction(async (transaction: Transaction) => {
			await db.RV_ELEGIBILIDAD.create(
				{
					donador_id: donador.id,
					respuestas,
					resultado: resultado.resultado,
					motivos: resultado.motivos,
					bloqueado_hasta: resultado.bloqueado_hasta,
					version_cuestionario: resultado.version_cuestionario,
				},
				{ transaction },
			)

			if (resultado.resultado === "apto") {
				estatus = "elegible"
			} else if (resultado.resultado === "no_apto_permanente") {
				estatus = "suspendido"
			} else {
				// Diferimiento temporal: se queda en `verificado` para que pueda
				// volver a evaluarse cuando venza el bloqueo, sin repetir el alta.
				estatus = "verificado"
			}

			if (estatus !== donador.estatus) {
				await db.RV_DONADOR.update({ estatus }, { where: { id: donador.id }, transaction })
			}
		})

		return { ...resultado, donador_id: donador.id, estatus }
	}

	/** Última evaluación registrada. `null` si nunca ha contestado. */
	async getCurrentEligibility(donadorId: number) {
		const donador = await db.RV_DONADOR.findByPk(donadorId, { attributes: ["id"], raw: true })
		if (!donador) throw new Error("Donador not found")

		const fila = await db.RV_ELEGIBILIDAD.findOne({
			where: { donador_id: donadorId },
			order: [["createdAt", "DESC"]],
			raw: true,
		})
		if (!fila) return null

		return {
			resultado: fila.resultado,
			motivos: fila.motivos,
			bloqueado_hasta: fila.bloqueado_hasta,
			version_cuestionario: fila.version_cuestionario,
			fecha_evaluacion: fila.createdAt,
		}
	}

	// -------------------------------------------------------------------------
	// Consulta y administración
	// -------------------------------------------------------------------------

	/**
	 * Avance del registro por código. Endpoint público: devuelve el estatus y
	 * nada más. Ni nombre, ni correo, ni CURP — quien tenga el código no
	 * necesariamente es el titular.
	 */
	async getStatusByCodigo(codigo: string) {
		const donador = await db.RV_DONADOR.findOne({
			where: { codigo_registro: normalizeText(codigo) },
			attributes: ["id", "codigo_registro", "estatus", "email_verificado", "ciclo_dato", "createdAt"],
			raw: true,
		})
		if (!donador) throw new Error("Donador not found")

		// Un donador bloqueado o suprimido no existe para el mundo exterior.
		if (donador.ciclo_dato !== "activo") throw new Error("Donador not found")

		const elegibilidad = await this.getCurrentEligibility(donador.id)

		return {
			codigo_registro: donador.codigo_registro,
			estatus: donador.estatus,
			email_verificado: donador.email_verificado,
			fecha_registro: donador.createdAt,
			elegibilidad: elegibilidad
				? {
						resultado: elegibilidad.resultado,
						bloqueado_hasta: elegibilidad.bloqueado_hasta,
					}
				: null,
		}
	}

	/** Activación manual desde el panel administrativo. */
	async activateById(id: number, activo: boolean) {
		const donador = await db.RV_DONADOR.findByPk(id)
		if (!donador) throw new Error("Donador not found")

		await db.RV_DONADOR.update({ activo }, { where: { id } })

		return { id, activo, codigo_registro: donador.codigo_registro }
	}
}

export default new DonadoresService()
export { OTP_VIGENCIA_MINUTOS, OTP_MAX_INTENTOS }
