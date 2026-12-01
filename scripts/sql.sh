#!/usr/bin/env bash
# Cliente mysql dentro del contenedor, con el usuario de la app (sin mysql local).
#   scripts/sql.sh                      -> consola interactiva
#   scripts/sql.sh < archivo.sql        -> ejecuta un script
#   scripts/sql.sh -e "SELECT 1"        -> ejecuta una consulta
set -euo pipefail
cd "$(dirname "$0")/.."
set -a; source .env; set +a
tty_flag=$([ -t 0 ] && echo "-it" || echo "-i")
exec docker exec $tty_flag -e MYSQL_PWD="$DB_PASSWORD" pasarela-deone-mysql \
  mysql --default-character-set=utf8mb4 -u"$DB_USER" --table "$@"
