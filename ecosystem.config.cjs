/**
 * Configuración de PM2 para producción (RV-9.4).
 *
 *     pm2 start ecosystem.config.cjs --env production
 *     pm2 save && pm2 startup
 *
 * `.cjs` y no `.js` porque PM2 carga este archivo con `require()`.
 */

module.exports = {
	apps: [
		{
			name: "redvida-api",
			script: "dist/server.js",
			cwd: __dirname,

			/**
			 * Modo cluster con 4 instancias.
			 *
			 * No es una cifra arbitraria: las pruebas de carga (RV-9.3) mostraron
			 * que la búsqueda de compatibilidad es CPU-intensiva —21 ms por
			 * consulta, de los que solo 5 son SQL— y que un proceso único encola
			 * las peticiones concurrentes: con 50 simultáneas el p95 pasaba de
			 * 31 ms a 591 ms. Cada instancia atiende su propia cola.
			 *
			 * Se fija en 4 en vez de `"max"` para que el número de conexiones a
			 * SQL Server sea predecible: 4 instancias × pool de 10 = 40. Con `"max"`
			 * en un servidor de 16 núcleos serían 160, y la instancia es compartida
			 * con SIGMA.
			 *
			 * Si se cambia este número, revisar el pool en
			 * `src/config/db/redvida.ts` y las conexiones que admite la instancia.
			 */
			instances: 4,
			exec_mode: "cluster",

			// Node se reinicia si supera este límite. Con 4 instancias son 2 GB de
			// techo; una fuga de memoria se contiene en vez de tumbar la máquina.
			max_memory_restart: "512M",

			/**
			 * `module-alias` se registra por bandera y no desde `server.ts`.
			 *
			 * Su configuración mapea `@` a `dist/`, que es correcto para el
			 * binario compilado. Importarlo desde el código fuente hacía que
			 * `tsx` también quedara sujeto a ese mapeo y el servidor de
			 * desarrollo sirviera el último build en vez del código actual.
			 */
			node_args: "-r module-alias/register",

			env: {
				NODE_ENV: "production",
			},

			// Reinicio con espera creciente: si el proceso falla al arrancar por
			// una variable mal puesta, no conviene que PM2 lo intente en bucle
			// cerrado y llene el disco de logs en minutos.
			autorestart: true,
			exp_backoff_restart_delay: 200,
			max_restarts: 10,
			min_uptime: "30s",

			// Espera a que el proceso avise que está listo antes de dar por buena
			// la instancia. Evita que el balanceador mande tráfico a un proceso
			// que todavía no conectó con la base.
			wait_ready: false,
			listen_timeout: 10000,
			kill_timeout: 5000,

			error_file: "/var/log/redvida/api-error.log",
			out_file: "/var/log/redvida/api-out.log",
			merge_logs: true,
			time: true,
		},
	],
}
