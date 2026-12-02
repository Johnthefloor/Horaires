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

Sans clés, les invitations sont écrites dans les journaux (`docker compose logs app`). Pour les envoyer vraiment,
ajouter dans `/opt/horaires/.env` :

- `RESEND_API_KEY` et `EMAIL_FROM` (courriels, gratuit jusqu'à un certain volume);
- `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM` (textos, payants à l'unité).

Puis `docker compose up -d` dans `/opt/horaires`.

## Mettre à jour

Copier la nouvelle version comme à l'étape 2 (sans écraser `.env`), puis :

```bash
ssh root@IP_DU_SERVEUR 'bash /opt/horaires/deploiement/mettre-a-jour.sh'
```

Le script sauvegarde la base avant de reconstruire. Les migrations s'appliquent au démarrage.
