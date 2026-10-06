/* =============================================================================
   RedVidaMX · 011 · Datos semilla
   Equivale a sql/10_seeds.sql + semillas de 11_config_cumplimiento.sql y
   12_permisos_sprint8.sql.

   Idempotente (INSERT ... WHERE NOT EXISTS): se puede repetir sin duplicar.
   Los catálogos geográficos completos (32 estados, ~2,500 municipios, CLUES) se
   importan aparte; aquí van los mínimos para que el sistema arranque.
   ============================================================================= */

/* ── Sexo ──────────────────────────────────────────────────────────────────── */
INSERT INTO dbo.rv_cat_sexo (clave, nombre, orden)
SELECT v.clave, v.nombre, v.orden FROM (VALUES
    (N'MASCULINO',  N'Masculino',  1),
    (N'FEMENINO',   N'Femenino',   2),
    (N'NO_BINARIO', N'No binario', 3)
) v (clave, nombre, orden)
WHERE NOT EXISTS (SELECT 1 FROM dbo.rv_cat_sexo x WHERE x.clave = v.clave AND x.deletedAt IS NULL);
GO

/* ── Estado civil / Escolaridad ────────────────────────────────────────────── */
INSERT INTO dbo.rv_cat_estado_civil (clave, nombre, orden)
SELECT v.clave, v.nombre, v.orden FROM (VALUES
    (N'SOLTERO', N'Soltero(a)', 1), (N'CASADO', N'Casado(a)', 2),
    (N'UNION_LIBRE', N'Unión libre', 3), (N'DIVORCIADO', N'Divorciado(a)', 4),
    (N'VIUDO', N'Viudo(a)', 5), (N'SEPARADO', N'Separado(a)', 6)
) v (clave, nombre, orden)
WHERE NOT EXISTS (SELECT 1 FROM dbo.rv_cat_estado_civil x WHERE x.clave = v.clave AND x.deletedAt IS NULL);
GO

INSERT INTO dbo.rv_cat_escolaridad (clave, nombre, orden)
SELECT v.clave, v.nombre, v.orden FROM (VALUES
    (N'NINGUNA', N'Ninguna', 1), (N'PRIMARIA', N'Primaria', 2),
    (N'SECUNDARIA', N'Secundaria', 3), (N'PREPARATORIA', N'Preparatoria o bachillerato', 4),
    (N'TECNICA', N'Carrera técnica', 5), (N'LICENCIATURA', N'Licenciatura', 6),
    (N'POSGRADO', N'Posgrado', 7)
) v (clave, nombre, orden)
WHERE NOT EXISTS (SELECT 1 FROM dbo.rv_cat_escolaridad x WHERE x.clave = v.clave AND x.deletedAt IS NULL);
GO

/* ── País y estado base ────────────────────────────────────────────────────── */
INSERT INTO dbo.rv_cat_pais (clave, nombre, orden)
SELECT N'MEX', N'México', 1
WHERE NOT EXISTS (SELECT 1 FROM dbo.rv_cat_pais x WHERE x.clave = N'MEX' AND x.deletedAt IS NULL);
GO

INSERT INTO dbo.rv_cat_estado (pais_id, clave, nombre, abreviatura, orden)
SELECT p.id, N'14', N'Jalisco', N'JAL', 14 FROM dbo.rv_cat_pais p
WHERE p.clave = N'MEX' AND p.deletedAt IS NULL
  AND NOT EXISTS (SELECT 1 FROM dbo.rv_cat_estado x WHERE x.pais_id = p.id AND x.clave = N'14' AND x.deletedAt IS NULL);
GO

/* ── Loci HLA ──────────────────────────────────────────────────────────────── */
INSERT INTO dbo.rv_cat_locus_hla (clave, nombre, clase, requerido_8_8, requerido_10_10, requerido_12_12, orden)
SELECT v.clave, v.nombre, v.clase, v.r8, v.r10, v.r12, v.orden FROM (VALUES
    (N'A',    N'HLA-A',    1, 1, 1, 1, 1),
    (N'B',    N'HLA-B',    1, 1, 1, 1, 2),
    (N'C',    N'HLA-C',    1, 1, 1, 1, 3),
    (N'DRB1', N'HLA-DRB1', 2, 1, 1, 1, 4),
    (N'DQB1', N'HLA-DQB1', 2, 0, 1, 1, 5),
    (N'DPB1', N'HLA-DPB1', 2, 0, 0, 1, 6)
) v (clave, nombre, clase, r8, r10, r12, orden)
WHERE NOT EXISTS (SELECT 1 FROM dbo.rv_cat_locus_hla x WHERE x.clave = v.clave AND x.deletedAt IS NULL);
GO

/* ── Motivos de inelegibilidad para donación de CMH ────────────────────────────
   PENDIENTE DE VALIDACIÓN MÉDICA (riesgo 2 del plan): propuesta basada en criterios
   de registros de referencia; debe ser revisada y firmada por el responsable clínico
   del proyecto antes de producción. */
INSERT INTO dbo.rv_cat_motivo_inelegibilidad (clave, descripcion, tipo, periodo_dias, requiere_fecha, orden)
SELECT v.clave, v.descripcion, v.tipo, v.periodo_dias, v.requiere_fecha, v.orden FROM (VALUES
    /* Descarte permanente */
    (N'cancer_hematologico',   N'Antecedente de cáncer hematológico',    N'permanente', CAST(NULL AS int), 0, 1),
    (N'vih',                   N'VIH positivo',                          N'permanente', NULL, 0, 2),
    (N'hepatitis_b_c',         N'Hepatitis B o C activa',                N'permanente', NULL, 0, 3),
    (N'diabetes_insulina',     N'Diabetes con uso de insulina',          N'permanente', NULL, 0, 4),
    (N'cardiopatia_severa',    N'Cardiopatía severa',                    N'permanente', NULL, 0, 5),
    (N'drogas_intravenosas',   N'Uso de drogas intravenosas alguna vez', N'permanente', NULL, 0, 6),
    (N'enfermedad_autoinmune', N'Enfermedad autoinmune en tratamiento',  N'permanente', NULL, 0, 7)
) v (clave, descripcion, tipo, periodo_dias, requiere_fecha, orden)
WHERE NOT EXISTS (SELECT 1 FROM dbo.rv_cat_motivo_inelegibilidad x WHERE x.clave = v.clave AND x.deletedAt IS NULL);
GO

/* ── Permisos (incluye dashboard:read y cms:html del Sprint 8) ─────────────── */
INSERT INTO dbo.rv_permiso (clave, modulo, accion, descripcion)
SELECT v.clave, v.modulo, v.accion, v.descripcion FROM (VALUES
    (N'donador:read',     N'donador',   N'read',    N'Consultar datos de donadores'),
    (N'donador:write',    N'donador',   N'write',   N'Crear y modificar donadores'),
    (N'donador:reveal',   N'donador',   N'reveal',  N'Revelar la identidad detrás de un código de registro'),
    (N'muestra:read',     N'muestra',   N'read',    N'Consultar muestras'),
    (N'muestra:write',    N'muestra',   N'write',   N'Registrar y actualizar muestras'),
    (N'hla:read',         N'hla',       N'read',    N'Consultar perfiles HLA'),
    (N'hla:upload',       N'hla',       N'upload',  N'Cargar lotes de tipificación'),
    (N'hla:write',        N'hla',       N'write',   N'Capturar o corregir perfiles HLA manualmente'),
    (N'busqueda:execute', N'busqueda',  N'execute', N'Ejecutar búsquedas de compatibilidad'),
    (N'busqueda:read',    N'busqueda',  N'read',    N'Consultar el historial de búsquedas'),
    (N'cms:read',         N'cms',       N'read',    N'Ver el contenido del sitio'),
    (N'cms:write',        N'cms',       N'write',   N'Editar contenido y subir medios'),
    (N'cms:publish',      N'cms',       N'publish', N'Publicar y revertir versiones del sitio'),
    (N'arco:read',        N'arco',      N'read',    N'Consultar solicitudes de derechos ARCO'),
    (N'arco:resolve',     N'arco',      N'resolve', N'Resolver solicitudes ARCO y procesar revocaciones'),
    (N'admin:users',      N'admin',     N'users',   N'Administrar usuarios y roles'),
    (N'admin:audit',      N'admin',     N'audit',   N'Consultar la bitácora de auditoría'),
    (N'reporte:export',   N'reporte',   N'export',  N'Exportar reportes'),
    (N'dashboard:read',   N'dashboard', N'read',    N'Ver el tablero operativo con indicadores agregados del padrón'),
    (N'cms:html',         N'cms',       N'html',    N'Insertar bloques de HTML libre y subir SVG. Ambos admiten marcado arbitrario y son el vector de XSS más directo del CMS, aunque su contenido se sanitice al guardar')
) v (clave, modulo, accion, descripcion)
WHERE NOT EXISTS (SELECT 1 FROM dbo.rv_permiso x WHERE x.clave = v.clave AND x.deletedAt IS NULL);
GO

/* ── Roles ─────────────────────────────────────────────────────────────────── */
INSERT INTO dbo.rv_rol (clave, nombre, descripcion, es_sistema)
SELECT v.clave, v.nombre, v.descripcion, 1 FROM (VALUES
    (N'admin',              N'Administrador',         N'Acceso total al sistema'),
    (N'operador',           N'Operador de registro',  N'Gestiona donadores, muestras y carga de tipificaciones'),
    (N'validador_clinico',  N'Validador clínico',     N'Ejecuta búsquedas de compatibilidad y revela identidades'),
    (N'editor_contenido',   N'Editor de contenido',   N'Administra el sitio público. Sin acceso a datos de donadores'),
    (N'oficial_privacidad', N'Oficial de privacidad', N'Atiende derechos ARCO y consulta la auditoría'),
    (N'consulta',           N'Consulta',              N'Solo lectura')
) v (clave, nombre, descripcion)
WHERE NOT EXISTS (SELECT 1 FROM dbo.rv_rol x WHERE x.clave = v.clave AND x.deletedAt IS NULL);
GO

/* ── Asignación rol -> permisos ────────────────────────────────────────────────
   Se expresa como pares (rol, permiso) y se inserta lo que falte. */
DECLARE @asignaciones TABLE (rol nvarchar(50), permiso nvarchar(50));

/* admin: todos */
INSERT INTO @asignaciones SELECT r.clave, p.clave
  FROM dbo.rv_rol r CROSS JOIN dbo.rv_permiso p
 WHERE r.clave = 'admin' AND r.deletedAt IS NULL AND p.deletedAt IS NULL;

INSERT INTO @asignaciones (rol, permiso) VALUES
    /* operador */
    ('operador','donador:read'), ('operador','donador:write'), ('operador','muestra:read'),
    ('operador','muestra:write'), ('operador','hla:read'), ('operador','hla:upload'),
    ('operador','reporte:export'),
    /* validador_clinico */
    ('validador_clinico','donador:read'), ('validador_clinico','donador:reveal'),
    ('validador_clinico','hla:read'), ('validador_clinico','muestra:read'),
    ('validador_clinico','busqueda:execute'), ('validador_clinico','busqueda:read'),
    /* editor_contenido: SOLO CMS. Sin ningún permiso sobre datos de donadores. */
    ('editor_contenido','cms:read'), ('editor_contenido','cms:write'), ('editor_contenido','cms:publish'),
    /* oficial_privacidad */
    ('oficial_privacidad','arco:read'), ('oficial_privacidad','arco:resolve'),
    ('oficial_privacidad','donador:read'), ('oficial_privacidad','admin:audit'),
    /* El tablero es agregado y no expone datos individuales: lo ven los roles operativos.
       editor_contenido queda fuera a propósito. */
    ('operador','dashboard:read'), ('validador_clinico','dashboard:read'),
    ('oficial_privacidad','dashboard:read'), ('consulta','dashboard:read');

/* consulta: solo lecturas */
INSERT INTO @asignaciones SELECT 'consulta', p.clave
  FROM dbo.rv_permiso p WHERE p.accion = 'read' AND p.deletedAt IS NULL;

INSERT INTO dbo.rv_rol_permiso (rol_id, permiso_id)
SELECT DISTINCT r.id, p.id
  FROM @asignaciones a
  JOIN dbo.rv_rol r     ON r.clave = a.rol     AND r.deletedAt IS NULL
  JOIN dbo.rv_permiso p ON p.clave = a.permiso AND p.deletedAt IS NULL
 WHERE NOT EXISTS (SELECT 1 FROM dbo.rv_rol_permiso x
                    WHERE x.rol_id = r.id AND x.permiso_id = p.id AND x.deletedAt IS NULL);
GO

/* ── Políticas de retención ────────────────────────────────────────────────────
   PENDIENTE DE VALIDACIÓN JURÍDICA: los periodos deben fundamentarse en la
   normatividad aplicable una vez definido el responsable del tratamiento (§3.1). */
INSERT INTO dbo.rv_retencion_politica (entidad, descripcion, periodo_meses, accion_al_vencer, fundamento_legal)
SELECT v.entidad, v.descripcion, v.periodo_meses, v.accion, v.fundamento FROM (VALUES
    (N'rv_donador_inactivo',  N'Donador sin actividad ni tipificación',            60,  N'bloquear',   N'Por definir con el área jurídica'),
    (N'rv_donador_bloqueado', N'Donador bloqueado pendiente de supresión',         12,  N'suprimir',   N'Por definir con el área jurídica'),
    (N'rv_donador_otp',       N'OTP expirados',                                    1,   N'suprimir',   N'Dato transitorio sin valor probatorio'),
    (N'rv_usuario_sesion',    N'Refresh tokens vencidos',                          3,   N'suprimir',   N'Dato transitorio sin valor probatorio'),
    (N'rv_busqueda',          N'Historial de búsquedas de compatibilidad',        120,  N'anonimizar', N'Interés estadístico; se conserva sin identificar al usuario')
) v (entidad, descripcion, periodo_meses, accion, fundamento)
WHERE NOT EXISTS (SELECT 1 FROM dbo.rv_retencion_politica x WHERE x.entidad = v.entidad AND x.deletedAt IS NULL);
GO

/* ── Configuración del sitio ───────────────────────────────────────────────── */
INSERT INTO dbo.rv_cms_config (clave, valor, tipo, grupo, descripcion)
SELECT v.clave, v.valor, v.tipo, v.grupo, v.descripcion FROM (VALUES
    (N'sitio.nombre',         N'RedVida', N'texto', N'general', N'Nombre del sitio'),
    (N'sitio.descripcion',    N'Registro Público de Donadores Voluntarios de Células Madre Hematopoyéticas', N'texto', N'general', N'Descripción para metadatos'),
    (N'contacto.email',       N'contacto@redvidamx.mx',        N'texto',  N'contacto', N'Correo de contacto institucional'),
    (N'contacto.telefono',    N'',                             N'texto',  N'contacto', N'Teléfono de contacto'),
    (N'contacto.direccion',   N'Guadalajara, Jalisco, México', N'texto',  N'contacto', N'Domicilio institucional'),
    (N'redes.facebook',       N'',                             N'url',    N'redes',    N'Página de Facebook'),
    (N'redes.instagram',      N'',                             N'url',    N'redes',    N'Perfil de Instagram'),
    (N'redes.x',              N'',                             N'url',    N'redes',    N'Perfil de X'),
    (N'registro.edad_minima', N'18',                           N'numero', N'registro', N'Edad mínima para registrarse'),
    (N'registro.edad_maxima', N'55',                           N'numero', N'registro', N'Edad máxima para registrarse')
) v (clave, valor, tipo, grupo, descripcion)
WHERE NOT EXISTS (SELECT 1 FROM dbo.rv_cms_config x WHERE x.clave = v.clave AND x.deletedAt IS NULL);
GO

/* ── Páginas del CMS ───────────────────────────────────────────────────────── */
INSERT INTO dbo.rv_cms_pagina (slug, titulo, meta_descripcion, editable)
SELECT v.slug, v.titulo, v.meta, v.editable FROM (VALUES
    (N'inicio',           N'RedVida — Sé la coincidencia que alguien está esperando',
                          N'Regístrate como donador voluntario de células madre hematopoyéticas.', 1),
    (N'aviso-privacidad', N'Aviso de privacidad', N'Aviso de privacidad de RedVida.', 0),
    (N'derechos-arco',    N'Derechos ARCO',       N'Ejerce tus derechos de acceso, rectificación, cancelación y oposición.', 0),
    (N'preguntas',        N'Preguntas frecuentes', N'Dudas comunes sobre la donación de células madre.', 1)
) v (slug, titulo, meta, editable)
WHERE NOT EXISTS (SELECT 1 FROM dbo.rv_cms_pagina x WHERE x.slug = v.slug AND x.deletedAt IS NULL);
GO

/* ── Menús ─────────────────────────────────────────────────────────────────── */
INSERT INTO dbo.rv_cms_menu (ubicacion, etiqueta, url, orden)
SELECT v.ubicacion, v.etiqueta, v.url, v.orden FROM (VALUES
    (N'header', N'Qué son las CMH',       N'/#sobre',            1),
    (N'header', N'Cómo donar',            N'/#proceso',          2),
    (N'header', N'Preguntas',             N'/preguntas',         3),
    (N'footer', N'Registrarme',           N'/registro',          1),
    (N'footer', N'Consultar mi estatus',  N'/registro/estatus',  2),
    (N'legal',  N'Aviso de privacidad',   N'/aviso-privacidad',  1),
    (N'legal',  N'Derechos ARCO',         N'/derechos-arco',     2)
) v (ubicacion, etiqueta, url, orden)
WHERE NOT EXISTS (SELECT 1 FROM dbo.rv_cms_menu x
                   WHERE x.ubicacion = v.ubicacion AND x.url = v.url AND x.deletedAt IS NULL);
GO

/* ── Usuario administrador inicial ─────────────────────────────────────────────
   Contraseña temporal: 'RedVida2026!' (bcrypt cost 12). debe_cambiar_password = 1
   fuerza el cambio en el primer inicio de sesión. CAMBIAR ESTE HASH antes de
   desplegar en producción. */
INSERT INTO dbo.rv_usuario (usuario, email, nombre, password_hash, debe_cambiar_password)
SELECT N'admin', N'admin@redvidamx.mx', N'Administrador del sistema',
       N'$2b$12$LQv3c1yqBWVHxkd0LHAkCOYz6TtxMQJqhN8/LewLdWDYnZs/2vG.C', 1
WHERE NOT EXISTS (SELECT 1 FROM dbo.rv_usuario x WHERE x.usuario = N'admin' AND x.deletedAt IS NULL);
GO

INSERT INTO dbo.rv_usuario_rol (usuario_id, rol_id)
SELECT u.id, r.id FROM dbo.rv_usuario u CROSS JOIN dbo.rv_rol r
WHERE u.usuario = N'admin' AND u.deletedAt IS NULL AND r.clave = N'admin' AND r.deletedAt IS NULL
  AND NOT EXISTS (SELECT 1 FROM dbo.rv_usuario_rol x
                   WHERE x.usuario_id = u.id AND x.rol_id = r.id AND x.deletedAt IS NULL);
GO

/* ── Registros externos (ambos INACTIVOS hasta resolver B-2) ───────────────── */
INSERT INTO dbo.rv_cat_registro_externo (clave, nombre, ambito, formato_regex, descripcion, activo)
SELECT v.clave, v.nombre, v.ambito, v.formato_regex, v.descripcion, 0 FROM (VALUES
    (N'RNT',  N'Registro Nacional de Trasplantes (CENATRA)', N'nacional', CAST(NULL AS nvarchar(200)),
     N'Registro federal operado por el Centro Nacional de Trasplantes. Formato de identificador por confirmar con CENATRA.'),
    (N'WMDA', N'World Marrow Donor Association — GRID', N'internacional', N'^[0-9]{4}[A-Z0-9]{13}[0-9]{2}$',
     N'Global Registration Identifier for Donors: 19 caracteres (código de registro ION + identificador + dígitos de control).')
) v (clave, nombre, ambito, formato_regex, descripcion)
WHERE NOT EXISTS (SELECT 1 FROM dbo.rv_cat_registro_externo x WHERE x.clave = v.clave AND x.deletedAt IS NULL);
GO

/* ── Configuración de cumplimiento: TODO provisional (confirmado = 0) hasta resolver B-1 ─ */
INSERT INTO dbo.rv_config_cumplimiento (clave, valor, tipo, grupo, descripcion, fundamento_legal, confirmado)
SELECT v.clave, v.valor, v.tipo, v.grupo, v.descripcion, v.fundamento, v.confirmado FROM (VALUES
    (N'regimen.aplicable', N'por_definir', N'texto', N'regimen',
     N'Régimen de protección de datos aplicable: lfpdppp (particulares) | lgpdppso (sujetos obligados) | por_definir',
     N'Depende de quién sea el responsable del tratamiento. Ver BLOQUEANTES.md (B-1).', 0),

    (N'responsable.nombre', N'[POR DEFINIR]', N'texto', N'responsable',
     N'Razón social o institución responsable del tratamiento, tal como aparece en el aviso de privacidad', CAST(NULL AS nvarchar(500)), 0),
    (N'responsable.domicilio', N'[POR DEFINIR]', N'texto', N'responsable', N'Domicilio del responsable', NULL, 0),
    (N'responsable.email_datos', N'[POR DEFINIR]', N'texto', N'responsable',
     N'Correo del área encargada de la protección de datos personales', NULL, 0),
    (N'responsable.telefono', N'', N'texto', N'responsable',
     N'Teléfono de contacto del área de datos personales', NULL, 0),
    (N'responsable.figura_redvida', N'por_definir', N'texto', N'responsable',
     N'Papel de RedVidaMX: responsable | encargado | por_definir. Si el sistema lo opera un privado por cuenta de una institución pública, RedVidaMX sería ENCARGADO y la institución el RESPONSABLE.',
     N'Escenario planteado por la dirección del proyecto: incubado por el OPD Hospital Civil de Guadalajara.', 0),

    (N'autoridad.nombre', N'[POR DEFINIR]', N'texto', N'autoridad',
     N'Autoridad ante la que se recurre y a la que se notifican vulneraciones',
     N'Secretaría Anticorrupción y Buen Gobierno en ambos regímenes; el ITEI se suma si aplica el régimen estatal de Jalisco.', 0),
    (N'autoridad.estatal', N'', N'texto', N'autoridad',
     N'Autoridad estatal, solo si aplica el régimen de sujetos obligados en Jalisco (ITEI)', NULL, 0),

    /* Los plazos se aplican como DÍAS HÁBILES: cambiar de régimen es actualizar estos números. */
    (N'plazos.arco_respuesta_dias_habiles', N'20', N'numero', N'plazos',
     N'Días hábiles para responder una solicitud ARCO desde su recepción',
     N'PROVISIONAL. Debe confirmarse contra el texto vigente del régimen aplicable (reforma publicada en el DOF el 20 de marzo de 2025).', 0),
    (N'plazos.arco_ejecucion_dias_habiles', N'15', N'numero', N'plazos',
     N'Días hábiles para hacer efectivo el derecho una vez declarada procedente la solicitud',
     N'PROVISIONAL. Debe confirmarse contra el texto vigente del régimen aplicable.', 0),
    (N'plazos.arco_prevencion_dias_habiles', N'5', N'numero', N'plazos',
     N'Días hábiles para requerir al titular información faltante',
     N'PROVISIONAL. Debe confirmarse contra el texto vigente del régimen aplicable.', 0),
    (N'plazos.alerta_vencimiento_dias', N'5', N'numero', N'plazos',
     N'Días de anticipación con los que el panel alerta que una solicitud ARCO está por vencer',
     N'Parámetro operativo interno, no legal.', 1),
    (N'plazos.vulneracion_notificacion_dias', N'3', N'numero', N'plazos',
     N'Días para notificar una vulneración de seguridad al titular',
     N'PROVISIONAL. Debe confirmarse contra el texto vigente del régimen aplicable.', 0),

    (N'federacion.rnt', N'por_definir', N'texto', N'federacion',
     N'Relación con el Registro Nacional de Trasplantes: autonomo | complemento | alimentador | por_definir',
     N'Ver BLOQUEANTES.md (B-2).', 0),
    (N'federacion.wmda', N'no', N'texto', N'federacion',
     N'Integración con la red internacional WMDA: si | no | por_definir', NULL, 0),
    (N'federacion.nom024_certificacion', N'por_definir', N'texto', N'federacion',
     N'Si el proyecto perseguirá la certificación NOM-024 ante la DGIS: si | no | por_definir',
     N'De ser afirmativa, el alcance crece y debe renegociarse la Carta de Compromiso.', 0)
) v (clave, valor, tipo, grupo, descripcion, fundamento, confirmado)
WHERE NOT EXISTS (SELECT 1 FROM dbo.rv_config_cumplimiento x
                   WHERE x.clave = v.clave AND x.vigente_hasta IS NULL AND x.deletedAt IS NULL);
GO

/* El aviso de privacidad NO se siembra aquí a propósito: la aplicación lo publica al
   arrancar desde src/modules/cumplimiento/documentos/aviso-privacidad-v1.md
   (sincronizarVigente()), para que el archivo sea la única fuente de verdad y el hash
   guardado corresponda al texto real que se sirve. */
