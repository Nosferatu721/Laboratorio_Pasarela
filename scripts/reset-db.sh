#!/usr/bin/env bash
# Borra la BD del laboratorio y la recrea con el esquema y las semillas.
# Solo afecta al volumen local de Docker de este proyecto.
set -euo pipefail
cd "$(dirname "$0")/.."
docker compose down -v
docker compose up -d --wait
echo "BD recreada. Resumen de los créditos de prueba:"
scripts/sql.sh < db/consultas/resumen-creditos.sql
