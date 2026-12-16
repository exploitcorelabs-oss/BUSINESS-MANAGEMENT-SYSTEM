#!/usr/bin/env bash
# Restores a dump made by backup-db.sh into the Docker Compose database. This REPLACES all current data.
set -euo pipefail
cd "$(dirname "$0")/.."
file="${1:?usage: scripts/restore-db.sh backups/bms-YYYYmmdd-HHMMSS.sql.gz}"
read -r -p "This replaces all data in the bms database. Type RESTORE to continue: " answer
[ "$answer" = "RESTORE" ] || { echo "Cancelled"; exit 1; }
docker compose stop backend
docker compose exec -T db psql -U bms -d postgres -c "DROP DATABASE IF EXISTS bms WITH (FORCE);" -c "CREATE DATABASE bms OWNER bms;"
gunzip -c "$file" | docker compose exec -T db psql -U bms -d bms -v ON_ERROR_STOP=1 -q
docker compose start backend
echo "Restored $file"
