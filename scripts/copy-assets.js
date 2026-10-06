#!/usr/bin/env node
/**
 * Copia a `dist/` los archivos que `tsc` ignora.
 *
 * Los documentos legales (consentimiento, aviso de privacidad) son `.md` y se
 * resuelven con `__dirname`, así que en el build de producción tienen que estar
 * junto al JS compilado. Sin este paso, `pnpm start` sirve el consentimiento
 * vacío mientras que `pnpm dev` funciona — el peor tipo de fallo, porque solo
 * aparece en producción.
 */
const fs = require("fs")
const path = require("path")

const RAIZ = path.resolve(__dirname, "..")
const ORIGEN = path.join(RAIZ, "src")
const DESTINO = path.join(RAIZ, "dist")

const EXTENSIONES = [".md", ".html", ".json"]

let copiados = 0

function recorrer(directorio) {
	for (const entrada of fs.readdirSync(directorio, { withFileTypes: true })) {
		const rutaOrigen = path.join(directorio, entrada.name)

		if (entrada.isDirectory()) {
			recorrer(rutaOrigen)
			continue
		}

		if (!EXTENSIONES.includes(path.extname(entrada.name))) continue

		const relativa = path.relative(ORIGEN, rutaOrigen)
		const rutaDestino = path.join(DESTINO, relativa)
		fs.mkdirSync(path.dirname(rutaDestino), { recursive: true })
		fs.copyFileSync(rutaOrigen, rutaDestino)
		copiados++
	}
}

if (!fs.existsSync(DESTINO)) {
	console.error("[copy-assets] no existe dist/. Ejecute `tsc` primero.")
	process.exit(1)
}

recorrer(ORIGEN)
console.log(`[copy-assets] ${copiados} archivo(s) copiados a dist/`)
