#!/usr/bin/env bash
# Après avoir copié une nouvelle version du code sur le serveur :
#   sudo bash deploiement/mettre-a-jour.sh
# Sauvegarde la base, reconstruit l'app et la redémarre (les migrations s'appliquent au démarrage).
set -euo pipefail
cd "$(dirname "$0")/.."
HORAIRES_DOSSIER="$PWD" bash deploiement/sauvegarder.sh
docker compose up -d --build
docker image prune -f >/dev/null
echo "Mise à jour terminée."
