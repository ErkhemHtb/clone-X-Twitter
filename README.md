# Twitteur — Clone de X

Projet réalisé dans le cadre du cours **Application Web et Sécurité** en M1 DataScale.

---

## Description

Recréer un Twitter simplifié, mais en faisant tout le rendu côté client. Le serveur ne fait qu'exposer une API JSON — il ne génère aucun HTML. Tout l'affichage est construit dans le navigateur avec l'API DOM et des appels `fetch`.

---

## Stack technique

- **Backend** : Node.js + Express
- **Base de données** : MongoDB via Mongoose (module NoSQL)
- **Frontend** : JavaScript, pas de framework

---

## Lancer le projet

MongoDB doit tourner en local

```bash
npm install
npm run dev     # node --watch server.js, redémarre auto à chaque modif
```

L'application est accessible sur `http://localhost:3000`.

---

## Modules implémentés

Le sujet demandait au moins 4 modules sur 7. J'en ai fait 5 :

1. **Sessions** — `/login` renvoie un `sessionId` (UUID) stocké dans le localStorage à la place du mot de passe. Toutes les routes protégées vérifient ce sessionId en base.

2. **Messages privés** — une vue DM permet d'envoyer des messages à un utilisateur spécifique. Ils sont stockés dans une collection séparée et visibles uniquement par l'expéditeur et le destinataire.

3. **Scroll infini** — le fil public charge 15 tweets à la fois. Quand l'utilisateur arrive en bas de page (`onscroll`), les 15 suivants sont chargés automatiquement.

4. **Rafraîchissement automatique** — `setInterval` toutes les 5 secondes qui récupère les derniers messages et les insère en haut du fil sans recharger la page, et sans créer de doublons.

5. **MongoDB** — base NoSQL au lieu de SQL. Collections : `users`, `sessions`, `messages`, `privatemessages`, `likes`.

---

## Fonctionnalités supplémentaires

En dehors des modules demandés j'ai ajouté :

- **Likes** — bouton ♥ sur chaque tweet, toggle like/unlike via `POST /like`, compteur mis à jour sans rechargement
- **Réponses** — cliquer sur un tweet ouvre sa page avec les réponses et un formulaire pour répondre
- **Compteur de réponses** — affiché à côté des likes (↩ N)

---

## Structure du projet

```
server.js        API REST (Express)
database.js      Schémas Mongoose + requêtes
index.html       Page HTML minimale (juste un <div id="app">)
pub/
    client.js    Toute l'interface (rendu DOM, fetch, état)
    client.css   Styles
```

---

## API du serveur

| Méthode | Route | Description |
|---------|-------|-------------|
| `POST` | `/signin` | Créer un compte |
| `POST` | `/login` | Se connecter, retourne un sessionId |
| `POST` | `/logout` | Supprimer la session |
| `GET` | `/messages` | Liste des tweets (pagination) |
| `POST` | `/post` | Publier un tweet ou une réponse |
| `GET` | `/tweet/:id` | Détail d'un tweet + ses réponses |
| `POST` | `/like` | Liker / unliker un tweet |
| `GET` | `/dm` | Mes messages privés |
| `POST` | `/dm` | Envoyer un message privé |
| `GET` | `/users` | Liste des utilisateurs |

---

## Notes

- Les mots de passe sont hashés avec SHA-256 + sel fixe
- Pas de framework JS côté client, tout est fait avec `document.createElement` et `addEventListener`
- Le sessionId est un UUID v4 généré avec `crypto.randomUUID()` côté serveur
