/**
 * Crea un usuario por cada rol base, para probar el RBAC.
 *
 *   pnpm seed:usuarios
 *
 * ⚠️ **Solo para desarrollo.** Todos comparten una contraseña conocida y el
 * script se niega a ejecutarse con `NODE_ENV=production`.
 */
import bcrypt from "bcryptjs"

import db, { sequelize } from "@/config/db/redvida"
import { environment } from "@/config/environment"

const PASSWORD = "RedVida.Pruebas.2026!"

const USUARIOS: { usuario: string; nombre: string; rol: string }[] = [
	{ usuario: "operador.prueba", nombre: "Operador de prueba", rol: "operador" },
	{ usuario: "clinico.prueba", nombre: "Validador clínico de prueba", rol: "validador_clinico" },
	{ usuario: "editor.prueba", nombre: "Editor de contenido de prueba", rol: "editor_contenido" },
	{ usuario: "privacidad.prueba", nombre: "Oficial de privacidad de prueba", rol: "oficial_privacidad" },
	{ usuario: "consulta.prueba", nombre: "Usuario de consulta de prueba", rol: "consulta" },
]

async function main(): Promise<void> {
	if (environment.production) {
		throw new Error("Este script no debe ejecutarse en producción")
	}

	const hash = await bcrypt.hash(PASSWORD, environment.auth.bcryptRounds)

	// El admin sembrado trae un hash de contraseña desconocida y
	// `debe_cambiar_password = true`. Se le fija la misma contraseña de pruebas
	// para poder ejercitar el rol completo.
	await db.RV_USUARIO.update(
		{ password_hash: hash, debe_cambiar_password: false, intentos_fallidos: 0, bloqueado_hasta: null },
		{ where: { usuario: "admin" } },
	)
	console.log("  ✓ admin (contraseña de pruebas fijada)")

	for (const definicion of USUARIOS) {
		const rol = await db.RV_ROL.findOne({ where: { clave: definicion.rol }, raw: true })
		if (!rol) {
			console.warn(`  ✗ rol ${definicion.rol} no existe`)
			continue
		}

		const [usuario] = await db.RV_USUARIO.findOrCreate({
			where: { usuario: definicion.usuario },
			defaults: {
				usuario: definicion.usuario,
				email: `${definicion.usuario}@ejemplo.mx`,
				nombre: definicion.nombre,
				password_hash: hash,
				debe_cambiar_password: false,
			},
		})

		await db.RV_USUARIO.update(
			{ password_hash: hash, debe_cambiar_password: false, activo: true, intentos_fallidos: 0, bloqueado_hasta: null },
			{ where: { id: usuario.id } },
		)

		await db.RV_USUARIO_ROL.findOrCreate({
			where: { usuario_id: usuario.id, rol_id: rol.id },
			defaults: { usuario_id: usuario.id, rol_id: rol.id },
		})

		console.log(`  ✓ ${definicion.usuario} → ${definicion.rol}`)
	}

	console.log(`\n[seed:usuarios] contraseña para todos: ${PASSWORD}`)
	await sequelize.close()
}

main().catch(async (error) => {
	console.error("[seed:usuarios] error:", error instanceof Error ? error.message : error)
	await sequelize.close()
	process.exit(1)
})
