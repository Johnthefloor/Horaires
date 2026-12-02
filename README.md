# Horaires

Application web simple pour monter et partager les horaires de restaurants.
Pensée d'abord pour Bâtiment B, puis pour d'autres restaurants.

## Ce que fait la version actuelle (étape 2 : fondations)

- Compte d'entreprise (organisation) avec un propriétaire, et plusieurs restaurants.
- Rôles par restaurant : gérant (tout le restaurant), responsable de section (ex. le chef pour la Cuisine), employé.
- Sections et postes modifiables par chaque restaurant (Salle, Bar, Cuisine et 9 postes proposés au départ).
- Invitations par courriel et/ou texto; un employé peut travailler dans plusieurs restaurants avec un taux différent.
- Connexion par courriel et mot de passe, ou par code reçu par texto.
- Réglages du restaurant : pas des heures (5, 15 ou 60 min), heure de fin visible ou non, visibilité de l'horaire (section ou restaurant), approbation des remplacements (activée par défaut).

L'horaire lui-même (grille, gabarits, publication, demandes) arrive à l'étape 3.

## Développement

Prérequis : Node 22 et PostgreSQL 16.

```bash
npm install
cp .env.example .env        # puis ajuster DATABASE_URL et APP_URL
npx prisma migrate dev      # crée les tables
npm run db:seed             # compte démo : demo@horaires.local / demo12345
npm run dev                 # http://localhost:3000
```

Sans clés Resend ou Twilio, les courriels et textos (dont les liens d'invitation) sont écrits dans le terminal du serveur.

## Tests

```bash
createdb horaires_test      # une seule fois
npm test
```

Les tests utilisent la base `horaires_test` (ou `TEST_DATABASE_URL`) et la vident entre chaque test.

## Mise en ligne

Voir [deploiement/GUIDE.md](deploiement/GUIDE.md) : un script prépare un serveur Ubuntu neuf
(Docker, pare-feu, HTTPS avec Caddy, sauvegardes chaque nuit) et démarre l'app.

## Organisation du code

- `prisma/schema.prisma` : modèle de données.
- `src/lib/` : règles d'affaires (permissions, restaurants, invitations, connexion, envoi de messages).
- `src/app/` : écrans (Next.js).
- `tests/` : tests des règles d'affaires.
