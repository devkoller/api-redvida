import { Router } from "express"
import { badRequest, callback, conflict, created, notFound, ok, registrarAuditoria, clientIp } from "@/core"
import { donadorDeSesion, requirePermission, verifyDonador, verifyToken } from "@/middlewares"
import citas from "./services/citas.service"

const router = Router()
const manejar = (error: unknown) => { const m = error instanceof Error ? error.message : ""; if (m === "Horario unavailable") return conflict("Ese horario ya no está disponible"); if (m === "Invalid slot") return badRequest("Solo puede agendar de lunes a viernes, de 08:00 a 15:40, cada 20 minutos"); if (m === "Donador not eligible") return badRequest("El donador debe estar elegible para agendar"); if (m === "Not found") return notFound("No se encontró la cita solicitada"); throw error }

router.get("/disponibilidad", (request,response) => callback({request,response,callback:async req => ok(await citas.disponibilidad(String(req.query.desde || ""), String(req.query.hasta || "")))}))
router.post("/", verifyDonador, donadorDeSesion, (request,response) => callback({request,response,callback:async req => { try { return created(await citas.agendar(Number(req.body?.donador_id), String(req.body?.fecha), String(req.body?.hora))) } catch(e) { return manejar(e) } }}))
router.get("/admin", verifyToken, requirePermission("donador:read"), (request,response) => callback({request,response,callback:async req => ok(await citas.listar(String(req.query.desde || ""), String(req.query.hasta || "")))}))
router.get("/admin/configuracion", verifyToken, requirePermission("donador:read"), (request,response) => callback({request,response,callback:async () => ok(await citas.configuracion())}))
router.patch("/admin/configuracion", verifyToken, requirePermission("donador:write"), (request,response) => callback({request,response,callback:async req => { try { return ok(await citas.actualizarConfiguracion(req.body,req.auth?.id??null)) } catch(e) { return manejar(e) } }}))
router.post("/admin/bloqueos", verifyToken, requirePermission("donador:write"), (request,response) => callback({request,response,callback:async req => { try { const r=await citas.bloquear(String(req.body?.fecha), req.body?.hora ? String(req.body.hora) : null, String(req.body?.motivo || ""), req.auth?.id ?? null); await registrarAuditoria({usuario:req.auth,accion:"bloquear_agenda",entidad:"rv_bloqueo_agenda",entidadId:r.id,datosDespues:{fecha:r.fecha,hora:r.hora},ip:clientIp(req),ruta:req.originalUrl,metodoHttp:req.method}); return created(r) } catch(e) { return manejar(e) } }}))
router.delete("/admin/bloqueos/:fecha", verifyToken, requirePermission("donador:write"), (request,response) => callback({request,response,callback:async req => { await citas.desbloquear(String(req.params.fecha)); return ok({fecha:req.params.fecha}) }}))
router.patch("/admin/:id", verifyToken, requirePermission("donador:write"), (request,response) => callback({request,response,callback:async req => { try { const r=await citas.actualizar(Number(req.params.id), req.body, req.auth?.id ?? null); await registrarAuditoria({usuario:req.auth,accion:"actualizar_cita",entidad:"rv_cita",entidadId:r.id,datosDespues:{estatus:r.estatus,fecha:r.fecha,hora:r.hora},ip:clientIp(req),ruta:req.originalUrl,metodoHttp:req.method}); return ok(r) } catch(e) { return manejar(e) } }}))
export default router
