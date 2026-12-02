#!/usr/bin/env bash
# Copie de la base de données, compressée. Garde les 14 dernières.
set -euo pipefail
cd "${HORAIRES_DOSSIER:?}"
mkdir -p /var/backups/horaires
FICHIER="/var/backups/horaires/horaires-$(date +%Y-%m-%d-%H%M).sql.gz"
docker compose exec -T db pg_dump -U horaires horaires | gzip > "$FICHIER"
chmod 600 "$FICHIER"
find /var/backups/horaires -name 'horaires-*.sql.gz' -mtime +14 -delete
echo "$(date) sauvegarde : $FICHIER"
