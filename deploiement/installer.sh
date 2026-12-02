#!/usr/bin/env bash
# Prépare un serveur Ubuntu 24.04 neuf pour l'app Horaires, puis la démarre.
# À lancer en root, une seule fois, depuis le dossier du code copié sur le serveur :
#   sudo bash deploiement/installer.sh
# Relancer ce script est sans danger : il ne remplace ni le .env ni les données.
set -euo pipefail

DOSSIER="$(cd "$(dirname "$0")/.." && pwd)"
cd "$DOSSIER"

echo "== Mises à jour et outils"
export DEBIAN_FRONTEND=noninteractive
apt-get update -q
apt-get upgrade -yq
apt-get install -yq ca-certificates curl ufw unattended-upgrades openssl

echo "== Mises à jour de sécurité automatiques"
dpkg-reconfigure -f noninteractive unattended-upgrades

echo "== Mémoire d'appoint (swap) : utile sur les petits serveurs pour préparer l'app"
if ! swapon --show | grep -q .; then
  fallocate -l 2G /swapfile && chmod 600 /swapfile && mkswap /swapfile >/dev/null && swapon /swapfile
  grep -q '^/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi

echo "== Docker"
if ! command -v docker >/dev/null; then
  install -m 0755 -d /etc/apt/keyrings
  curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
  chmod a+r /etc/apt/keyrings/docker.asc
  echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu $(. /etc/os-release && echo "$VERSION_CODENAME") stable" > /etc/apt/sources.list.d/docker.list
  apt-get update -q
  apt-get install -yq docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
fi
systemctl enable --now docker

echo "== Pare-feu : seulement SSH, HTTP et HTTPS"
ufw default deny incoming
ufw default allow outgoing
ufw allow OpenSSH
ufw allow 80/tcp
ufw allow 443/tcp
ufw allow 443/udp
ufw --force enable

echo "== Fichier .env"
if [ ! -f .env ]; then
  IP="$(curl -fsS https://api.ipify.org || hostname -I | awk '{print $1}')"
  DOMAINE="${DOMAINE:-$(echo "$IP" | tr . -).sslip.io}"
  cp .env.example .env
  sed -i "s|^POSTGRES_PASSWORD=.*|POSTGRES_PASSWORD=\"$(openssl rand -hex 24)\"|" .env
  sed -i "s|^DOMAINE=.*|DOMAINE=\"$DOMAINE\"|" .env
  sed -i "s|^APP_URL=.*|APP_URL=\"https://$DOMAINE\"|" .env
  chmod 600 .env
  echo "   .env créé pour https://$DOMAINE"
else
  echo "   .env existe déjà : on le garde."
fi

echo "== Construction et démarrage"
docker compose up -d --build

echo "== Clés des notifications sur le cellulaire"
if ! grep -q '^VAPID_PUBLIC_KEY="..*"' .env; then
  KEYS="$(docker compose exec -T app node -e "const k=require('web-push').generateVAPIDKeys();console.log(k.publicKey+' '+k.privateKey)")"
  sed -i "s|^VAPID_PUBLIC_KEY=.*|VAPID_PUBLIC_KEY=\"${KEYS%% *}\"|" .env
  sed -i "s|^VAPID_PRIVATE_KEY=.*|VAPID_PRIVATE_KEY=\"${KEYS##* }\"|" .env
  docker compose up -d app
fi

echo "== Sauvegarde de la base chaque nuit (3 h), gardée 14 jours"
install -m 0755 deploiement/sauvegarder.sh /usr/local/bin/horaires-sauvegarder
echo "0 3 * * * root HORAIRES_DOSSIER=$DOSSIER /usr/local/bin/horaires-sauvegarder >> /var/log/horaires-sauvegarde.log 2>&1" > /etc/cron.d/horaires-sauvegarde

. ./.env
echo
echo "Terminé. L'app : $APP_URL"
echo "Première visite : $APP_URL/inscription pour créer le compte du propriétaire."
