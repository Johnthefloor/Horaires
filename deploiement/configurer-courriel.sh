#!/usr/bin/env bash
# Branche l'envoi des courriels sur un compte Gmail (ou un autre serveur SMTP).
# À lancer en root sur le serveur :  bash /opt/horaires/deploiement/configurer-courriel.sh
# Le mot de passe d'application est tapé ici, sur le serveur, et n'est affiché nulle part.
set -euo pipefail
cd "$(dirname "$0")/.."

read -rp "Adresse Gmail qui enverra les courriels : " COURRIEL
read -rp "Nom affiché comme expéditeur [Horaires] : " NOM
NOM="${NOM:-Horaires}"
read -rsp "Mot de passe d'application Gmail (16 lettres, rien ne s'affiche) : " MDP
echo
MDP="${MDP// /}"

maj() { # maj CLE valeur : remplace ou ajoute la ligne dans .env
  local cle="$1" val="$2"
  grep -v "^$cle=" .env > .env.tmp || true
  printf '%s="%s"\n' "$cle" "$val" >> .env.tmp
  mv .env.tmp .env
}
maj SMTP_HOST "smtp.gmail.com"
maj SMTP_PORT "465"
maj SMTP_USER "$COURRIEL"
maj SMTP_PASSWORD "$MDP"
maj EMAIL_FROM "$NOM <$COURRIEL>"
chmod 600 .env

docker compose up -d app
echo "Courriel configuré. Envoyez une invitation pour tester."
