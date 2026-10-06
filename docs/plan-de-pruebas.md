# Plan de pruebas funcionales · RV-9.1

## Cómo se ejecuta

```bash
pnpm dev > /tmp/rv-e2e.log 2>&1 &
RV_LOG=/tmp/rv-e2e.log bash docs/api/suite.sh
```

Un solo comando corre las 15 pruebas y deja la matriz de resultados en
`/tmp/redvida-suite/matriz.md` junto con la salida completa de cada una.

`--rapida` omite los cuatro guiones que siembran datos, para cuando solo se
quiere comprobar que nada se rompió tras un cambio.

**`RV_LOG` es obligatorio.** El guion de registro necesita leer el OTP del log
del servidor: se envía por correo y en desarrollo no hay SMTP, así que la única
forma de completar el flujo de verificación es leerlo de ahí.

## Qué se cubre

### Pruebas unitarias — la lógica que no necesita servidor

| Módulo | Casos | Qué comprueba |
|---|---|---|
| `test:curp` | 30 | Estructura, dígito verificador, coherencia con nombre, fecha y sexo, rango de edad 18–55 |
| `test:hla` | 65 | Nomenclatura WHO, GL Strings, resolución, alelos nulos, homocigotos |
| `test:matching` | 27 | Emparejamiento óptimo, resolución mínima común, alelos no expresados |

Son las tres piezas donde un error silencioso tendría consecuencias clínicas o
legales, y por eso se prueban aisladas del resto.

### End-to-end — el recorrido completo contra la API

| Guion | Qué cubre |
|---|---|
| `e2e-registro` | Alta válida · duplicado por CURP y por correo · menor de edad · CURP incoherente con el sexo · cuerpo vacío con la lista completa de errores · OTP incorrecto, correcto y expirado · elegibilidad apto / diferimiento temporal / descarte permanente · diferimiento sin fecha · cuestionario incompleto · estatus público por código |
| `e2e-consentimiento` | Documento vigente · aceptación con firma · hash del documento y del PDF · constancia descargable · revocación |
| `e2e-hla` | Ingesta CSV válida · con errores por fila · lote duplicado (idempotencia) · nomenclatura inválida · trazabilidad de muestra NOM-253 |
| `e2e-compatibilidad` | 10/10 · 9/10 con el locus discordante identificado · sin resultados · homocigotos · baja resolución marcada como potencial · revelar identidad con justificación |
| `e2e-cms` | Bloques tipados · reordenamiento · publicación por snapshot · versiones · reversión · sanitización de HTML |
| `e2e-rbac` | **Matriz completa de 6 roles × 8 endpoints** · 401 sin sesión · rutas públicas abiertas · mismo mensaje para usuario inexistente y contraseña incorrecta · rotación de refresh con detección de reúso · bloqueo tras 5 intentos · política de contraseña |
| `e2e-mfa` | Enrolamiento con QR · el QR no activa nada por sí solo · TOTP correcto e incorrecto · códigos de respaldo de un solo uso · rol con MFA obligatorio · el `mfa_token` no sirve como token de acceso |
| `e2e-arco` | Solicitud pública con folio · consulta por folio · folio inexistente · bandeja con permiso · semáforo · **revocación en cascada** · idempotencia |
| `e2e-auditoria` | Las consultas dejan rastro · las rutas sin datos personales no · permiso `admin:audit` · filtros · exportación CSV · **la aplicación no puede alterar la bitácora** |
| `e2e-retencion` | Políticas · aplicar sin simular se rechaza · la simulación no modifica nada · fundamento legal pendiente bloquea · huella del conjunto · historial |
| `e2e-hardening` | Cabeceras de seguridad · CSP propia para archivos subidos · payload excesivo → 413 · JSON malformado → 400 · CORS por whitelist · límite diferenciado · token falsificado no consigue el límite holgado |
| `e2e-cifrado` | El mismo valor produce textos cifrados distintos · el índice ciego sí es estable · la API descifra para quien tiene permiso · **nunca expone las columnas internas** · un texto alterado no se descifra |

## Los cuatro criterios de aceptación del plan

| Criterio | Dónde se comprueba |
|---|---|
| Un `operador` que llama a `revelar` recibe 403 aunque manipule el frontend | `e2e-rbac`, paso 7 |
| Revocar el consentimiento saca al donador de las búsquedas de inmediato | `e2e-arco`, pasos 1 y 12 |
| Nada se suprime sin haberlo simulado antes | `e2e-retencion`, pasos 2 y 8 |
| Ningún dato sensible queda en claro | `e2e-cifrado`, paso 1 |

## Última ejecución

**3 de agosto de 2026** · 15 pruebas · **sin fallos** · 15 s

```
── Pruebas unitarias ──
  ✓ curp         30 casos
  ✓ hla          65 casos
  ✓ matching     27 casos

── End-to-end ──
  ✓ registro · consentimiento · hla · compatibilidad · cms · rbac
  ✓ mfa · arco · auditoria · retencion · hardening · cifrado
```

## Limitaciones conocidas

- **Los guiones no comprueban aserciones línea por línea.** Verifican que no
  haya 5xx ni marcas de fallo, e imprimen el resultado para inspección humana.
  Sirven como evidencia y como detección de regresiones, no como pruebas
  unitarias del backend completo.
- **No hay pruebas automatizadas del frontend.** La verificación de las
  pantallas se hizo manualmente en el navegador durante cada sprint, y la
  accesibilidad con axe-core ([`docs/accesibilidad.md`](../../redvida-webapp/docs/accesibilidad.md)).
  Un conjunto con Playwright sería el siguiente paso natural.
- **El entorno es local.** Todo corre contra `localhost` sin TLS ni proxy
  inverso. La verificación equivalente en producción es
  [`docs/despliegue.md`](despliegue.md).
