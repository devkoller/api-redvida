/* =============================================================================
   RedVidaMX · 013 · Catálogo editable del cuestionario de elegibilidad
   =============================================================================
   Sustituye a `src/modules/donadores/services/elegibilidad.rules.ts`
   (PREGUNTAS_ELEGIBILIDAD, DESCARTE_PERMANENTE, DIFERIMIENTO_TEMPORAL), que
   vivía en código a propósito porque los criterios seguían **pendientes de
   validación y firma del responsable clínico** (riesgo 2 del plan original).
   Esa condición no cambió: lo que cambió es que el equipo pidió poder editar
   las preguntas y los periodos de bloqueo desde el panel en vez de por un
   despliegue de código. La migración conserva el contenido exacto que había
   en el archivo — no se valida nada nuevo aquí, solo se traslada.

   `tipo_regla` sustituye a los dos diccionarios: una pregunta es EXACTAMENTE
   una de las dos cosas, nunca ambas ni ninguna (lo confirma
   `ck_rv_pregunta_elegibilidad_regla`):
     - 'permanente' → responder "sí" descarta para siempre. Lleva
       `descripcion_descarte` (el motivo que se guarda en `rv_elegibilidad`).
     - 'temporal'   → responder "sí" difiere, contando desde la fecha del
       evento. Lleva `periodo_meses` o `periodo_dias` (nunca ambos).

   La versión del cuestionario (`rv_elegibilidad.version_cuestionario`) DEJA de
   ser una constante que hay que recordar subir a mano: la calcula
   `elegibilidad-catalogo.service.ts` como un hash del contenido vigente, así
   que cualquier cambio aquí —agregar, editar o desactivar una pregunta— cambia
   la versión sola, sin que nadie pueda olvidarlo.
   ============================================================================= */

CREATE TABLE dbo.rv_cat_pregunta_elegibilidad (
    id                    int IDENTITY(1,1) NOT NULL PRIMARY KEY,
    clave                 nvarchar(50)  NOT NULL,
    texto                 nvarchar(500) NOT NULL,
    seccion               nvarchar(100) NOT NULL,
    tipo_regla            nvarchar(15)  NOT NULL,        -- 'permanente' | 'temporal'
    descripcion_descarte  nvarchar(255) NULL,            -- motivo guardado en rv_elegibilidad.motivos (solo 'permanente')
    periodo_meses         int           NULL,            -- diferimiento en meses (solo 'temporal')
    periodo_dias          int           NULL,            -- diferimiento en días, alternativa a meses (solo 'temporal')
    por_confirmar         bit           NOT NULL DEFAULT 0,  -- pendiente de revisión del área médica
    orden                 int           NOT NULL DEFAULT 0,
    activo                bit           NOT NULL DEFAULT 1,  -- inactiva: deja de presentarse, sin borrar el histórico de quien ya la contestó
    actualizado_por       int           NULL REFERENCES dbo.rv_usuario (id),
    createdAt             datetimeoffset(3) NOT NULL CONSTRAINT DF_rv_pregunta_elegibilidad_createdAt DEFAULT SYSDATETIMEOFFSET(),
    updatedAt             datetimeoffset(3) NOT NULL CONSTRAINT DF_rv_pregunta_elegibilidad_updatedAt DEFAULT SYSDATETIMEOFFSET(),
    deletedAt             datetimeoffset(3) NULL,

    CONSTRAINT ck_rv_pregunta_elegibilidad_tipo CHECK (tipo_regla IN ('permanente', 'temporal')),
    CONSTRAINT ck_rv_pregunta_elegibilidad_regla CHECK (
        (tipo_regla = 'permanente'
            AND descripcion_descarte IS NOT NULL
            AND periodo_meses IS NULL AND periodo_dias IS NULL)
        OR
        (tipo_regla = 'temporal'
            AND descripcion_descarte IS NULL
            AND ((periodo_meses IS NOT NULL AND periodo_dias IS NULL)
                 OR (periodo_meses IS NULL AND periodo_dias IS NOT NULL)))
    )
);
GO

CREATE UNIQUE INDEX ux_rv_pregunta_elegibilidad_clave
    ON dbo.rv_cat_pregunta_elegibilidad (clave) WHERE deletedAt IS NULL;
CREATE INDEX ix_rv_pregunta_elegibilidad_orden
    ON dbo.rv_cat_pregunta_elegibilidad (orden) WHERE deletedAt IS NULL AND activo = 1;
GO


/* -----------------------------------------------------------------------------
   Semillas: el contenido exacto de elegibilidad.rules.ts al momento de migrar.
   ----------------------------------------------------------------------------- */
INSERT INTO dbo.rv_cat_pregunta_elegibilidad
    (clave, texto, seccion, tipo_regla, descripcion_descarte, periodo_meses, periodo_dias, por_confirmar, orden)
SELECT v.clave, v.texto, v.seccion, v.tipo_regla, v.descarte, v.meses, v.dias, v.porConfirmar, v.orden
FROM (VALUES
    -- Sección 2 del documento: condiciones médicas severas o crónicas
    (N'cancer_5_anios', N'¿Ha tenido cáncer de la sangre, u otro cáncer diagnosticado en los últimos 5 años, o tratado con quimioterapia o radioterapia?',
        N'Condiciones médicas severas o crónicas', N'permanente', N'Cáncer hematológico, o cáncer diagnosticado o tratado en los últimos 5 años', CAST(NULL AS int), CAST(NULL AS int), 0, 1),
    (N'cardiopatia_cerebrovascular', N'¿Tiene o ha tenido enfermedades del corazón o cerebrovasculares?',
        N'Condiciones médicas severas o crónicas', N'permanente', N'Enfermedad cardiaca o cerebrovascular', NULL, NULL, 0, 2),
    (N'trastorno_sangre_coagulacion', N'¿Tiene o ha tenido trastornos de la sangre o de la coagulación, aneurismas o trombosis venosa profunda?',
        N'Condiciones médicas severas o crónicas', N'permanente', N'Trastorno de la sangre o de la coagulación', NULL, NULL, 0, 3),
    (N'neurologico', N'¿Le practicaron cirugía cerebral, ha tenido más de seis conmociones cerebrales o presenta síntomas neurológicos persistentes?',
        N'Condiciones médicas severas o crónicas', N'permanente', N'Cirugía cerebral, conmociones repetidas o síntomas neurológicos persistentes', NULL, NULL, 0, 4),
    (N'diabetes_insulina', N'¿Tiene diabetes tratada con insulina o con complicaciones?',
        N'Condiciones médicas severas o crónicas', N'permanente', N'Diabetes con insulina o con complicaciones', NULL, NULL, 0, 5),
    (N'dolor_cronico_severo', N'¿Tiene dolor crónico severo en cuello, espalda o columna que requiera analgésicos diarios o terapia física continua?',
        N'Condiciones médicas severas o crónicas', N'permanente', N'Dolor crónico severo de cuello, espalda o columna', NULL, NULL, 0, 6),
    (N'trasplante_previo', N'¿Ha recibido un trasplante de órgano sólido, de médula ósea o de células progenitoras?',
        N'Condiciones médicas severas o crónicas', N'permanente', N'Trasplante previo de órgano, médula ósea o células progenitoras', NULL, NULL, 0, 7),

    -- Fuera del documento: exclusiones estándar que se conservan, pendientes de confirmar
    (N'vih', N'¿Ha recibido un diagnóstico de VIH?',
        N'Condiciones médicas severas o crónicas', N'permanente', N'VIH positivo', NULL, NULL, 1, 8),
    (N'hepatitis_b_c', N'¿Tiene hepatitis B o C activa?',
        N'Condiciones médicas severas o crónicas', N'permanente', N'Hepatitis B o C activa', NULL, NULL, 1, 9),
    (N'drogas_intravenosas', N'¿Ha usado drogas por vía intravenosa alguna vez?',
        N'Condiciones médicas severas o crónicas', N'permanente', N'Uso de drogas intravenosas alguna vez', NULL, NULL, 1, 10),

    -- Sección 3 del documento: medicamentos de uso continuo
    (N'med_anticoagulantes', N'¿Toma anticoagulantes de forma habitual o diaria?',
        N'Medicamentos de uso continuo', N'permanente', N'Uso continuo de anticoagulantes', NULL, NULL, 0, 11),
    (N'med_corazon', N'¿Toma medicamentos para el corazón de forma habitual o diaria?',
        N'Medicamentos de uso continuo', N'permanente', N'Uso continuo de medicamentos para el corazón', NULL, NULL, 0, 12),
    (N'med_inmunosupresores', N'¿Toma inmunosupresores o medicamentos biológicos de forma habitual o diaria?',
        N'Medicamentos de uso continuo', N'permanente', N'Uso continuo de inmunosupresores o biológicos', NULL, NULL, 0, 13),
    (N'med_quimioterapicos', N'¿Toma quimioterápicos o medicamentos para el tratamiento del cáncer?',
        N'Medicamentos de uso continuo', N'permanente', N'Uso de quimioterápicos o tratamiento oncológico', NULL, NULL, 0, 14),
    (N'med_insulina', N'¿Usa insulina de forma habitual o diaria?',
        N'Medicamentos de uso continuo', N'permanente', N'Uso continuo de insulina', NULL, NULL, 0, 15),
    (N'med_corticosteroides', N'¿Ha tomado corticosteroides orales por más de tres meses?',
        N'Medicamentos de uso continuo', N'permanente', N'Corticosteroides orales por más de tres meses', NULL, NULL, 0, 16),
    (N'med_opioides', N'¿Toma opioides o analgésicos de prescripción médica de uso diario o frecuente?',
        N'Medicamentos de uso continuo', N'permanente', N'Uso diario o frecuente de opioides o analgésicos de prescripción', NULL, NULL, 0, 17),

    -- Sección 4 del documento: enfermedades autoinmunes
    (N'autoinmune_sistemica', N'¿Padece alguna condición autoinmune sistémica o grave que afecte múltiples órganos o requiera tratamiento inmunosupresor intensivo?',
        N'Enfermedades autoinmunes', N'permanente', N'Condición autoinmune sistémica o grave', NULL, NULL, 0, 18),

    -- Fuera del documento: situaciones temporales, pendientes de confirmar
    (N'embarazo', N'¿Está embarazada o dio a luz recientemente?',
        N'Situaciones recientes', N'temporal', NULL, 6, NULL, 1, 19),
    (N'cirugia_mayor', N'¿Le practicaron una cirugía mayor recientemente?',
        N'Situaciones recientes', N'temporal', NULL, 6, NULL, 1, 20),
    (N'tatuajes_perforacion', N'¿Se hizo tatuajes o perforaciones recientemente?',
        N'Situaciones recientes', N'temporal', NULL, 12, NULL, 1, 21),
    (N'transfusion', N'¿Recibió una transfusión sanguínea recientemente?',
        N'Situaciones recientes', N'temporal', NULL, 12, NULL, 1, 22),
    (N'vacunas_recientes', N'¿Recibió alguna vacuna recientemente?',
        N'Situaciones recientes', N'temporal', NULL, 1, NULL, 1, 23),
    (N'tratamiento_dental', N'¿Tuvo tratamiento dental recientemente?',
        N'Situaciones recientes', N'temporal', NULL, NULL, 14, 1, 24)
) v (clave, texto, seccion, tipo_regla, descarte, meses, dias, porConfirmar, orden)
WHERE NOT EXISTS (
    SELECT 1 FROM dbo.rv_cat_pregunta_elegibilidad x WHERE x.clave = v.clave AND x.deletedAt IS NULL
);
GO
