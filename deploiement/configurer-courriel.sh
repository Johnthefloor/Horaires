#!/usr/bin/env bash
# Branche l'envoi des courriels. À lancer en root sur le serveur :
#   bash /opt/horaires/deploiement/configurer-courriel.sh
# Les mots de passe et clés sont tapés ici, sur le serveur, et ne s'affichent nulle part.
# Note : DigitalOcean bloque le SMTP (ports 25/465/587) sur les nouveaux comptes ; Resend passe par le web.
set -euo pipefail
cd "$(dirname "$0")/.."

maj() { # maj CLE valeur : remplace ou ajoute la ligne dans .env
  local cle="$1" val="$2"
  grep -v "^$cle=" .env > .env.tmp || true
  printf '%s="%s"\n' "$cle" "$val" >> .env.tmp
  mv .env.tmp .env
}

read -rp "Service : 1) Resend  2) SMTP (Gmail ou autre)  3) Brevo [3] : " CHOIX
CHOIX="${CHOIX:-3}"
read -rp "Adresse qui enverra les courriels : " COURRIEL
read -rp "Nom affiché comme expéditeur [Horaires] : " NOM
NOM="${NOM:-Horaires}"

if [ "$CHOIX" = "3" ]; then
  read -rsp "Clé API Brevo (commence par xkeysib-, rien ne s'affiche) : " CLE
  echo
  maj BREVO_API_KEY "$CLE"
  maj SMTP_HOST ""
elif [ "$CHOIX" = "1" ]; then
  read -rsp "Clé API Resend (commence par re_, rien ne s'affiche) : " CLE
  echo
  maj RESEND_API_KEY "$CLE"
  maj BREVO_API_KEY ""
  maj SMTP_HOST ""
else
  maj BREVO_API_KEY ""
  read -rp "Serveur d'envoi (SMTP) [smtp.gmail.com] : " HOTE
  HOTE="${HOTE:-smtp.gmail.com}"
  read -rp "Port [465] : " PORT
  PORT="${PORT:-465}"
  read -rsp "Mot de passe (rien ne s'affiche) : " MDP
  echo
  MDP="${MDP// /}"
  maj SMTP_HOST "$HOTE"
  maj SMTP_PORT "$PORT"
  maj SMTP_USER "$COURRIEL"
  maj SMTP_PASSWORD "$MDP"
fi
maj EMAIL_FROM "$NOM <$COURRIEL>"
chmod 600 .env

docker compose up -d app
echo "Courriel configuré. Envoyez une invitation pour tester."
