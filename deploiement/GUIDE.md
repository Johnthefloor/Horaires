# Mettre l'app en ligne

Un petit serveur Linux suffit (ex. OVHcloud VPS-1 à Beauharnois, au Québec : 2 vCPU, 4 Go).

## 1. Louer le serveur

- Système : **Ubuntu 24.04**.
- Ajouter une clé SSH à la commande (la personne qui installe la fournit), ou garder le mot de passe root envoyé par courriel.
- Noter l'adresse IP du serveur.

## 2. Copier le code et installer

Depuis un ordinateur qui a le code (et accès SSH au serveur) :

```bash
git archive --format=tar.gz -o horaires.tar.gz HEAD
scp horaires.tar.gz root@IP_DU_SERVEUR:/root/
ssh root@IP_DU_SERVEUR 'mkdir -p /opt/horaires && tar -xzf /root/horaires.tar.gz -C /opt/horaires && bash /opt/horaires/deploiement/installer.sh'
```

Le script installe Docker, ferme le pare-feu sauf SSH/HTTP/HTTPS, active les mises à jour de sécurité,
crée le fichier `.env` (mot de passe de base aléatoire, clés des notifications), démarre l'app avec HTTPS
et programme une sauvegarde de la base chaque nuit (14 jours gardés dans `/var/backups/horaires`).

Sans nom de domaine, l'adresse sera `https://IP-AVEC-TIRETS.sslip.io` (gratuite, certificat HTTPS réel).
Pour utiliser un vrai domaine : pointer un enregistrement DNS A vers l'IP, puis lancer
`DOMAINE=horaires.mondomaine.ca bash deploiement/installer.sh` sur un serveur neuf, ou modifier `DOMAINE` et `APP_URL`
dans `/opt/horaires/.env` et relancer `docker compose up -d`.

## 3. Première visite

Ouvrir `APP_URL/inscription` et créer le compte du propriétaire. L'inscription se ferme ensuite toute seule :
les autres personnes entrent par invitation.

## 4. Courriels et textos

Sans réglage, les invitations sont écrites dans les journaux (`docker compose logs app`).

Note : DigitalOcean bloque le SMTP (ports 25/465/587) sur les nouveaux comptes. Utiliser alors Brevo ou Resend,
qui passent par le web.

Brevo (le plus simple, sans DNS) : créer un compte gratuit (300 courriels/jour), ajouter l'adresse d'expéditeur
dans « Senders » (confirmée par un code), créer une clé API dans « SMTP & API », puis lancer
`bash /opt/horaires/deploiement/configurer-courriel.sh` (choix 3) et taper la clé sur le serveur.

SMTP (si le serveur le permet), ex. un compte Gmail :
1. Sur ce compte, activer la validation en deux étapes, puis créer un « mot de passe d'application »
   (https://myaccount.google.com/apppasswords).
2. Sur le serveur : `bash /opt/horaires/deploiement/configurer-courriel.sh` et répondre aux questions.
   Le mot de passe est tapé sur le serveur seulement. Gmail permet environ 500 courriels par jour.

Plus tard, avec un nom de domaine : Resend (`RESEND_API_KEY` et `EMAIL_FROM` dans `/opt/horaires/.env`,
en laissant `SMTP_HOST` vide).

Textos : `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM` dans `/opt/horaires/.env` (payants à l'unité),
puis `docker compose up -d` dans `/opt/horaires`.

## Mettre à jour

Copier la nouvelle version comme à l'étape 2 (sans écraser `.env`), puis :

```bash
ssh root@IP_DU_SERVEUR 'bash /opt/horaires/deploiement/mettre-a-jour.sh'
```

Le script sauvegarde la base avant de reconstruire. Les migrations s'appliquent au démarrage.
