#!/bin/bash
# Lo corre el entrypoint de mysql después de los .sql, contra el servidor
# temporal de inicialización (socket local, usuario root).
#
# Si el archivo no tiene permiso de ejecución (p. ej. en /mnt/c de WSL), el
# entrypoint lo carga con `source` dentro de su propio shell; por eso no se
# usa `set -euo pipefail` (cambiaría las opciones del entrypoint y lo haría
# terminar). Un fallo se reporta con `exit 1`, que detiene la inicialización.
#
# El usuario de la app solo puede leer y escribir datos: no puede crear,
# alterar ni borrar tablas.
MYSQL_PWD="${MYSQL_ROOT_PASSWORD}" mysql --protocol=socket -uroot <<SQL || { echo "03-permisos.sh: no se pudieron otorgar los permisos" >&2; exit 1; }
GRANT SELECT, INSERT, UPDATE, DELETE ON celya.*  TO '${MYSQL_USER}'@'%';
GRANT SELECT, INSERT, UPDATE, DELETE ON celuya.* TO '${MYSQL_USER}'@'%';
SQL
