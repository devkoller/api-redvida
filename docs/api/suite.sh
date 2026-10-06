#!/bin/bash
#
# Batería completa de pruebas funcionales (RV-9.1).
#
#   bash docs/api/suite.sh            # todo
#   bash docs/api/suite.sh --rapida   # omite los guiones que siembran datos
#
# Ejecuta las pruebas unitarias y los guiones end-to-end, y emite la matriz de
# resultados que el plan pide como evidencia.
#
# Requiere el servidor levantado. El OTP se lee del log, así que hay que
# indicar dónde escribe `pnpm dev`:
#
#   RV_LOG=/tmp/rv-e2e.log bash docs/api/suite.sh

set -uo pipefail

cd "$(dirname "$0")/../.." || exit 2
export RV_LOG="${RV_LOG:-/tmp/rv-e2e.log}"

API="http://localhost:3000/v1"
SALIDA="${RV_SALIDA:-/tmp/redvida-suite}"
RAPIDA=0
[ "${1:-}" = "--rapida" ] && RAPIDA=1

mkdir -p "$SALIDA"
INICIO=$(date +%s)

verde()  { printf '\033[32m%s\033[0m' "$1"; }
rojo()   { printf '\033[31m%s\033[0m' "$1"; }
gris()   { printf '\033[90m%s\033[0m' "$1"; }

# ---------------------------------------------------------------------------
# Comprobaciones previas
# ---------------------------------------------------------------------------
echo
echo "RedVidaMX · batería de pruebas funcionales"
echo "$(date -Iseconds)"
echo

if ! curl -sf "$API/health" > /dev/null; then
	echo "$(rojo '✗') El servidor no responde en $API"
	echo "  Levántelo con: pnpm dev > \$RV_LOG 2>&1 &"
	exit 2
fi

if [ ! -f "$RV_LOG" ]; then
	echo "$(rojo '✗') No existe el log del servidor: $RV_LOG"
	echo "  El guion de registro lee el OTP de ahí. Indique la ruta con RV_LOG."
	exit 2
fi

echo "$(verde '✓') Servidor disponible · log en $RV_LOG"
echo

# ---------------------------------------------------------------------------
# Pruebas unitarias
# ---------------------------------------------------------------------------
declare -a NOMBRES=() ESTADOS=() DETALLES=()

registrar() { NOMBRES+=("$1"); ESTADOS+=("$2"); DETALLES+=("$3"); }

echo "── Pruebas unitarias ──"
for prueba in curp hla matching; do
	archivo="$SALIDA/unit-$prueba.txt"
	if pnpm "test:$prueba" > "$archivo" 2>&1; then
		casos=$(grep -oE '[0-9]+ casos' "$archivo" | tail -1)
		[ -z "$casos" ] && casos=$(grep -cE '^✓' "$archivo" | sed 's/$/ casos/')
		printf '  %s %-12s %s\n' "$(verde '✓')" "$prueba" "$(gris "$casos")"
		registrar "unitarias/$prueba" "OK" "$casos"
	else
		printf '  %s %-12s ver %s\n' "$(rojo '✗')" "$prueba" "$archivo"
		registrar "unitarias/$prueba" "FALLA" "ver $archivo"
	fi
done

# ---------------------------------------------------------------------------
# End-to-end
# ---------------------------------------------------------------------------
# Qué criterio del plan cubre cada guion. Sin esto, la matriz de resultados dice
# que algo pasó pero no qué se comprobó.
#
# Se resuelve con una función y no con un arreglo asociativo porque macOS trae
# bash 3.2, donde `declare -A` no existe y el guion moriría aquí.
cobertura() {
	case "$1" in
		registro)       echo "alta, duplicados, edad, CURP incoherente, OTP correcto/incorrecto, elegibilidad apto/temporal/permanente, estatus público" ;;
		consentimiento) echo "documento vigente, aceptación con firma, hash, constancia PDF, revocación" ;;
		hla)            echo "ingesta CSV válida, con errores, duplicada; nomenclatura; trazabilidad de muestra" ;;
		compatibilidad) echo "10/10, 9/10, sin resultados, homocigotos, baja resolución, revelar identidad" ;;
		cms)            echo "bloques, orden, publicación por snapshot, versiones, reversión, sanitización" ;;
		rbac)           echo "cada rol contra cada endpoint, 401 sin sesión, rotación de refresh, bloqueo por intentos" ;;
		mfa)            echo "enrolamiento, TOTP, códigos de respaldo de un solo uso, rol con MFA obligatorio" ;;
		arco)           echo "solicitud pública, folio, bandeja, semáforo, revocación en cascada, idempotencia" ;;
		auditoria)      echo "registro de consultas, filtros, exportación CSV, inmutabilidad de la bitácora" ;;
		retencion)      echo "políticas, simulación obligatoria, huella del conjunto, fundamento legal" ;;
		hardening)      echo "cabeceras, CSP, CORS, límites de payload, rate limit diferenciado" ;;
		cifrado)        echo "cifrado no determinista, índice ciego, no exposición de columnas internas" ;;
		*)              echo "" ;;
	esac
}

# Los que siembran datos tardan más; `--rapida` los omite.
LENTOS="registro consentimiento hla compatibilidad"

echo
echo "── End-to-end ──"
for guion in registro consentimiento hla compatibilidad cms rbac mfa arco auditoria retencion hardening cifrado; do
	if [ "$RAPIDA" = "1" ] && [[ " $LENTOS " == *" $guion "* ]]; then
		printf '  %s %-16s %s\n' "$(gris '–')" "$guion" "$(gris 'omitido (--rapida)')"
		registrar "e2e/$guion" "OMITIDO" "modo rápido"
		continue
	fi

	archivo="$SALIDA/e2e-$guion.txt"
	bash "docs/api/e2e-$guion.sh" > "$archivo" 2>&1
	# Un guion e2e no devuelve código de salida útil: lo que importa es que no
	# haya 5xx ni marcas explícitas de fallo en su salida.
	problemas=$(grep -cE 'FALLA|"status":5[0-9][0-9]|Internal Server' "$archivo")

	if [ "$problemas" -eq 0 ]; then
		cubre="$(cobertura "$guion")"
		printf '  %s %-16s %s\n' "$(verde '✓')" "$guion" "$(gris "$(echo "$cubre" | cut -c1-56)…")"
		registrar "e2e/$guion" "OK" "$cubre"
	else
		printf '  %s %-16s %s\n' "$(rojo '✗')" "$guion" "$problemas incidencia(s) · $archivo"
		registrar "e2e/$guion" "FALLA" "$problemas incidencias · ver $archivo"
	fi
done

# ---------------------------------------------------------------------------
# Matriz de resultados
# ---------------------------------------------------------------------------
DURACION=$(( $(date +%s) - INICIO ))
FALLAS=0
for e in "${ESTADOS[@]}"; do [ "$e" = "FALLA" ] && FALLAS=$((FALLAS+1)); done

MATRIZ="$SALIDA/matriz.md"
{
	echo "# Matriz de resultados · pruebas funcionales"
	echo
	echo "**Ejecutada:** $(date -Iseconds)"
	echo "**Duración:** ${DURACION}s"
	echo "**Evidencia:** \`$SALIDA/\`"
	echo
	echo "| Prueba | Resultado | Qué cubre |"
	echo "|---|---|---|"
	for i in "${!NOMBRES[@]}"; do
		marca="✅"
		[ "${ESTADOS[$i]}" = "FALLA" ] && marca="❌"
		[ "${ESTADOS[$i]}" = "OMITIDO" ] && marca="⏭️"
		echo "| \`${NOMBRES[$i]}\` | $marca ${ESTADOS[$i]} | ${DETALLES[$i]} |"
	done
	echo
	if [ "$FALLAS" -eq 0 ]; then
		echo "**Sin fallos.**"
	else
		echo "**$FALLAS prueba(s) con fallos.** Revisar los archivos indicados."
	fi
} > "$MATRIZ"

echo
echo "──────────────────────────────────────────"
if [ "$FALLAS" -eq 0 ]; then
	echo "$(verde '✓') ${#NOMBRES[@]} pruebas, sin fallos · ${DURACION}s"
else
	echo "$(rojo '✗') $FALLAS de ${#NOMBRES[@]} pruebas con fallos · ${DURACION}s"
fi
echo "  matriz:    $MATRIZ"
echo "  evidencia: $SALIDA/"
echo

exit $(( FALLAS > 0 ? 1 : 0 ))
