# Secure X Clone — réseau social sécurisé (Node.js · Express · SQLite)

Clone simplifié de X (Twitter) réalisé dans le cadre du cours **Applications Web et Sécurité**
(M1 DataScale, Université Paris-Saclay, 2025).

L'objectif : construire une application web complète **et** la protéger contre les attaques
classiques du web (injection SQL, XSS, vol de mots de passe, requêtes abusives).

<!-- Démo en ligne : ajouter ici l'URL Railway si l'application est déployée -->

---

## Fonctionnalités

- Création de compte, connexion et déconnexion
- Fil public avec **scroll infini** (chargement par pages de 10 messages)
- **Rafraîchissement automatique** du fil toutes les 5 secondes, sans rechargement de page
- **Messagerie privée** : conversations entre deux utilisateurs
- Rendu 100 % côté client : le serveur n'expose qu'une API JSON, l'interface est construite
  dans le navigateur avec l'API DOM et `fetch` (sans framework)

---

## Sécurité

- **Vol de base de données / mots de passe** : Mots de passe hachés avec **Argon2id** (algorithme recommandé par l'OWASP), jamais stockés en clair
- **Injection SQL** : **Requêtes paramétrées** (`?`) sur toutes les requêtes SQLite
- **Données invalides ou malveillantes** : **Validation de toutes les entrées avec Zod** (type, longueur, bornes) via un middleware unique
- **XSS (injection de script)** : **Échappement HTML** de tout contenu utilisateur avant affichage
- **Usurpation de session** : Identifiant de session aléatoire de **256 bits** (`crypto.randomBytes`), **expiration après 1 h**
- **Accès non autorisé aux messages privés** : Vérification que l'utilisateur fait partie de la conversation avant toute lecture ou écriture
- **Requêtes abusives (déni de service)** : Corps des requêtes limité à **1 ko**, pagination plafonnée à 50 messages
- **Interception du trafic** : **HTTPS** en local (certificat TLS), HTTPS géré par la plateforme en production
- **Requêtes depuis un autre site** : **CORS fermé par défaut**, ouverture explicite via la variable `CORS_ORIGIN`
- **Énumération des comptes** : Message d'erreur identique pour un nom d'utilisateur inconnu ou un mauvais mot de passe

---

## Stack technique

- **Backend** : Node.js, Express
- **Base de données** : SQLite
- **Sécurité** : Argon2, Zod, CORS, HTTPS
- **Frontend** : HTML, CSS, JavaScript natif
- **Déploiement** : Railway

---

## Structure du projet

```
server.js      API REST (Express) : routes, authentification, accès à la base
schemas.js     Schémas de validation Zod de toutes les entrées
index.html     Page unique qui charge le client
pub/
  client.js    Interface : rendu DOM, appels fetch, scroll infini, rafraîchissement
  client.css   Styles
railway.json   Configuration de déploiement
```

---

## API

**Routes publiques**

- `POST /signin` : créer un compte
- `POST /login` : se connecter, renvoie un identifiant de session
- `GET /messages?limit=&offset=` : lire le fil public (paginé)

**Routes protégées** (en-tête `sessionid` requis)

- `POST /logout` : se déconnecter
- `POST /post` : publier un message (280 caractères max)
- `GET /conversations` : lister ses conversations
- `POST /conversations` : démarrer une conversation avec un utilisateur
- `GET /messages/private?conversationId=` : lire une conversation
- `POST /messages/private` : envoyer un message privé

---

## Lancer le projet

Prérequis : Node.js 18 ou plus récent.

```bash
npm install
```

**Option 1 — en HTTP (le plus simple)**

```bash
NODE_ENV=production npm start
```

Sous Windows (PowerShell) : `$env:NODE_ENV="production"; npm start`

**Option 2 — en HTTPS local**

Le serveur lit le certificat dans des dossiers situés **à côté** du projet, pour qu'il ne soit
jamais publié par erreur :

```
../private/my-app.key
../certs/my-app.crt
```

Pour générer un certificat auto-signé :

```bash
mkdir -p ../private ../certs
openssl req -x509 -newkey rsa:2048 -nodes -days 365 -subj "/CN=localhost" \
  -keyout ../private/my-app.key -out ../certs/my-app.crt
npm start
```

L'application est alors accessible sur `https://localhost:3000`.

---

## Limites connues et pistes d'amélioration

- Les sessions sont stockées en mémoire : elles sont perdues au redémarrage du serveur
  (piste : stockage en base ou Redis).
- L'identifiant de session est conservé dans le `localStorage` ; un cookie `HttpOnly`
  le rendrait inaccessible à un éventuel script injecté.
- Pas encore de limitation du nombre de tentatives de connexion (piste : `express-rate-limit`).
- Pas d'en-têtes de sécurité HTTP dédiés (piste : `helmet`, Content-Security-Policy).

---

## Auteur

**Erkhembileg Hatanbaatar Van** — M2 DataScale, Université Paris-Saclay
