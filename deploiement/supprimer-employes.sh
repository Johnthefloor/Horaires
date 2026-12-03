#!/usr/bin/env bash
# Supprime tous les comptes sauf les propriétaires, et toutes les invitations en attente.
# Les restaurants, sections, postes, gabarits et quarts restent (les quarts deviennent « à combler »).
# Une copie complète de la base est faite juste avant.
#   sudo bash deploiement/supprimer-employes.sh
set -euo pipefail
cd "$(dirname "$0")/.."
PSQL=(docker compose exec -T db psql -U horaires -d horaires -v ON_ERROR_STOP=1)
echo "Comptes qui seront supprimés :"
"${PSQL[@]}" -Atc "select '  - ' || name || coalesce(' <' || email || '>', '') || coalesce(' ' || phone, '') from \"User\" where id not in (select \"userId\" from \"Membership\" where role = 'OWNER') order by name"
echo "Invitations en attente supprimées : $("${PSQL[@]}" -Atc "select count(*) from \"Invitation\" where \"acceptedAt\" is null")"
echo "Comptes propriétaires gardés :"
"${PSQL[@]}" -Atc "select '  - ' || u.name || coalesce(' <' || u.email || '>', '') from \"User\" u where id in (select \"userId\" from \"Membership\" where role = 'OWNER') order by u.name"
read -r -p "Supprimer ces comptes? Écrivez SUPPRIMER : " OK
[ "$OK" = "SUPPRIMER" ] || { echo "Annulé."; exit 1; }
HORAIRES_DOSSIER="$PWD" bash deploiement/sauvegarder.sh
"${PSQL[@]}" -c "begin; delete from \"Invitation\"; delete from \"User\" where id not in (select \"userId\" from \"Membership\" where role = 'OWNER'); commit;"
echo "Terminé. La copie d'avant est dans /var/backups/horaires (la plus récente)."
