import path from "path"
import dotenv from "dotenv"

dotenv.config()

/**
 * Única puerta de entrada a `process.env` en todo el proyecto.
 *
 * Regla no negociable del plan (RV-1.2): ningún archivo fuera de `src/config/`
 * lee `process.env` directamente. Se importa `environment`. Así una variable
 * mal escrita falla en un solo lugar y el `.env.example` es auditable contra
 * este archivo.
 *
 * Arrancar sin `.env` usa defaults de desarrollo y no truena; en producción
 * `assertProductionSecrets()` bloquea el arranque si falta algo crítico.
 */

const isProduction = process.env.NODE_ENV === "production"

const csv = (value?: string): string[] =>
	value
		? value
				.split(",")
				// Quita también una barra final: un origin real (lo que manda el
				// navegador en `Origin`) nunca la lleva, pero es un error tipográfico
				// fácil de cometer al copiar una URL. Sin esto, un origen de la
				// whitelist con "/" de más rechaza silenciosamente TODO acceso desde
				// ese dominio, incluido `localhost` en desarrollo — el síntoma es un
				// "No autorizado por CORS" que no dice cuál de las dos cadenas está mal.
				.map((item) => item.trim().replace(/\/+$/, ""))
				.filter(Boolean)
		: []

const bool = (value: string | undefined, fallback = false): boolean => {
	if (value === undefined || value === "") return fallback
	return ["1", "true", "t", "yes", "y", "si", "sí"].includes(
		value.trim().toLowerCase(),
	)
}

const num = (value: string | undefined, fallback: number): number => {
	const parsed = Number(value)
	return Number.isFinite(parsed) ? parsed : fallback
}

const resolveStorage = (value: string | undefined, fallback: string): string =>
	path.resolve(process.cwd(), value || fallback)

const corsWhitelist = csv(process.env.CORS_WHITELIST)
const rateLimitWhitelist = csv(process.env.RATE_LIMIT_WHITELIST)

export const environment = {
	production: isProduction,
	nodeEnv: process.env.NODE_ENV || "development",
	port: num(process.env.PORT, 3000),
	host: process.env.HOST || "0.0.0.0",

	/**
	 * SQL Server (misma instancia y base rectora `Hcg_Cgi` que el resto de SIGMA).
	 * Las tablas de RedVida llevan el prefijo `rv_` y viven en `dbo`.
	 */
	db: {
		host: process.env.DB_HOST || "localhost",
		port: num(process.env.DB_PORT, 1433),
		dialect: "mssql" as const,
		database: process.env.DB_NAME || "hcg_cgi",
		user: process.env.DB_USER || "",
		password: process.env.DB_PASSWORD || "",
		schema: process.env.DB_SCHEMA || "dbo",
		/** TLS hacia el servidor. Los SQL Server internos de SIGMA no lo usan. */
		encrypt: bool(process.env.DB_ENCRYPT, false),
		timezone: process.env.DB_TIMEZONE || "-06:00",
		logging: bool(process.env.DB_LOGGING, false),
	},

	/**
	 * Base `hcg_produccion`, de donde se leen —solo lectura— los catálogos
	 * geográficos (`ld1` países, `ld2` estados, `ld3` municipios). Misma
	 * instancia y mismas credenciales que `db`.
	 */
	dbProduccion: {
		database: process.env.DB_PRODUCCION_NAME || "hcg_produccion",
	},

	/**
	 * Permite eliminar donadores desde el panel (`donador:delete`). Es una
	 * herramienta de pruebas: por omisión solo existe fuera de producción.
	 */
	permitirEliminarDonadores: bool(process.env.PERMITIR_ELIMINAR_DONADORES, !isProduction),

	auth: {
		secret: process.env.JWT_SECRET || "redvida_dev_secret_no_usar_en_produccion",
		issuer: process.env.JWT_ISSUER || "redvida-server",
		audience: process.env.JWT_AUDIENCE || "redvida-webapp",
		expiresIn: process.env.JWT_EXPIRES_IN || "8h",
		refreshExpiresIn: process.env.JWT_REFRESH_EXPIRES_IN || "30d",
		bcryptRounds: num(process.env.BCRYPT_ROUNDS, 12),
	},

	corsOptions: {
		origin(origin: string | undefined, callback: (err: Error | null, allow?: boolean) => void) {
			// Sin Origin = proceso local (health check, curl, proxy interno).
			if (!origin) return callback(null, true)
			// En desarrollo sin whitelist se permite cualquier origen para no
			// estorbar. En producción la whitelist es obligatoria: RedVidaMX es
			// una API pública expuesta a internet.
			if (!isProduction && corsWhitelist.length === 0) return callback(null, true)
			if (corsWhitelist.includes(origin)) return callback(null, true)
			return callback(new Error("No autorizado por CORS"))
		},
		methods: ["GET", "HEAD", "PUT", "PATCH", "POST", "DELETE"],
		credentials: true,
		optionsSuccessStatus: 200,
	},

	/**
	 * Cifrado de datos sensibles en reposo (RV-8.4).
	 *
	 * `DATA_ENCRYPTION_KEYS` admite varias llaves separadas por coma, en formato
	 * `v1:<base64 de 32 bytes>`. La **primera es la activa**; las demás siguen
	 * ahí solo para poder descifrar lo que se cifró con ellas mientras dura una
	 * rotación.
	 *
	 * `DATA_INDEX_KEY` es independiente a propósito: alimenta el HMAC de los
	 * índices ciegos, que sí es determinista. Reutilizar la llave de cifrado
	 * para eso ataría la seguridad de dos mecanismos con propiedades opuestas.
	 */
	cifrado: {
		llaves: (process.env.DATA_ENCRYPTION_KEYS || "")
			.split(",")
			.map((entrada) => entrada.trim())
			.filter(Boolean),
		llaveIndice: process.env.DATA_INDEX_KEY || "",
	},

	rateLimit: {
		windowMs: num(process.env.RATE_LIMIT_WINDOW_MS, 15 * 60 * 1000),
		/** Anónimo: navegar el sitio público. */
		max: num(process.env.RATE_LIMIT_MAX, 300),
		/**
		 * Autenticado: operar el padrón. Se cuenta por usuario, no por IP, así
		 * que subirlo no abre la puerta a nadie de fuera.
		 */
		authMax: num(process.env.RATE_LIMIT_AUTH_MAX, 2000),
		/** Registro público y OTP: superficie anti-bot, límite mucho más bajo. */
		publicMax: num(process.env.RATE_LIMIT_PUBLIC_MAX, 20),
		whitelist: rateLimitWhitelist,
	},

	mail: {
		host: process.env.MAIL_HOST || "",
		port: num(process.env.MAIL_PORT, 587),
		secure: bool(process.env.MAIL_SECURE, false),
		user: process.env.MAIL_USER || "",
		password: process.env.MAIL_PASSWORD || "",
		from: process.env.MAIL_FROM || "RedVida <no-reply@redvidamx.mx>",
	},

	storage: {
		root: resolveStorage(process.env.STORAGE_ROOT, "./storage"),
		consentimientos: resolveStorage(
			process.env.STORAGE_CONSENTIMIENTOS,
			"./storage/consentimientos",
		),
		lotes: resolveStorage(process.env.STORAGE_LOTES, "./storage/lotes"),
		arco: resolveStorage(process.env.STORAGE_ARCO, "./storage/arco"),
		media: resolveStorage(process.env.STORAGE_MEDIA, "./public/uploads"),
		maxUploadBytes: num(process.env.MAX_UPLOAD_MB, 50) * 1024 * 1024,
		/**
		 * Tope del cuerpo JSON.
		 *
		 * Los archivos —lotes HLA y medios del CMS— viajan por multipart, no por
		 * JSON, así que aquí solo caben formularios y la firma del consentimiento
		 * como data URL. 2 MB sobra para eso y evita que un cuerpo enorme consuma
		 * memoria del proceso antes de que ninguna validación lo haya mirado.
		 */
		maxJsonBytes: num(process.env.MAX_JSON_MB, 2) * 1024 * 1024,
	},

	/**
	 * Constructor de páginas del sitio (módulo `sitio`, portado de Micrositios
	 * de SIGMA). La biblioteca es PRIVADA: nunca se sirve como estático; toda
	 * descarga pasa por la API, que solo entrega al público lo que está en la
	 * vista `rv_sitio_v_archivo_publico`.
	 */
	sitio: {
		root: resolveStorage(process.env.STORAGE_SITIO, "./storage/sitio"),
		/** Tope por archivo de la biblioteca. No puede pasar de MAX_UPLOAD_MB (lo corta antes express-fileupload). */
		maxFileMb: num(process.env.SITIO_MAX_ARCHIVO_MB, 50),
		/**
		 * Secreto de las URL firmadas con que el panel muestra borradores en `<img>`.
		 * Sin él se genera uno al arrancar: las firmas caducan al reiniciar, que
		 * solo obliga a recargar la pantalla.
		 */
		firmaSecreto: process.env.SITIO_FIRMA_SECRETO || "",
		/** Segundos que la API pública guarda en memoria el sitio publicado. */
		cacheSegundos: num(process.env.SITIO_CACHE_SEGUNDOS, 60),
		/**
		 * Dirección pública del sitio (sin diagonal final), p. ej. `https://redvidamx.mx`. La usa el
		 * enlace para redes sociales para mandar a la persona a la página real. Sin ella se toma
		 * el dominio configurado en el sitio o, en desarrollo, `http://localhost:5183`.
		 */
		urlPublica: (process.env.SITIO_URL_PUBLICA || "").replace(/\/+$/, ""),
	},
}

/**
 * Valores que en desarrollo tienen un default cómodo pero que en producción
 * serían un agujero de seguridad. Se llama desde `server.ts` antes de escuchar.
 */
export function assertProductionSecrets(): void {
	if (!isProduction) return

	const faltantes: string[] = []
	if (environment.auth.secret.startsWith("redvida_dev_secret")) faltantes.push("JWT_SECRET")
	if (!environment.db.password) faltantes.push("DB_PASSWORD")
	if (corsWhitelist.length === 0) faltantes.push("CORS_WHITELIST")
	if (!environment.mail.host) faltantes.push("MAIL_HOST")

	// Sin estas dos, el padrón guardaría CURP, teléfonos y domicilios en claro.
	// Arrancar así en producción es peor que no arrancar: el incumplimiento no
	// da síntomas hasta que alguien accede a la base.
	if (environment.cifrado.llaves.length === 0) faltantes.push("DATA_ENCRYPTION_KEYS")
	if (!environment.cifrado.llaveIndice) faltantes.push("DATA_INDEX_KEY")

	if (faltantes.length > 0) {
		throw new Error(
			`[config] NODE_ENV=production pero faltan variables obligatorias: ${faltantes.join(", ")}`,
		)
	}
}

export default environment
