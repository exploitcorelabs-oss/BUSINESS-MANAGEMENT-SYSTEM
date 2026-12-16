#!/usr/bin/env bash
# Writes a compressed PostgreSQL dump of the running Docker Compose database to ./backups.
# Schedule it (for example with cron) and copy the files off the machine.
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p backups
file="backups/bms-$(date +%Y%m%d-%H%M%S).sql.gz"
docker compose exec -T db pg_dump -U bms -d bms --no-owner | gzip > "$file"
echo "Backup written to $file"
# Keep the 14 most recent backups.
ls -1t backups/bms-*.sql.gz | tail -n +15 | xargs -r rm --
