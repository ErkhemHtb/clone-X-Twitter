const express = require('express');
const crypto  = require('crypto');
const path    = require('path');
const db      = require('./database');

const app = express();
app.use(express.json());

// sert les fichiers statiques (client.js, client.css, etc.)
app.use('/pub', express.static(path.join(__dirname, 'pub')));

app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

// création de compte : on vérifie le format avant d'insérer en base
app.post('/signin', async (req, res) => {
  const { username, password } = req.body;
  const name = username ? username.trim() : '';

  if (!name) {
    return res.status(400).json({ error: 'Le nom d\'utilisateur est requis' });
  }
  if (!password) {
    return res.status(400).json({ error: 'Le mot de passe est requis' });
  }
  if (name.length < 3) {
    return res.status(400).json({ error: 'Le nom d\'utilisateur est trop court (minimum 3 caractères)' });
  }
  if (name.length > 30) {
    return res.status(400).json({ error: 'Le nom d\'utilisateur est trop long (maximum 30 caractères)' });
  }
  if (/\s/.test(name)) {
    return res.status(400).json({ error: 'Le nom d\'utilisateur ne peut pas contenir d\'espaces' });
  }
  if (!/^[a-zA-Z0-9_.-]+$/.test(name)) {
    return res.status(400).json({ error: 'Le nom d\'utilisateur ne peut contenir que des lettres, chiffres, tirets et points' });
  }
  if (password.length < 4) {
    return res.status(400).json({ error: 'Le mot de passe est trop court (minimum 4 caractères)' });
  }

  try {
    await db.createUser(name, password);
    res.json({ success: true, message: 'Compte créé avec succès' });
  } catch (err) {
    // code 11000 = violation de l'index unique (pseudo déjà pris)
    if (err.code === 11000) {
      res.status(409).json({ error: `Le nom d'utilisateur "@${name}" est déjà pris` });
    } else {
      console.error('POST /signin :', err);
      res.status(500).json({ error: 'Une erreur est survenue, veuillez réessayer' });
    }
  }
});

// connexion : renvoie un id de session plutôt que le mot de passe (module sessions)
app.post('/login', async (req, res) => {
  const { username, password } = req.body;
  const name = username ? username.trim() : '';

  if (!name) {
    return res.status(400).json({ error: 'Le nom d\'utilisateur est requis' });
  }
  if (!password) {
    return res.status(400).json({ error: 'Le mot de passe est requis' });
  }

  try {
    // on vérifie d'abord si le pseudo existe pour donner un message d'erreur plus précis
    const exists = await db.getUserExists(name);
    if (!exists) {
      return res.status(401).json({ error: `Aucun compte trouvé avec le nom d'utilisateur "@${name}"` });
    }

    const user = await db.getUser(name, password);
    if (!user) {
      return res.status(401).json({ error: 'Mot de passe incorrect' });
    }

    const sessionId = crypto.randomUUID();
    await db.createSession(sessionId, user.id);
    res.json({ success: true, sessionId, username: user.username });
  } catch (err) {
    console.error('POST /login :', err);
    res.status(500).json({ error: 'Une erreur est survenue, veuillez réessayer' });
  }
});

// déconnexion : on supprime la session en base
app.post('/logout', async (req, res) => {
  try {
    const { sessionId } = req.body;
    if (sessionId) await db.deleteSession(sessionId);
    res.json({ success: true });
  } catch (err) {
    console.error('POST /logout :', err);
    res.status(500).json({ error: 'Une erreur est survenue lors de la déconnexion' });
  }
});

// fil public avec pagination (limit + offset) et état des likes si connecté
app.get('/messages', async (req, res) => {
  try {
    const limit  = Math.min(parseInt(req.query.limit)  || 20, 50);
    const offset = Math.max(parseInt(req.query.offset) || 0,  0);
    // sessionId optionnel : permet de savoir quels tweets l'utilisateur a déjà likés
    let userId = null;
    if (req.query.sessionId) {
      const user = await db.getUserBySession(req.query.sessionId);
      if (user) userId = user.id;
    }
    res.json(await db.getMessages(limit, offset, userId));
  } catch (err) {
    console.error('GET /messages :', err);
    res.status(500).json({ error: 'Impossible de charger les messages, veuillez réessayer' });
  }
});

// détail d'un tweet avec ses réponses (utilisé quand on clique sur un tweet)
app.get('/tweet/:id', async (req, res) => {
  try {
    let userId = null;
    if (req.query.sessionId) {
      const user = await db.getUserBySession(req.query.sessionId);
      if (user) userId = user.id;
    }
    const tweet = await db.getMessage(req.params.id, userId);
    if (!tweet) return res.status(404).json({ error: 'Tweet introuvable' });
    const replies = await db.getReplies(req.params.id, userId);
    res.json({ tweet, replies });
  } catch (err) {
    console.error('GET /tweet/:id :', err);
    res.status(500).json({ error: 'Impossible de charger le tweet' });
  }
});

// like / unlike : si déjà liké on enlève, sinon on ajoute
app.post('/like', async (req, res) => {
  const { sessionId, messageId } = req.body;
  if (!sessionId) return res.status(400).json({ error: 'Session manquante' });
  if (!messageId) return res.status(400).json({ error: 'Message manquant' });
  try {
    const user = await db.getUserBySession(sessionId);
    if (!user) return res.status(401).json({ error: 'Session expirée, veuillez vous reconnecter' });
    const result = await db.toggleLike(user.id, messageId);
    res.json(result);
  } catch (err) {
    console.error('POST /like :', err);
    res.status(500).json({ error: 'Impossible de liker ce message' });
  }
});

// publication d'un tweet, ou d'une réponse si replyToId est fourni
app.post('/post', async (req, res) => {
  const { sessionId, text, replyToId } = req.body;

  if (!sessionId) {
    return res.status(400).json({ error: 'Session manquante' });
  }
  if (!text || !text.trim()) {
    return res.status(400).json({ error: 'Le tweet ne peut pas être vide' });
  }
  if (text.trim().length > 280) {
    return res.status(400).json({
      error: `Le tweet est trop long (${text.trim().length}/280 caractères)`
    });
  }

  try {
    const user = await db.getUserBySession(sessionId);
    if (!user) {
      return res.status(401).json({ error: 'Session expirée, veuillez vous reconnecter' });
    }

    await db.createMessage(user.id, user.username, text.trim(), replyToId || null);
    res.json({ success: true });
  } catch (err) {
    console.error('POST /post :', err);
    res.status(500).json({ error: 'Impossible de publier le tweet, veuillez réessayer' });
  }
});

// messages privés : retourne les conversations de l'utilisateur connecté
app.get('/dm', async (req, res) => {
  try {
    const user = await db.getUserBySession(req.query.sessionId);
    if (!user) {
      return res.status(401).json({ error: 'Session expirée, veuillez vous reconnecter' });
    }
    res.json(await db.getPrivateMessages(user.id));
  } catch (err) {
    console.error('GET /dm :', err);
    res.status(500).json({ error: 'Impossible de charger les messages privés, veuillez réessayer' });
  }
});

// envoi d'un message privé à un autre utilisateur
app.post('/dm', async (req, res) => {
  const { sessionId, to, text } = req.body;

  if (!sessionId) {
    return res.status(400).json({ error: 'Session manquante' });
  }
  if (!to || !to.trim()) {
    return res.status(400).json({ error: 'Veuillez sélectionner un destinataire' });
  }
  if (!text || !text.trim()) {
    return res.status(400).json({ error: 'Le message ne peut pas être vide' });
  }
  if (text.trim().length > 1000) {
    return res.status(400).json({
      error: `Le message est trop long (${text.trim().length}/1000 caractères)`
    });
  }

  try {
    const user = await db.getUserBySession(sessionId);
    if (!user) {
      return res.status(401).json({ error: 'Session expirée, veuillez vous reconnecter' });
    }

    const recipient = await db.getUserByUsername(to.trim());
    if (!recipient) {
      return res.status(404).json({ error: `Aucun utilisateur trouvé avec le nom "@${to.trim()}"` });
    }

    if (recipient.id.toString() === user.id.toString()) {
      return res.status(400).json({ error: 'Vous ne pouvez pas vous envoyer un message à vous-même' });
    }

    await db.createPrivateMessage(user.id, recipient.id, text.trim());
    res.json({ success: true });
  } catch (err) {
    console.error('POST /dm :', err);
    res.status(500).json({ error: 'Impossible d\'envoyer le message, veuillez réessayer' });
  }
});

// liste des utilisateurs pour le sélecteur de destinataire dans les DM
app.get('/users', async (req, res) => {
  try {
    res.json(await db.getUsers());
  } catch (err) {
    console.error('GET /users :', err);
    res.status(500).json({ error: 'Impossible de charger la liste des utilisateurs' });
  }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`Serveur démarré → http://localhost:${PORT}`);
});
