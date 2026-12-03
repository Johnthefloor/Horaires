#!/usr/bin/env bash
# Efface TOUTES les données de l'app (comptes, restaurants, horaires, messages, journal)
# pour repartir de zéro. Une copie complète de la base est faite juste avant.
#   sudo bash deploiement/remettre-a-zero.sh
set -euo pipefail
cd "$(dirname "$0")/.."
read -r -p "Effacer tous les comptes et toutes les données? Écrivez EFFACER : " OK
[ "$OK" = "EFFACER" ] || { echo "Annulé."; exit 1; }
HORAIRES_DOSSIER="$PWD" bash deploiement/sauvegarder.sh
TABLES="$(docker compose exec -T db psql -U horaires -d horaires -Atc \
  "select string_agg(format('%I.%I', schemaname, tablename), ', ') from pg_tables where schemaname='public' and tablename <> '_prisma_migrations'")"
docker compose exec -T db psql -U horaires -d horaires -c "TRUNCATE $TABLES RESTART IDENTITY CASCADE;"
docker compose restart app
echo "Remise à zéro terminée. La copie d'avant est dans /var/backups/horaires (la plus récente)."
echo "Créez le compte propriétaire : https://$(grep -E '^DOMAINE=' .env | cut -d= -f2)/inscription"
