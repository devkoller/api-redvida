import { Router } from "express"

import Catalogos from "@/modules/catalogos/catalogos.routes"
import Consentimiento from "@/modules/consentimiento/consentimiento.routes"
import Arco from "@/modules/cumplimiento/arco.routes"
import Cumplimiento from "@/modules/cumplimiento/cumplimiento.routes"
import Admin from "@/modules/admin/admin.routes"
import Auth from "@/modules/admin/auth.routes"
import Roles from "@/modules/admin/roles.routes"
import Usuarios from "@/modules/admin/usuarios.routes"
import Compatibilidad from "@/modules/compatibilidad/compatibilidad.routes"
import Donadores from "@/modules/donadores/donadores.routes"
import ElegibilidadAdmin from "@/modules/donadores/elegibilidad-admin.routes"
import Hla from "@/modules/hla/hla.routes"
import Muestras from "@/modules/hla/muestras.routes"
import Citas from "@/modules/citas/citas.routes"
import Portal from "@/modules/portal/portal.routes"
import Sitio from "@/modules/sitio/sitio.routes"
import Health from "./health.routes"

/**
 * Router raíz de la API v1.
 *
 * Cada módulo de `src/modules/` se monta aquí y en ningún otro lado. Los
 * comentarios marcan qué sprint entrega cada uno, para que el orden de montaje
 * refleje el plan y no haya que adivinar qué falta.
 */
const router = Router()

router.use("/", Health)

// Sprint 2 — Módulo Donadores
router.use("/catalogos", Catalogos)
router.use("/donadores", Donadores)
router.use("/citas", Citas)
router.use("/portal", Portal)

// Sprint 4 — Consentimiento informado y aviso de privacidad
router.use("/consentimiento", Consentimiento)
router.use("/cumplimiento", Cumplimiento)

// Sprint 5 — Ingesta HLA/NGS y trazabilidad de muestra
router.use("/hla", Hla)
router.use("/muestras", Muestras)

// Sprint 6 — Motor de compatibilidad y panel administrativo
router.use("/compatibilidad", Compatibilidad)
router.use("/admin", Admin)

// Sprint 7 — CMS. Retirado en RV-12: todo el contenido del sitio, incluida la
// landing con escena 3D («Más información»), se arma con el constructor (`/sitio`).
// Las tablas rv_cms_* se conservan (historia); `modules/cms` solo lo usan scripts.

// Sprint 8 — Seguridad, RBAC y cumplimiento
router.use("/auth", Auth)
// ARCO va montado aparte de `/cumplimiento` porque mezcla superficie pública
// (alta y consulta por folio) con bandeja administrativa, y separarlo hace que
// la distinción se vea en la URL.
router.use("/arco", Arco)

// RV-10 — Gestión de usuarios, roles y permisos del panel
router.use("/admin", Usuarios)
router.use("/admin", Roles)

// RV-11 — Administración del cuestionario de elegibilidad
router.use("/admin", ElegibilidadAdmin)

// RV-12 — Constructor de páginas del sitio (portado de Micrositios SIGMA).
// `/sitio/publico/*` es la superficie pública (solo GET, solo lo publicado);
// el resto exige sesión y los permisos `cms:*`.
router.use("/sitio", Sitio)

export default router
