#!/usr/bin/env bash
# Branche l'envoi des courriels sur un compte Gmail / Google Workspace (ou un autre serveur SMTP).
# À lancer en root sur le serveur :  bash /opt/horaires/deploiement/configurer-courriel.sh
# Le mot de passe d'application est tapé ici, sur le serveur, et n'est affiché nulle part.
set -euo pipefail
cd "$(dirname "$0")/.."

read -rp "Adresse qui enverra les courriels : " COURRIEL
read -rp "Serveur d'envoi (SMTP) [smtp.gmail.com] : " HOTE
HOTE="${HOTE:-smtp.gmail.com}"
read -rp "Port [465] : " PORT
PORT="${PORT:-465}"
read -rp "Nom affiché comme expéditeur [Horaires] : " NOM
NOM="${NOM:-Horaires}"
read -rsp "Mot de passe d'application (rien ne s'affiche) : " MDP
echo
MDP="${MDP// /}"

maj() { # maj CLE valeur : remplace ou ajoute la ligne dans .env
  local cle="$1" val="$2"
  grep -v "^$cle=" .env > .env.tmp || true
  printf '%s="%s"\n' "$cle" "$val" >> .env.tmp
  mv .env.tmp .env
}
maj SMTP_HOST "$HOTE"
maj SMTP_PORT "$PORT"
maj SMTP_USER "$COURRIEL"
maj SMTP_PASSWORD "$MDP"
maj EMAIL_FROM "$NOM <$COURRIEL>"
chmod 600 .env

docker compose up -d app
echo "Courriel configuré. Envoyez une invitation pour tester."
