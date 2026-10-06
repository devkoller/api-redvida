#!/usr/bin/env python3
"""
Genera docs/api/openapi.yaml a partir de las rutas reales (RV-9.6).

    python3 scripts/generar-openapi.py

Se extrae del código en vez de mantenerse a mano porque una especificación
escrita aparte se desincroniza en cuanto alguien añade un endpoint, y una
especificación desincronizada es peor que no tenerla: describe una API que no
existe.

Las descripciones de los flujos principales sí van a mano, en DESC: eso es
conocimiento que no está en la firma de la ruta.
"""

import re, os, io, json

MODULOS = [
    ("catalogos", "/catalogos", "Catálogos"),
    ("donadores", "/donadores", "Donadores"),
    ("consentimiento", "/consentimiento", "Consentimiento"),
    ("cumplimiento", "/cumplimiento", "Cumplimiento"),
    ("arco", "/arco", "Derechos ARCO"),
    ("hla", "/hla", "HLA"),
    ("muestras", "/muestras", "Muestras"),
    ("compatibilidad", "/compatibilidad", "Compatibilidad"),
    ("admin", "/admin", "Panel administrativo"),
    ("auth", "/auth", "Autenticación"),
    ("cms", "/cms", "CMS"),
]

RUTA = re.compile(r'router\.(get|post|patch|put|delete)\(\s*"([^"]*)",(.*?)(?:\(request|\(req|async \(|\(\s*\)|=>)', re.S)

rutas = {}
for archivo, base, tag in MODULOS:
    for carpeta in ("src/modules/admin", "src/modules/cumplimiento", "src/modules"):
        p = os.path.join(carpeta, f"{archivo}.routes.ts")
        if os.path.exists(p): break
        p = os.path.join("src/modules", archivo, f"{archivo}.routes.ts")
        if os.path.exists(p): break
    else:
        continue
    if not os.path.exists(p): continue

    texto = io.open(p, encoding="utf-8").read()
    # Algunos módulos aplican la autenticación una sola vez para todo el router
    # (`router.use(verifyToken)`) en vez de repetirla en cada ruta.
    auth_modulo = bool(re.search(r'router\.use\(\s*verifyToken\s*\)', texto))
    for m in RUTA.finditer(texto):
        metodo, sub, resto = m.group(1), m.group(2), m.group(3)
        camino = (base + sub).replace("//", "/").rstrip("/") or "/"
        camino = re.sub(r":(\w+)", r"{\1}", camino)
        seguro = auth_modulo or "verifyToken" in resto
        permiso = re.search(r'requirePermission\(([^)]*)\)', resto)
        permisos = re.findall(r'"([^"]+)"', permiso.group(1)) if permiso else []
        rutas.setdefault(camino, {})[metodo] = {"tag": tag, "auth": seguro, "permisos": permisos}



# Descripciones legibles por camino+método. Lo que no esté aquí sale con una
# descripción derivada, pero los flujos principales van explicados.
DESC = {
 ("post","/donadores"): "Alta de un donador. Devuelve el código de registro y envía el OTP al correo.",
 ("post","/donadores/verify-otp"): "Verifica el correo con el código recibido.",
 ("post","/donadores/request-otp"): "Reenvía el código de verificación.",
 ("get","/donadores/elegibilidad/cuestionario"): "Preguntas de elegibilidad vigentes.",
 ("post","/donadores/elegibilidad"): "Evalúa la elegibilidad. Devuelve apto, diferimiento temporal o descarte permanente.",
 ("get","/donadores/estatus/{codigo}"): "Avance del registro. Consulta pública por código.",
 ("post","/consentimiento/aceptar"): "Registra el consentimiento firmado. Genera la constancia en PDF.",
 ("post","/compatibilidad/buscar"): "Busca donadores compatibles. Devuelve códigos, nunca identidades.",
 ("post","/compatibilidad/revelar/{codigo}"): "Revela la identidad tras un resultado. Exige justificación y queda auditado.",
 ("post","/hla/lotes"): "Carga un lote de tipificaciones (CSV o XLSX). Idempotente por hash del contenido.",
 ("post","/arco/solicitud"): "Presenta una solicitud ARCO. Pública. Devuelve folio y plazo legal.",
 ("get","/arco/solicitud/{folio}"): "Estado de una solicitud por folio. No revela quién la presentó.",
 ("post","/arco/{id}/revocar"): "Procesa una revocación de consentimiento. Efecto en cascada inmediato.",
 ("post","/auth/login"): "Inicia sesión. Devuelve la sesión, o un desafío de segundo factor.",
 ("post","/auth/mfa/verificar"): "Segundo paso del inicio de sesión.",
 ("post","/auth/refresh"): "Rota el refresh token. Reutilizar uno ya rotado revoca toda la cadena.",
 ("get","/admin/auditoria"): "Bitácora de auditoría, con filtros.",
 ("get","/admin/auditoria/exportar"): "Exporta la bitácora a CSV. La descarga queda auditada.",
 ("post","/cumplimiento/retencion/aplicar"): "Aplica una política de retención. Exige una simulación previa.",
}

paths = {}
for camino, metodos in sorted(rutas.items()):
    entrada = {}
    for metodo, info in metodos.items():
        params = [
            {"name": p, "in": "path", "required": True, "schema": {"type": "string"}}
            for p in re.findall(r"\{(\w+)\}", camino)
        ]
        op = {
            "tags": [info["tag"]],
            "summary": DESC.get((metodo, camino), ""),
            "responses": {
                "200": {"$ref": "#/components/responses/Ok"},
                "400": {"$ref": "#/components/responses/Invalido"},
            },
        }
        if params: op["parameters"] = params
        if info["auth"]:
            op["security"] = [{"bearerAuth": []}]
            op["responses"]["401"] = {"$ref": "#/components/responses/SinSesion"}
        if info["permisos"]:
            op["description"] = "Permiso requerido: " + " o ".join("`%s`" % p for p in info["permisos"])
            op["responses"]["403"] = {"$ref": "#/components/responses/SinPermiso"}
        if metodo == "post":
            op["responses"]["201"] = {"$ref": "#/components/responses/Creado"}
        entrada[metodo] = op
    paths[camino] = entrada

doc = {
 "openapi": "3.1.0",
 "info": {
   "title": "RedVidaMX",
   "version": "1.0.0",
   "description": (
     "Registro Público de Donadores Voluntarios de Células Madre Hematopoyéticas.\n\n"
     "Todas las respuestas comparten el mismo sobre `{label, message, status, data, cause, name}`.\n"
     "Los errores de validación devuelven la lista completa de campos en `cause`, no el primero.\n\n"
     "**Los resultados de compatibilidad devuelven códigos de registro, nunca identidades.** "
     "Levantar el seudónimo requiere el permiso `donador:reveal` y queda auditado."
   ),
   "contact": {"name": "Julio Iván Mariscal Bautista"},
 },
 "servers": [
   {"url": "https://redvidamx.mx/v1", "description": "Producción"},
   {"url": "http://localhost:3000/v1", "description": "Desarrollo"},
 ],
 "components": {
   "securitySchemes": {
     "bearerAuth": {"type": "http", "scheme": "bearer", "bearerFormat": "JWT"}
   },
   "schemas": {
     "Sobre": {
       "type": "object",
       "properties": {
         "label": {"type": "string"},
         "message": {"type": "string"},
         "status": {"type": "integer"},
         "data": {},
         "cause": {},
         "name": {"type": "string"},
       },
     },
     "ErrorCampo": {
       "type": "object",
       "properties": {"campo": {"type": "string"}, "mensaje": {"type": "string"}},
     },
   },
   "responses": {
     "Ok": {"description": "Correcto",
            "content": {"application/json": {"schema": {"$ref": "#/components/schemas/Sobre"}}}},
     "Creado": {"description": "Recurso creado",
            "content": {"application/json": {"schema": {"$ref": "#/components/schemas/Sobre"}}}},
     "Invalido": {"description": "Datos inválidos. `cause` trae la lista completa de campos.",
            "content": {"application/json": {"schema": {"$ref": "#/components/schemas/Sobre"}}}},
     "SinSesion": {"description": "Sin sesión o token expirado"},
     "SinPermiso": {"description": "Con sesión pero sin el permiso. `cause.permiso_requerido` lo nombra. La negativa queda auditada."},
   },
 },
 "paths": paths,
}

# YAML a mano: evita añadir una dependencia solo para generar este archivo.
def yaml(v, ind=0):
    sp = "  " * ind
    if isinstance(v, dict):
        if not v: return "{}"
        out = []
        for k, val in v.items():
            clave = '"%s"' % k if (":" in str(k) or str(k).startswith("/") or "{" in str(k)) else k
            hijo = yaml(val, ind + 1)
            out.append("%s%s:%s" % (sp, clave, (" " + hijo) if not hijo.startswith("\n") else hijo))
        return "\n" + "\n".join(out) if ind else "\n".join(out)
    if isinstance(v, list):
        if not v: return "[]"
        return "\n" + "\n".join("%s- %s" % (sp, yaml(x, ind + 1).lstrip()) for x in v)
    if isinstance(v, bool): return "true" if v else "false"
    if v is None or v == {}: return "{}"
    if isinstance(v, (int, float)): return str(v)
    s = str(v)
    if "\n" in s:
        return "|\n" + "\n".join(sp + "  " + l for l in s.split("\n"))
    return '"%s"' % s.replace('"', '\\"')

io.open("docs/api/openapi.yaml", "w", encoding="utf-8").write(yaml(doc) + "\n")
print("caminos:", len(paths))
print("operaciones:", sum(len(m) for m in paths.values()))
