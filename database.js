const mongoose = require('mongoose');
const crypto   = require('crypto');

const MONGO_URI = process.env.MONGO_URI || 'mongodb://localhost:27017/twitter';
mongoose.connect(MONGO_URI)
  .then(() => console.log('MongoDB connecté →', MONGO_URI))
  .catch(err => { console.error('Erreur de connexion MongoDB :', err); process.exit(1); });

const userSchema = new mongoose.Schema({
  username:  { type: String, required: true },
  password:  { type: String, required: true },
  createdAt: { type: Date,   default: Date.now }
});
// index unique insensible à la casse pour éviter "Alice" et "alice" en double
userSchema.index({ username: 1 }, { unique: true, collation: { locale: 'en', strength: 2 } });

const sessionSchema = new mongoose.Schema({
  _id:    { type: String }, // on utilise l'UUID généré côté serveur comme _id
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  createdAt: { type: Date, default: Date.now }
});

const messageSchema = new mongoose.Schema({
  userId:    { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  author:    { type: String, required: true },
  text:      { type: String, required: true },
  replyToId: { type: mongoose.Schema.Types.ObjectId, ref: 'Message', default: null }, // null = tweet principal
  createdAt: { type: Date, default: Date.now }
});

// un like = une paire (user, message), on met un index unique pour éviter les doublons
const likeSchema = new mongoose.Schema({
  userId:    { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  messageId: { type: mongoose.Schema.Types.ObjectId, ref: 'Message', required: true },
});
likeSchema.index({ userId: 1, messageId: 1 }, { unique: true });

const privateMessageSchema = new mongoose.Schema({
  fromUserId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  toUserId:   { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  text:       { type: String, required: true },
  createdAt:  { type: Date, default: Date.now }
});

const User           = mongoose.model('User',           userSchema);
const Session        = mongoose.model('Session',        sessionSchema);
const Message        = mongoose.model('Message',        messageSchema);
const PrivateMessage = mongoose.model('PrivateMessage', privateMessageSchema);
const Like           = mongoose.model('Like',           likeSchema);

// SHA-256 avec un sel fixe, pas idéal mais suffisant pour ce projet
function hashPassword(password) {
  return crypto.createHash('sha256').update('twitteur-salt:' + password).digest('hex');
}

// collation pour les recherches insensibles à la casse
const CI = { locale: 'en', strength: 2 };

module.exports = {
  async createUser(username, password) {
    await User.create({ username, password: hashPassword(password) });
  },

  // juste pour savoir si le pseudo existe, utile pour afficher un meilleur message d'erreur
  async getUserExists(username) {
    const user = await User
      .findOne({ username })
      .collation(CI)
      .select('_id username')
      .lean();
    return user ? { id: user._id, username: user.username } : null;
  },

  // vérification complète pour la connexion (pseudo + mot de passe)
  async getUser(username, password) {
    const user = await User
      .findOne({ username, password: hashPassword(password) })
      .collation(CI)
      .select('_id username')
      .lean();
    return user ? { id: user._id, username: user.username } : null;
  },

  async getUserByUsername(username) {
    const user = await User
      .findOne({ username })
      .collation(CI)
      .select('_id username')
      .lean();
    return user ? { id: user._id, username: user.username } : null;
  },

  async getUsers() {
    const users = await User.find({}).collation(CI).select('_id username').sort({ username: 1 }).lean();
    return users.map(u => ({ id: u._id, username: u.username }));
  },

  async createSession(sessionId, userId) {
    await Session.create({ _id: sessionId, userId });
  },

  // retrouve l'utilisateur à partir de son id de session stocké côté client
  async getUserBySession(sessionId) {
    const session = await Session
      .findById(sessionId)
      .populate('userId', 'username')
      .lean();
    if (!session || !session.userId) return null;
    return { id: session.userId._id, username: session.userId.username };
  },

  async deleteSession(sessionId) {
    await Session.findByIdAndDelete(sessionId);
  },

  async createMessage(userId, author, text, replyToId = null) {
    await Message.create({ userId, author, text, replyToId: replyToId || null });
  },

  // ajoute les compteurs de likes et de réponses à une liste de messages
  // on fait les deux agrégations en parallèle avec Promise.all pour éviter deux allers-retours successifs
  async _addLikeMeta(msgs, userId) {
    if (!msgs.length) return [];

    const msgIds = msgs.map(m => m._id);

    const [likeCounts, replyCounts] = await Promise.all([
      Like.aggregate([
        { $match: { messageId: { $in: msgIds } } },
        { $group: { _id: '$messageId', count: { $sum: 1 } } }
      ]),
      Message.aggregate([
        { $match: { replyToId: { $in: msgIds } } },
        { $group: { _id: '$replyToId', count: { $sum: 1 } } }
      ]),
    ]);

    // on construit des maps { id → count } pour accéder en O(1) ensuite
    const likeCountMap = {};
    likeCounts.forEach(l => { likeCountMap[String(l._id)] = l.count; });

    const replyCountMap = {};
    replyCounts.forEach(r => { replyCountMap[String(r._id)] = r.count; });

    // si un utilisateur est connecté, on vérifie quels messages il a déjà likés
    let likedSet = new Set();
    if (userId) {
      const userLikes = await Like.find({ userId, messageId: { $in: msgIds } }).lean();
      userLikes.forEach(l => likedSet.add(String(l.messageId)));
    }

    return msgs.map(m => ({
      id:          m._id,
      author:      m.author,
      text:        m.text,
      created_at:  m.createdAt,
      likes:       likeCountMap[String(m._id)] || 0,
      liked:       likedSet.has(String(m._id)),
      reply_count: replyCountMap[String(m._id)] || 0,
    }));
  },

  // on ne retourne que les tweets "racine" (pas les réponses) pour le fil principal
  async getMessages(limit = 20, offset = 0, userId = null) {
    const msgs = await Message
      .find({ replyToId: null })
      .select('author text createdAt')
      .sort({ createdAt: -1 })
      .skip(offset)
      .limit(limit)
      .lean();
    return this._addLikeMeta(msgs, userId);
  },

  // récupère un tweet par son id, avec les métadonnées de likes
  async getMessage(messageId, userId = null) {
    const m = await Message.findById(messageId).lean();
    if (!m) return null;
    const results = await this._addLikeMeta([m], userId);
    return results[0];
  },

  // les réponses sont triées du plus ancien au plus récent (contrairement au fil)
  async getReplies(messageId, userId = null) {
    const msgs = await Message
      .find({ replyToId: messageId })
      .select('author text createdAt')
      .sort({ createdAt: 1 })
      .lean();
    return this._addLikeMeta(msgs, userId);
  },

  // si le like existe déjà on l'enlève, sinon on l'ajoute
  async toggleLike(userId, messageId) {
    const existing = await Like.findOne({ userId, messageId });
    if (existing) {
      await Like.deleteOne({ _id: existing._id });
    } else {
      await Like.create({ userId, messageId });
    }
    const count = await Like.countDocuments({ messageId });
    return { liked: !existing, count };
  },

  async createPrivateMessage(fromUserId, toUserId, text) {
    await PrivateMessage.create({ fromUserId, toUserId, text });
  },

  // on récupère tous les messages où l'utilisateur est expéditeur ou destinataire
  async getPrivateMessages(userId) {
    const msgs = await PrivateMessage
      .find({ $or: [{ fromUserId: userId }, { toUserId: userId }] })
      .populate('fromUserId', 'username')
      .populate('toUserId',   'username')
      .sort({ createdAt: -1 })
      .lean();
    return msgs.map(m => ({
      id:            m._id,
      text:          m.text,
      created_at:    m.createdAt,
      from_username: m.fromUserId.username,
      to_username:   m.toUserId.username
    }));
  }
};
