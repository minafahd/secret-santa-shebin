const crypto = require('node:crypto');
const { db } = require('./db');

const SESSION_TTL_DAYS = 30;

function createSession(userId) {
  const token = crypto.randomBytes(32).toString('hex');
  const expiresAt = new Date(Date.now() + SESSION_TTL_DAYS * 24 * 60 * 60 * 1000).toISOString();
  db.prepare('INSERT INTO sessions (token, user_id, expires_at) VALUES (?, ?, ?)').run(
    token,
    userId,
    expiresAt
  );
  return token;
}

function deleteSession(token) {
  if (!token) return;
  db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
}

function getTokenFromRequest(req) {
  const auth = req.headers.authorization || '';
  if (auth.startsWith('Bearer ')) {
    return auth.slice(7).trim();
  }
  if (req.query && typeof req.query.token === 'string') {
    return req.query.token.trim();
  }
  return null;
}

function getUserByToken(token) {
  if (!token) return null;
  const row = db
    .prepare(
      `SELECT u.* FROM sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.token = ? AND s.expires_at > datetime('now')`
    )
    .get(token);
  return row || null;
}

function requireAuth(req, res, next) {
  const token = getTokenFromRequest(req);
  const user = getUserByToken(token);
  if (!user) {
    return res.status(401).json({ error: 'يجب تسجيل الدخول أولاً' });
  }
  req.user = user;
  req.authToken = token;
  next();
}

function requireApproved(req, res, next) {
  if (!req.user) {
    return res.status(401).json({ error: 'يجب تسجيل الدخول أولاً' });
  }
  if (req.user.status !== 'approved') {
    return res.status(403).json({ error: 'حسابك ما زال في انتظار موافقة الأدمن' });
  }
  next();
}

function requireAdmin(req, res, next) {
  if (!req.user || req.user.role !== 'admin' || req.user.status !== 'approved') {
    return res.status(403).json({ error: 'هذه الصلاحية للأدمن فقط' });
  }
  next();
}

function requireChatModerator(req, res, next) {
  if (
    !req.user ||
    req.user.status !== 'approved' ||
    (req.user.role !== 'admin' && req.user.role !== 'chat_mod')
  ) {
    return res.status(403).json({ error: 'هذه الصلاحية للأدمن أو مسؤول الشات فقط' });
  }
  next();
}

module.exports = {
  createSession,
  deleteSession,
  getUserByToken,
  getTokenFromRequest,
  requireAuth,
  requireApproved,
  requireAdmin,
  requireChatModerator,
};
