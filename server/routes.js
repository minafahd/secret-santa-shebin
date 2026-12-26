const express = require('express');
const ExcelJS = require('exceljs');
const {
  db,
  hashPassword,
  verifyPassword,
  normalizePhone,
  parseWishlist,
  serializeWishlist,
} = require('./db');
const {
  createSession,
  deleteSession,
  getUserByToken,
  getTokenFromRequest,
  requireAuth,
  requireApproved,
  requireAdmin,
  requireChatModerator,
} = require('./auth');
const {
  generateCircle,
  swapCircleMembers,
  swapReceivers,
  applyCircleRing,
  syncCircleOrderOnMemberUpdate,
  createCircleBackup,
  listCircleBackups,
  restoreCircleBackup,
  deleteCircleBackup,
  getGroupCircle,
} = require('./circle');
const { getPublicVapidKey, sendPushToUsers } = require('./push');

const router = express.Router();

// SSE clients per userId
const sseClients = new Map();

function addSseClient(userId, res) {
  if (!sseClients.has(userId)) {
    sseClients.set(userId, new Set());
  }
  sseClients.get(userId).add(res);
}

function removeSseClient(userId, res) {
  const set = sseClients.get(userId);
  if (!set) return;
  set.delete(res);
  if (set.size === 0) {
    sseClients.delete(userId);
  }
}

function broadcastEventToUsers(userIds, eventName, dataObj) {
  const payload = `event: ${eventName}\ndata: ${JSON.stringify(dataObj)}\n\n`;
  for (const uid of userIds) {
    const clients = sseClients.get(uid);
    if (clients) {
      for (const res of clients) {
        try {
          res.write(payload);
        } catch {
          // ignore broken pipe
        }
      }
    }
  }
}

function broadcastAssignmentMessage(assignmentId) {
  const assignment = db
    .prepare('SELECT id, group_id, giver_id, receiver_id FROM circle_assignments WHERE id = ?')
    .get(assignmentId);
  if (!assignment) return;

  const staffRows = db
    .prepare(
      `SELECT u.id
       FROM users u
       WHERE u.role IN ('admin', 'chat_mod')
         AND u.status = 'approved'
         AND NOT EXISTS (
           SELECT 1 FROM group_members gm WHERE gm.group_id = ? AND gm.user_id = u.id
         )`
    )
    .all(assignment.group_id);
  const targetUserIds = new Set([assignment.giver_id, assignment.receiver_id, ...staffRows.map((a) => a.id)]);
  broadcastEventToUsers(targetUserIds, 'message', { assignmentId: Number(assignmentId) });
}

function isUserInGroup(userId, groupId) {
  return Boolean(
    db
      .prepare('SELECT 1 FROM group_members WHERE user_id = ? AND group_id = ?')
      .get(Number(userId), Number(groupId))
  );
}

function getReadCursor(scope, threadId, viewerId = 0) {
  const row = db
    .prepare(
      'SELECT last_read_message_id FROM chat_read_cursors WHERE scope = ? AND thread_id = ? AND viewer_id = ?'
    )
    .get(scope, Number(threadId), Number(viewerId));
  return Number(row?.last_read_message_id || 0);
}

function setReadCursorUpTo(scope, threadId, viewerId = 0, msgId = 0) {
  const nextId = Number(msgId || 0);
  if (nextId <= 0) return getReadCursor(scope, threadId, viewerId);
  db.prepare(
    `INSERT INTO chat_read_cursors (scope, thread_id, viewer_id, last_read_message_id, updated_at)
     VALUES (?, ?, ?, ?, datetime('now'))
     ON CONFLICT(scope, thread_id, viewer_id)
     DO UPDATE SET
       last_read_message_id = MAX(chat_read_cursors.last_read_message_id, excluded.last_read_message_id),
       updated_at = datetime('now')`
  ).run(scope, Number(threadId), Number(viewerId), nextId);
  return getReadCursor(scope, threadId, viewerId);
}

function getStaffUserIds() {
  return db
    .prepare("SELECT id FROM users WHERE role IN ('admin', 'chat_mod') AND status = 'approved'")
    .all()
    .map((r) => r.id);
}

function getAdminUserIds() {
  return db
    .prepare("SELECT id FROM users WHERE role = 'admin' AND status = 'approved'")
    .all()
    .map((r) => r.id);
}

function formatUser(row) {
  if (!row) return null;
  return {
    id: row.id,
    name: row.name,
    phone: row.phone,
    gender: row.gender,
    birth_date: row.birth_date,
    wishlist: parseWishlist(row.wishlist),
    status: row.status,
    role: row.role,
    is_super_admin: Boolean(row.is_super_admin),
    created_at: row.created_at,
  };
}

function projectMessages(rows, viewerId, assignment, mode, revealOwnSanta = false) {
  return rows.map((m) => {
    let displaySenderName = '';
    let senderBadge = m.sender_role;
    let isMine = false;

    if (m.sender_role === 'santa_claus') {
      displaySenderName = 'Santa Claus';
      isMine = mode === 'admin' && m.sender_user_id === viewerId;
    } else if (m.sender_role === 'giver') {
      if (mode === 'admin') {
        if (viewerId === assignment.receiver_id && !revealOwnSanta) {
          displaySenderName = 'Secret Santa (مخفي)';
        } else {
          displaySenderName = `${assignment.giver_name} (Secret Santa)`;
        }
      } else if (viewerId === assignment.giver_id) {
        displaySenderName = 'أنت (Secret Santa)';
        isMine = true;
      } else {
        // Receiver MUST NEVER see the giver's name
        displaySenderName = 'Secret Santa';
      }
    } else if (m.sender_role === 'receiver') {
      if (mode !== 'admin' && viewerId === assignment.receiver_id) {
        displaySenderName = 'أنت';
        isMine = true;
      } else {
        displaySenderName = assignment.receiver_name;
      }
    }

    return {
      id: m.id,
      assignment_id: m.assignment_id,
      sender_role: senderBadge,
      display_sender_name: displaySenderName,
      is_mine: isMine,
      body: m.body,
      created_at: m.created_at,
    };
  });
}

// ---------------------------------------------------------------------------
// Public / Info
// ---------------------------------------------------------------------------
function isRegistrationOpen() {
  const row = db.prepare("SELECT value FROM settings WHERE key = 'registration_open'").get();
  return !row || row.value !== '0';
}

router.get('/info', (req, res) => {
  res.json({
    appName: 'Secret Santa — شباب شبين الكوم',
    registrationOpen: isRegistrationOpen(),
  });
});

// ---------------------------------------------------------------------------
// Auth & Registration
// ---------------------------------------------------------------------------
router.post('/auth/register', (req, res) => {
  if (!isRegistrationOpen()) {
    return res.status(403).json({
      error: 'التسجيل للمشاركين الجدد مغلق حالياً. إذا كان لديك حساب بالفعل يمكنك تسجيل الدخول.',
    });
  }
  const { name, phone, password, gender, birth_date, wishlist } = req.body || {};
  const cleanName = String(name || '').trim();
  const cleanPhone = normalizePhone(phone);
  const cleanPassword = String(password || '');
  const cleanGender = gender === 'female' ? 'female' : gender === 'male' ? 'male' : '';
  const cleanBirthDate = String(birth_date || '').trim();

  if (cleanName.length < 2) {
    return res.status(400).json({ error: 'برجاء إدخال الاسم بالكامل (حرفين على الأقل)' });
  }
  if (cleanPhone.length < 10 || cleanPhone.length > 15) {
    return res.status(400).json({ error: 'برجاء إدخال رقم تليفون صحيح' });
  }
  if (cleanPassword.length < 4) {
    return res.status(400).json({ error: 'كلمة المرور يجب أن تكون 4 أحرف أو أرقام على الأقل' });
  }
  if (!cleanGender) {
    return res.status(400).json({ error: 'برجاء اختيار النوع (ذكر / أنثى)' });
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(cleanBirthDate)) {
    return res.status(400).json({ error: 'برجاء إدخال تاريخ الميلاد بشكل صحيح' });
  }

  const existing = db.prepare('SELECT id FROM users WHERE phone = ?').get(cleanPhone);
  if (existing) {
    return res.status(409).json({ error: 'رقم التليفون مسجل بالفعل! يمكنك تسجيل الدخول من حسابك' });
  }

  const wishlistJson = serializeWishlist(wishlist);
  const result = db
    .prepare(
      `INSERT INTO users (name, phone, password_hash, gender, birth_date, wishlist, status, role)
       VALUES (?, ?, ?, ?, ?, ?, 'pending', 'member')`
    )
    .run(cleanName, cleanPhone, hashPassword(cleanPassword), cleanGender, cleanBirthDate, wishlistJson);

  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(result.lastInsertRowid);
  const token = createSession(user.id);

  res.status(201).json({
    token,
    user: formatUser(user),
    message: 'تم تسجيل حسابك بنجاح! حسابك الآن في انتظار موافقة الأدمن.',
  });
});

router.post('/auth/login', (req, res) => {
  const { phone, password } = req.body || {};
  const cleanPhone = normalizePhone(phone);
  const cleanPassword = String(password || '');

  if (!cleanPhone || !cleanPassword) {
    return res.status(400).json({ error: 'برجاء إدخال رقم التليفون وكلمة المرور' });
  }

  const user = db.prepare('SELECT * FROM users WHERE phone = ?').get(cleanPhone);
  if (!user || !verifyPassword(cleanPassword, user.password_hash)) {
    return res.status(401).json({ error: 'رقم التليفون أو كلمة المرور غير صحيحة' });
  }

  const token = createSession(user.id);
  res.json({ token, user: formatUser(user) });
});

router.post('/auth/logout', (req, res) => {
  const token = getTokenFromRequest(req);
  deleteSession(token);
  res.json({ ok: true });
});

router.get('/auth/me', requireAuth, (req, res) => {
  res.json({ user: formatUser(req.user) });
});

router.put('/auth/me', requireAuth, (req, res) => {
  const { name, birth_date, gender, wishlist, new_password, current_password } = req.body || {};
  const updates = [];
  const params = [];

  if (typeof name === 'string' && name.trim().length >= 2) {
    updates.push('name = ?');
    params.push(name.trim());
  }
  if (typeof birth_date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(birth_date.trim())) {
    updates.push('birth_date = ?');
    params.push(birth_date.trim());
  }
  if (gender === 'male' || gender === 'female') {
    updates.push('gender = ?');
    params.push(gender);
  }
  if (wishlist !== undefined) {
    updates.push('wishlist = ?');
    params.push(serializeWishlist(wishlist));
  }
  if (new_password) {
    if (!verifyPassword(String(current_password || ''), req.user.password_hash)) {
      return res.status(400).json({ error: 'كلمة المرور الحالية غير صحيحة' });
    }
    if (String(new_password).length < 4) {
      return res.status(400).json({ error: 'كلمة المرور الجديدة يجب أن تكون 4 أحرف على الأقل' });
    }
    updates.push('password_hash = ?');
    params.push(hashPassword(String(new_password)));
  }

  if (updates.length > 0) {
    params.push(req.user.id);
    db.prepare(`UPDATE users SET ${updates.join(', ')} WHERE id = ?`).run(...params);
  }

  const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
  res.json({ user: formatUser(updated) });
});

// ---------------------------------------------------------------------------
// Participant Matches (Published Circles)
// ---------------------------------------------------------------------------
router.get('/my/matches', requireAuth, requireApproved, (req, res) => {
  const publishedRows = db
    .prepare(
      `SELECT g.id AS group_id, g.name AS group_name, g.description AS group_description,
              g.budget AS group_budget, g.event_date AS group_event_date, g.published_at,
              ca.id AS giving_assignment_id,
              r.id AS receiver_id, r.name AS receiver_name, r.gender AS receiver_gender,
              r.birth_date AS receiver_birth_date, r.wishlist AS receiver_wishlist,
              rec_ca.id AS receiving_assignment_id
       FROM circle_assignments ca
       JOIN groups g ON g.id = ca.group_id
       JOIN users r ON r.id = ca.receiver_id
       LEFT JOIN circle_assignments rec_ca ON rec_ca.group_id = g.id AND rec_ca.receiver_id = ca.giver_id
       WHERE ca.giver_id = ? AND g.status = 'published'
       ORDER BY g.published_at DESC, g.id DESC`
    )
    .all(req.user.id);

  const draftGroups = db
    .prepare(
      `SELECT g.id, g.description, g.budget, g.event_date
       FROM group_members gm
       JOIN groups g ON g.id = gm.group_id
       WHERE gm.user_id = ? AND g.status = 'draft'
       ORDER BY g.id DESC`
    )
    .all(req.user.id);

  const matches = publishedRows.map((row) => ({
    group: {
      id: row.group_id,
      name: 'Secret Santa',
      description: row.group_description,
      budget: row.group_budget,
      event_date: row.group_event_date,
      published_at: row.published_at,
    },
    givingTo: {
      assignmentId: row.giving_assignment_id,
      receiver: {
        id: row.receiver_id,
        name: row.receiver_name,
        gender: row.receiver_gender,
        birth_date: row.receiver_birth_date,
        wishlist: parseWishlist(row.receiver_wishlist),
      },
    },
    receivingFrom: row.receiving_assignment_id
      ? {
          assignmentId: row.receiving_assignment_id,
          label: 'Secret Santa',
        }
      : null,
  }));

  res.json({ matches, draftGroups });
});

// ---------------------------------------------------------------------------
// Chat (Participant & Admin Santa Claus)
// ---------------------------------------------------------------------------
router.get('/chat/stream', (req, res) => {
  const token = getTokenFromRequest(req);
  const user = getUserByToken(token);
  if (!user) {
    return res.status(401).end();
  }

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();
  res.write('event: connected\ndata: {"ok":true}\n\n');

  addSseClient(user.id, res);
  const keepAlive = setInterval(() => {
    try {
      res.write(': ping\n\n');
    } catch {
      clearInterval(keepAlive);
    }
  }, 25000);

  req.on('close', () => {
    clearInterval(keepAlive);
    removeSseClient(user.id, res);
  });
});

router.get('/chat/threads', requireAuth, requireApproved, (req, res) => {
  const rows = db
    .prepare(
      `SELECT ca.id AS assignment_id, ca.giver_id, ca.receiver_id,
              g.id AS group_id, g.name AS group_name,
              r.name AS receiver_name, r.gender AS receiver_gender, r.wishlist AS receiver_wishlist
       FROM circle_assignments ca
       JOIN groups g ON g.id = ca.group_id
       JOIN users r ON r.id = ca.receiver_id
       WHERE g.status = 'published' AND (ca.giver_id = ? OR ca.receiver_id = ?)
       ORDER BY COALESCE((SELECT MAX(m.id) FROM messages m WHERE m.assignment_id = ca.id), 0) DESC, g.id DESC, ca.id ASC`
    )
    .all(req.user.id, req.user.id);

  const lastMsgStmt = db.prepare(
    'SELECT * FROM messages WHERE assignment_id = ? ORDER BY id DESC LIMIT 1'
  );
  const countMsgStmt = db.prepare(
    'SELECT COUNT(*) AS cnt FROM messages WHERE assignment_id = ?'
  );
  const unreadParticipantStmt = db.prepare(
    'SELECT COUNT(*) AS cnt FROM messages WHERE assignment_id = ? AND sender_user_id != ? AND id > ?'
  );

  const threads = rows.map((row) => {
    const isGiver = row.giver_id === req.user.id;
    const lastRaw = lastMsgStmt.get(row.assignment_id);
    const messageCount = countMsgStmt.get(row.assignment_id).cnt;
    const myLastReadId = getReadCursor('circle_participant', row.assignment_id, req.user.id);
    const partnerId = isGiver ? row.receiver_id : row.giver_id;
    const partnerLastReadId = getReadCursor('circle_participant', row.assignment_id, partnerId);
    const unreadCount = Number(
      unreadParticipantStmt.get(row.assignment_id, req.user.id, myLastReadId)?.cnt || 0
    );

    let lastMessage = null;
    if (lastRaw) {
      const [projected] = projectMessages(
        [lastRaw],
        req.user.id,
        {
          giver_id: row.giver_id,
          receiver_id: row.receiver_id,
          giver_name: '',
          receiver_name: row.receiver_name,
        },
        'participant'
      );
      lastMessage = projected;
    }

    return {
      assignmentId: row.assignment_id,
      groupId: row.group_id,
      myRole: isGiver ? 'giver' : 'receiver',
      title: isGiver ? `هدية لـ ${row.receiver_name}` : 'Secret Santa 🎁',
      subtitle: isGiver
        ? 'تواصل معاه بسرية بدون ما يعرف إنك إنت السيكرت سانتا'
        : 'محادثة سرية مع السيكرت سانتا الخاص بيك',
      partnerName: isGiver ? row.receiver_name : 'Secret Santa',
      partnerWishlist: isGiver ? parseWishlist(row.receiver_wishlist) : null,
      messageCount,
      unreadCount,
      myLastReadId,
      partnerLastReadId,
      lastMessage,
    };
  });

  res.json({ threads });
});

router.get('/chat/threads/:assignmentId/messages', requireAuth, requireApproved, (req, res) => {
  const assignmentId = Number(req.params.assignmentId);
  const mode = req.query.mode === 'admin' ? 'admin' : 'participant';
  const revealOwnSanta = req.query.reveal === '1';

  const assignment = db
    .prepare(
      `SELECT ca.id, ca.group_id, ca.giver_id, ca.receiver_id,
              g.name AS group_name, g.status AS group_status,
              gu.name AS giver_name, ru.name AS receiver_name
       FROM circle_assignments ca
       JOIN groups g ON g.id = ca.group_id
       JOIN users gu ON gu.id = ca.giver_id
       JOIN users ru ON ru.id = ca.receiver_id
       WHERE ca.id = ?`
    )
    .get(assignmentId);

  if (!assignment || assignment.group_status !== 'published') {
    return res.status(404).json({ error: 'المحادثة غير موجودة أو لم يتم نشر السيركل بعد' });
  }

  if (mode === 'admin') {
    if (req.user.role !== 'admin' && req.user.role !== 'chat_mod') {
      return res.status(403).json({ error: 'صلاحية الأدمن أو مسؤول الشات مطلوبة' });
    }
    if (isUserInGroup(req.user.id, assignment.group_id)) {
      return res.status(403).json({
        error: 'لحماية سرية هديتك، لا يمكنك عرض محادثات المجموعة التي تشارك فيها من غرفة Santa Claus',
      });
    }
  } else if (req.user.id !== assignment.giver_id && req.user.id !== assignment.receiver_id) {
    return res.status(403).json({ error: 'غير مصرح لك بالوصول لهذه المحادثة' });
  }

  const rawMessages = db
    .prepare('SELECT * FROM messages WHERE assignment_id = ? ORDER BY id ASC')
    .all(assignmentId);

  const maxMsgId = rawMessages.length > 0 ? rawMessages[rawMessages.length - 1].id : 0;
  if (req.query.markRead === '1' && maxMsgId > 0) {
    if (mode === 'admin') {
      setReadCursorUpTo('circle_staff', assignmentId, 0, maxMsgId);
      broadcastEventToUsers(
        new Set([assignment.giver_id, assignment.receiver_id, ...getStaffUserIds()]),
        'read_receipt',
        { type: 'circle_staff', assignmentId, lastReadMessageId: maxMsgId }
      );
    } else {
      setReadCursorUpTo('circle_participant', assignmentId, req.user.id, maxMsgId);
      broadcastEventToUsers(
        new Set([assignment.giver_id, assignment.receiver_id, ...getStaffUserIds()]),
        'read_receipt',
        { type: 'circle_participant', assignmentId, readerId: req.user.id, lastReadMessageId: maxMsgId }
      );
    }
  }

  const messages = projectMessages(rawMessages, req.user.id, assignment, mode, revealOwnSanta);
  const staffLastReadId = getReadCursor('circle_staff', assignmentId, 0);
  const giverLastReadId = getReadCursor('circle_participant', assignmentId, assignment.giver_id);
  const receiverLastReadId = getReadCursor('circle_participant', assignmentId, assignment.receiver_id);
  const partnerLastReadId =
    mode === 'participant'
      ? req.user.id === assignment.giver_id
        ? receiverLastReadId
        : giverLastReadId
      : Math.max(giverLastReadId, receiverLastReadId);

  let threadMeta;
  if (mode === 'admin') {
    const isSelfReceiver = req.user.id === assignment.receiver_id;
    threadMeta = {
      assignmentId: assignment.id,
      groupName: assignment.group_name,
      mode: 'admin',
      isSelfReceiver,
      giverName: isSelfReceiver && !revealOwnSanta ? 'Secret Santa (مخفي)' : assignment.giver_name,
      receiverName: assignment.receiver_name,
      sendingAs: 'Santa Claus',
    };
  } else {
    const isGiver = req.user.id === assignment.giver_id;
    threadMeta = {
      assignmentId: assignment.id,
      mode: 'participant',
      myRole: isGiver ? 'giver' : 'receiver',
      partnerName: isGiver ? assignment.receiver_name : 'Secret Santa',
      sendingAs: isGiver ? 'Secret Santa' : assignment.receiver_name,
    };
  }

  res.json({
    thread: threadMeta,
    messages,
    partnerLastReadId,
    giverLastReadId,
    receiverLastReadId,
    staffLastReadId,
  });
});

router.post('/chat/threads/:assignmentId/read', requireAuth, requireApproved, (req, res) => {
  const assignmentId = Number(req.params.assignmentId);
  const mode = req.body?.mode === 'admin' ? 'admin' : 'participant';

  const assignment = db
    .prepare(
      `SELECT ca.id, ca.group_id, ca.giver_id, ca.receiver_id, g.status AS group_status
       FROM circle_assignments ca
       JOIN groups g ON g.id = ca.group_id
       WHERE ca.id = ?`
    )
    .get(assignmentId);

  if (!assignment || assignment.group_status !== 'published') {
    return res.status(404).json({ error: 'المحادثة غير موجودة أو لم يتم نشر السيركل بعد' });
  }

  if (mode === 'admin') {
    if (req.user.role !== 'admin' && req.user.role !== 'chat_mod') {
      return res.status(403).json({ error: 'صلاحية الأدمن أو مسؤول الشات مطلوبة' });
    }
    if (isUserInGroup(req.user.id, assignment.group_id)) {
      return res.status(403).json({
        error: 'لحماية سرية هديتك، لا يمكنك الوصول لمحادثات المجموعة التي تشارك فيها كـ Santa Claus',
      });
    }
  } else if (req.user.id !== assignment.giver_id && req.user.id !== assignment.receiver_id) {
    return res.status(403).json({ error: 'غير مصرح لك بالوصول لهذه المحادثة' });
  }

  const maxId = Number(
    db.prepare('SELECT COALESCE(MAX(id), 0) AS max_id FROM messages WHERE assignment_id = ?').get(assignmentId)
      ?.max_id || 0
  );

  if (maxId > 0) {
    if (mode === 'admin') {
      setReadCursorUpTo('circle_staff', assignmentId, 0, maxId);
      broadcastEventToUsers(
        new Set([assignment.giver_id, assignment.receiver_id, ...getStaffUserIds()]),
        'read_receipt',
        { type: 'circle_staff', assignmentId, lastReadMessageId: maxId }
      );
    } else {
      setReadCursorUpTo('circle_participant', assignmentId, req.user.id, maxId);
      broadcastEventToUsers(
        new Set([assignment.giver_id, assignment.receiver_id, ...getStaffUserIds()]),
        'read_receipt',
        { type: 'circle_participant', assignmentId, readerId: req.user.id, lastReadMessageId: maxId }
      );
    }
  }

  res.json({ ok: true, lastReadMessageId: maxId });
});

router.post('/chat/threads/:assignmentId/messages', requireAuth, requireApproved, (req, res) => {
  const assignmentId = Number(req.params.assignmentId);
  const { body, mode } = req.body || {};
  const cleanBody = String(body || '').trim();

  if (!cleanBody) {
    return res.status(400).json({ error: 'الرسالة لا يمكن أن تكون فارغة' });
  }
  if (cleanBody.length > 2000) {
    return res.status(400).json({ error: 'الرسالة طويلة جداً (الحد الأقصى 2000 حرف)' });
  }

  const assignment = db
    .prepare(
      `SELECT ca.id, ca.group_id, ca.giver_id, ca.receiver_id, g.status AS group_status,
              gu.name AS giver_name, ru.name AS receiver_name
       FROM circle_assignments ca
       JOIN groups g ON g.id = ca.group_id
       JOIN users gu ON gu.id = ca.giver_id
       JOIN users ru ON ru.id = ca.receiver_id
       WHERE ca.id = ?`
    )
    .get(assignmentId);

  if (!assignment || assignment.group_status !== 'published') {
    return res.status(404).json({ error: 'المحادثة غير موجودة أو لم يتم نشر السيركل بعد' });
  }

  let senderRole = '';
  const viewMode = mode === 'admin' ? 'admin' : 'participant';

  if (viewMode === 'admin') {
    if (req.user.role !== 'admin' && req.user.role !== 'chat_mod') {
      return res.status(403).json({ error: 'صلاحية الأدمن أو مسؤول الشات مطلوبة للإرسال باسم Santa Claus' });
    }
    if (isUserInGroup(req.user.id, assignment.group_id)) {
      return res.status(403).json({
        error: 'لحماية سرية هديتك، لا يمكنك المشاركة كـ Santa Claus في المجموعة التي تشارك فيها',
      });
    }
    senderRole = 'santa_claus';
  } else if (req.user.id === assignment.giver_id) {
    senderRole = 'giver';
  } else if (req.user.id === assignment.receiver_id) {
    senderRole = 'receiver';
  } else {
    return res.status(403).json({ error: 'غير مصرح لك بالإرسال في هذه المحادثة' });
  }

  const result = db
    .prepare('INSERT INTO messages (assignment_id, sender_user_id, sender_role, body) VALUES (?, ?, ?, ?)')
    .run(assignmentId, req.user.id, senderRole, cleanBody);

  const inserted = db.prepare('SELECT * FROM messages WHERE id = ?').get(result.lastInsertRowid);
  if (viewMode === 'admin') {
    setReadCursorUpTo('circle_staff', assignmentId, 0, result.lastInsertRowid);
  } else {
    setReadCursorUpTo('circle_participant', assignmentId, req.user.id, result.lastInsertRowid);
  }
  const [projected] = projectMessages([inserted], req.user.id, assignment, viewMode, true);

  broadcastAssignmentMessage(assignmentId);

  // Send Web Push notification while strictly preserving Secret Santa anonymity
  const preview = cleanBody.length > 90 ? `${cleanBody.slice(0, 90)}...` : cleanBody;
  const chatUrl = `/?open=chat&thread=${assignmentId}`;
  if (senderRole === 'giver') {
    sendPushToUsers([assignment.receiver_id], {
      title: '🎁 رسالة جديدة من Secret Santa',
      body: preview,
      url: chatUrl,
    }).catch(() => {});
  } else if (senderRole === 'receiver') {
    sendPushToUsers([assignment.giver_id], {
      title: `💬 رسالة جديدة من ${assignment.receiver_name}`,
      body: preview,
      url: chatUrl,
    }).catch(() => {});
  } else if (senderRole === 'santa_claus') {
    const recipients = [assignment.giver_id, assignment.receiver_id].filter((id) => id !== req.user.id);
    sendPushToUsers(recipients, {
      title: '🎅 رسالة من Santa Claus',
      body: preview,
      url: chatUrl,
    }).catch(() => {});
  }

  res.status(201).json({ message: projected });
});

// ---------------------------------------------------------------------------
// Pre-Approval Direct Messages (Admin <-> Registered / Pending User)
// ---------------------------------------------------------------------------
function formatPreApprovalMessages(rows, viewerType, targetUserName) {
  return rows.map((m) => {
    const isAdminMsg = m.sender_role === 'admin';
    return {
      id: m.id,
      user_id: m.user_id,
      sender_role: m.sender_role,
      display_sender_name: isAdminMsg
        ? 'إدارة Secret Santa 🎅'
        : viewerType === 'user'
        ? 'أنت'
        : targetUserName,
      is_mine: viewerType === 'admin' ? isAdminMsg : !isAdminMsg,
      body: m.body,
      created_at: m.created_at,
    };
  });
}

function broadcastPreApprovalMessage(targetUserId) {
  const admins = db
    .prepare("SELECT id FROM users WHERE role = 'admin' AND status = 'approved'")
    .all();
  const targets = new Set([Number(targetUserId), ...admins.map((a) => a.id)]);
  broadcastEventToUsers(targets, 'pre_approval_message', { userId: Number(targetUserId) });
}

router.get('/my/admin-messages', requireAuth, (req, res) => {
  const rows = db
    .prepare(
      `SELECT pm.*, su.name AS sender_name
       FROM pre_approval_messages pm
       JOIN users su ON su.id = pm.sender_user_id
       WHERE pm.user_id = ?
       ORDER BY pm.id ASC`
    )
    .all(req.user.id);

  const maxId = rows.length > 0 ? rows[rows.length - 1].id : 0;
  if (req.query.markRead === '1' && maxId > 0) {
    setReadCursorUpTo('dm_member', req.user.id, 0, maxId);
    broadcastEventToUsers(
      new Set([req.user.id, ...getAdminUserIds()]),
      'read_receipt',
      { type: 'dm_member', userId: req.user.id, lastReadMessageId: maxId }
    );
  }

  const memberLastReadId = getReadCursor('dm_member', req.user.id, 0);
  const staffLastReadId = getReadCursor('dm_staff', req.user.id, 0);
  const unreadCount = rows.filter((m) => m.sender_role === 'admin' && m.id > memberLastReadId).length;

  res.json({
    messages: formatPreApprovalMessages(rows, 'user', req.user.name),
    unreadCount,
    memberLastReadId,
    staffLastReadId,
  });
});

router.post('/my/admin-messages/read', requireAuth, (req, res) => {
  const maxId = Number(
    db
      .prepare('SELECT COALESCE(MAX(id), 0) AS max_id FROM pre_approval_messages WHERE user_id = ?')
      .get(req.user.id)?.max_id || 0
  );
  if (maxId > 0) {
    setReadCursorUpTo('dm_member', req.user.id, 0, maxId);
    broadcastEventToUsers(
      new Set([req.user.id, ...getAdminUserIds()]),
      'read_receipt',
      { type: 'dm_member', userId: req.user.id, lastReadMessageId: maxId }
    );
  }
  res.json({ ok: true, lastReadMessageId: maxId });
});

router.post('/my/admin-messages', requireAuth, (req, res) => {
  const cleanBody = String(req.body?.body || '').trim();
  if (!cleanBody) {
    return res.status(400).json({ error: 'الرسالة لا يمكن أن تكون فارغة' });
  }
  if (cleanBody.length > 2000) {
    return res.status(400).json({ error: 'الرسالة طويلة جداً (الحد الأقصى 2000 حرف)' });
  }

  const ins = db
    .prepare(
      "INSERT INTO pre_approval_messages (user_id, sender_user_id, sender_role, body) VALUES (?, ?, 'user', ?)"
    )
    .run(req.user.id, req.user.id, cleanBody);
  setReadCursorUpTo('dm_member', req.user.id, 0, ins.lastInsertRowid);

  const inserted = db
    .prepare(
      `SELECT pm.*, su.name AS sender_name
       FROM pre_approval_messages pm
       JOIN users su ON su.id = pm.sender_user_id
       WHERE pm.id = ?`
    )
    .get(ins.lastInsertRowid);

  broadcastPreApprovalMessage(req.user.id);

  const adminIds = db
    .prepare("SELECT id FROM users WHERE role = 'admin' AND status = 'approved'")
    .all()
    .map((r) => r.id);
  const preview = cleanBody.length > 90 ? `${cleanBody.slice(0, 90)}...` : cleanBody;
  sendPushToUsers(adminIds, {
    title: `💬 رسالة من ${req.user.name}`,
    body: preview,
    url: `/?open=admin_dm&userId=${req.user.id}`,
  }).catch(() => {});

  const [formatted] = formatPreApprovalMessages([inserted], 'user', req.user.name);
  res.status(201).json({ message: formatted });
});

// ---------------------------------------------------------------------------
// Admin APIs
// ---------------------------------------------------------------------------
router.get('/admin/users', requireAuth, requireAdmin, (req, res) => {
  const rows = db
    .prepare(
      `SELECT u.*,
              (SELECT COUNT(*) FROM pre_approval_messages pm WHERE pm.user_id = u.id) AS pre_message_count,
              (SELECT COUNT(*) FROM pre_approval_messages pm WHERE pm.user_id = u.id AND pm.sender_role = 'admin') AS admin_sent_count,
              COALESCE((SELECT last_read_message_id FROM chat_read_cursors c WHERE c.scope = 'dm_staff' AND c.thread_id = u.id AND c.viewer_id = 0), 0) AS staff_last_read_id,
              COALESCE((SELECT last_read_message_id FROM chat_read_cursors c WHERE c.scope = 'dm_member' AND c.thread_id = u.id AND c.viewer_id = 0), 0) AS member_last_read_id
       FROM users u
       ORDER BY CASE u.status WHEN 'pending' THEN 0 WHEN 'approved' THEN 1 ELSE 2 END, u.id DESC`
    )
    .all();

  const unreadFromUserStmt = db.prepare(
    "SELECT COUNT(*) AS cnt FROM pre_approval_messages WHERE user_id = ? AND sender_role = 'user' AND id > ?"
  );
  const unreadByUserStmt = db.prepare(
    "SELECT COUNT(*) AS cnt FROM pre_approval_messages WHERE user_id = ? AND sender_role = 'admin' AND id > ?"
  );

  res.json({
    registrationOpen: isRegistrationOpen(),
    users: rows.map((r) => {
      const staffCursor = Number(r.staff_last_read_id || 0);
      const memberCursor = Number(r.member_last_read_id || 0);
      const unreadFromUser = Number(unreadFromUserStmt.get(r.id, staffCursor)?.cnt || 0);
      const unreadByUser = Number(unreadByUserStmt.get(r.id, memberCursor)?.cnt || 0);
      return {
        ...formatUser(r),
        pre_message_count: Number(r.pre_message_count || 0),
        admin_sent_count: Number(r.admin_sent_count || 0),
        unread_from_user: unreadFromUser,
        unread_by_user: unreadByUser,
      };
    }),
  });
});

router.post('/admin/settings/registration', requireAuth, requireAdmin, (req, res) => {
  const open = Boolean(req.body?.open);
  db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('registration_open', ?)").run(
    open ? '1' : '0'
  );
  res.json({ ok: true, registrationOpen: open });
});

router.get('/admin/users/:id/messages', requireAuth, requireAdmin, (req, res) => {
  const targetId = Number(req.params.id);
  const targetUser = db.prepare('SELECT * FROM users WHERE id = ?').get(targetId);
  if (!targetUser) return res.status(404).json({ error: 'المستخدم غير موجود' });

  const rows = db
    .prepare(
      `SELECT pm.*, su.name AS sender_name
       FROM pre_approval_messages pm
       JOIN users su ON su.id = pm.sender_user_id
       WHERE pm.user_id = ?
       ORDER BY pm.id ASC`
    )
    .all(targetId);

  const maxId = rows.length > 0 ? rows[rows.length - 1].id : 0;
  if (req.query.markRead === '1' && maxId > 0) {
    setReadCursorUpTo('dm_staff', targetId, 0, maxId);
    broadcastEventToUsers(
      new Set([targetId, ...getAdminUserIds()]),
      'read_receipt',
      { type: 'dm_staff', userId: targetId, lastReadMessageId: maxId }
    );
  }

  const staffLastReadId = getReadCursor('dm_staff', targetId, 0);
  const memberLastReadId = getReadCursor('dm_member', targetId, 0);

  res.json({
    user: formatUser(targetUser),
    messages: formatPreApprovalMessages(rows, 'admin', targetUser.name),
    staffLastReadId,
    memberLastReadId,
  });
});

router.post('/admin/users/:id/messages/read', requireAuth, requireAdmin, (req, res) => {
  const targetId = Number(req.params.id);
  const targetUser = db.prepare('SELECT id FROM users WHERE id = ?').get(targetId);
  if (!targetUser) return res.status(404).json({ error: 'المستخدم غير موجود' });

  const maxId = Number(
    db
      .prepare('SELECT COALESCE(MAX(id), 0) AS max_id FROM pre_approval_messages WHERE user_id = ?')
      .get(targetId)?.max_id || 0
  );
  if (maxId > 0) {
    setReadCursorUpTo('dm_staff', targetId, 0, maxId);
    broadcastEventToUsers(
      new Set([targetId, ...getAdminUserIds()]),
      'read_receipt',
      { type: 'dm_staff', userId: targetId, lastReadMessageId: maxId }
    );
  }

  res.json({ ok: true, lastReadMessageId: maxId });
});

router.post('/admin/users/:id/messages', requireAuth, requireAdmin, (req, res) => {
  const targetId = Number(req.params.id);
  const targetUser = db.prepare('SELECT * FROM users WHERE id = ?').get(targetId);
  if (!targetUser) return res.status(404).json({ error: 'المستخدم غير موجود' });

  const cleanBody = String(req.body?.body || '').trim();
  if (!cleanBody) {
    return res.status(400).json({ error: 'الرسالة لا يمكن أن تكون فارغة' });
  }
  if (cleanBody.length > 2000) {
    return res.status(400).json({ error: 'الرسالة طويلة جداً (الحد الأقصى 2000 حرف)' });
  }

  const ins = db
    .prepare(
      "INSERT INTO pre_approval_messages (user_id, sender_user_id, sender_role, body) VALUES (?, ?, 'admin', ?)"
    )
    .run(targetId, req.user.id, cleanBody);
  setReadCursorUpTo('dm_staff', targetId, 0, ins.lastInsertRowid);

  const inserted = db
    .prepare(
      `SELECT pm.*, su.name AS sender_name
       FROM pre_approval_messages pm
       JOIN users su ON su.id = pm.sender_user_id
       WHERE pm.id = ?`
    )
    .get(ins.lastInsertRowid);

  broadcastPreApprovalMessage(targetId);

  const preview = cleanBody.length > 90 ? `${cleanBody.slice(0, 90)}...` : cleanBody;
  sendPushToUsers([targetId], {
    title: '📩 رسالة من إدارة Secret Santa',
    body: preview,
    url: '/?open=pending_chat',
  }).catch(() => {});

  const [formatted] = formatPreApprovalMessages([inserted], 'admin', targetUser.name);
  res.status(201).json({ message: formatted });
});

router.delete('/admin/users/:id/messages', requireAuth, requireAdmin, (req, res) => {
  const targetId = Number(req.params.id);
  const targetUser = db.prepare('SELECT id FROM users WHERE id = ?').get(targetId);
  if (!targetUser) return res.status(404).json({ error: 'المستخدم غير موجود' });

  const result = db.prepare('DELETE FROM pre_approval_messages WHERE user_id = ?').run(targetId);
  db.prepare(
    "DELETE FROM chat_read_cursors WHERE scope IN ('dm_staff', 'dm_member') AND thread_id = ?"
  ).run(targetId);
  broadcastPreApprovalMessage(targetId);
  res.json({ ok: true, deletedCount: Number(result.changes || 0) });
});

router.post('/admin/users/:id/approve', requireAuth, requireAdmin, (req, res) => {
  const targetId = Number(req.params.id);
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(targetId);
  if (!user) return res.status(404).json({ error: 'المستخدم غير موجود' });

  db.prepare("UPDATE users SET status = 'approved' WHERE id = ?").run(targetId);
  const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(targetId);

  broadcastEventToUsers([targetId], 'user_approved', { userId: targetId });

  sendPushToUsers([targetId], {
    title: '✅ تمت الموافقة على حسابك!',
    body: 'أهلاً بك في Secret Santa — شباب شبين الكوم 🎄 افتح التطبيق لمتابعة مجموعتك.',
    url: '/?open=matches',
  }).catch(() => {});

  res.json({ user: formatUser(updated) });
});

router.post('/admin/users/:id/reject', requireAuth, requireAdmin, (req, res) => {
  const targetId = Number(req.params.id);
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(targetId);
  if (!user) return res.status(404).json({ error: 'المستخدم غير موجود' });
  if (user.is_super_admin) {
    return res.status(400).json({ error: 'لا يمكن رفض حساب الأدمن الرئيسي' });
  }

  db.prepare("UPDATE users SET status = 'rejected', role = 'member' WHERE id = ?").run(targetId);
  const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(targetId);
  res.json({ user: formatUser(updated) });
});

router.post('/admin/users/:id/role', requireAuth, requireAdmin, (req, res) => {
  const targetId = Number(req.params.id);
  const { role } = req.body || {};
  if (role !== 'admin' && role !== 'chat_mod' && role !== 'member') {
    return res.status(400).json({ error: 'الدور غير صحيح' });
  }

  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(targetId);
  if (!user) return res.status(404).json({ error: 'المستخدم غير موجود' });
  if (user.status !== 'approved' && role !== 'member') {
    return res.status(400).json({ error: 'يجب الموافقة على الحساب أولاً قبل منحه صلاحية إشراف' });
  }
  if (user.is_super_admin && role !== 'admin' && !req.user.is_super_admin) {
    return res.status(403).json({ error: 'لا يمكن سحب صلاحية الأدمن الرئيسي' });
  }
  if (role !== 'admin' && user.role === 'admin') {
    const adminCount = db
      .prepare("SELECT COUNT(*) AS cnt FROM users WHERE role = 'admin' AND status = 'approved'")
      .get().cnt;
    if (adminCount <= 1) {
      return res.status(400).json({ error: 'يجب وجود أدمن واحد على الأقل في النظام' });
    }
  }

  db.prepare('UPDATE users SET role = ? WHERE id = ?').run(role, targetId);
  const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(targetId);
  res.json({ user: formatUser(updated) });
});

router.post('/admin/users/:id/password', requireAuth, requireAdmin, (req, res) => {
  const targetId = Number(req.params.id);
  const { new_password } = req.body || {};
  const cleanPassword = String(new_password || '');

  if (cleanPassword.length < 4) {
    return res.status(400).json({ error: 'كلمة المرور الجديدة يجب أن تكون 4 أحرف أو أرقام على الأقل' });
  }

  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(targetId);
  if (!user) return res.status(404).json({ error: 'المستخدم غير موجود' });
  if (user.is_super_admin && !req.user.is_super_admin) {
    return res.status(403).json({ error: 'لا يمكن تغيير كلمة مرور الأدمن الرئيسي' });
  }

  db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(
    hashPassword(cleanPassword),
    targetId
  );
  if (targetId !== req.user.id) {
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(targetId);
  }

  res.json({ ok: true, message: `تم تغيير كلمة المرور للمستخدم ${user.name} بنجاح` });
});

function getUserDeletePreview(targetId) {
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(targetId);
  if (!user) return null;

  const memberships = db
    .prepare(
      `SELECT g.id AS group_id, g.name AS group_name, g.status AS group_status,
              (SELECT COUNT(*) FROM group_members gm2 WHERE gm2.group_id = g.id) AS member_count
       FROM group_members gm
       JOIN groups g ON g.id = gm.group_id
       WHERE gm.user_id = ?
       ORDER BY g.id DESC`
    )
    .all(targetId);

  const circleImpacts = [];
  for (const m of memberships) {
    const circleRows = db
      .prepare(
        `SELECT ca.id, ca.position, ca.giver_id, ca.receiver_id,
                gu.name AS giver_name, ru.name AS receiver_name
         FROM circle_assignments ca
         JOIN users gu ON gu.id = ca.giver_id
         JOIN users ru ON ru.id = ca.receiver_id
         WHERE ca.group_id = ?
         ORDER BY ca.position ASC`
      )
      .all(m.group_id);

    const asGiver = circleRows.find((r) => r.giver_id === targetId);
    const asReceiver = circleRows.find((r) => r.receiver_id === targetId);
    if (!asGiver || !asReceiver) continue;

    if (circleRows.length <= 2) {
      circleImpacts.push({
        groupId: m.group_id,
        groupName: m.group_name,
        groupStatus: m.group_status,
        type: 'dissolve',
        prevGiver: { id: asReceiver.giver_id, name: asReceiver.giver_name },
        nextReceiver: { id: asGiver.receiver_id, name: asGiver.receiver_name },
        remainingCount: circleRows.length - 1,
      });
    } else {
      circleImpacts.push({
        groupId: m.group_id,
        groupName: m.group_name,
        groupStatus: m.group_status,
        type: 'reassign',
        prevGiver: { id: asReceiver.giver_id, name: asReceiver.giver_name },
        nextReceiver: { id: asGiver.receiver_id, name: asGiver.receiver_name },
        remainingCount: circleRows.length - 1,
      });
    }
  }

  return {
    user: formatUser(user),
    inGroup: memberships.length > 0,
    memberships,
    inCircle: circleImpacts.length > 0,
    circleImpacts,
  };
}

router.get('/admin/users/:id/delete-preview', requireAuth, requireAdmin, (req, res) => {
  const targetId = Number(req.params.id);
  const preview = getUserDeletePreview(targetId);
  if (!preview) return res.status(404).json({ error: 'المستخدم غير موجود' });
  res.json(preview);
});

router.delete('/admin/users/:id', requireAuth, requireAdmin, (req, res) => {
  const targetId = Number(req.params.id);
  if (targetId === req.user.id) {
    return res.status(400).json({ error: 'لا يمكنك حذف حسابك الحالي' });
  }
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(targetId);
  if (!user) return res.status(404).json({ error: 'المستخدم غير موجود' });
  if (user.is_super_admin) {
    return res.status(400).json({ error: 'لا يمكن حذف الأدمن الرئيسي' });
  }

  const preview = getUserDeletePreview(targetId);
  const notificationsToSend = [];

  db.exec('BEGIN');
  try {
    for (const impact of preview.circleImpacts) {
      if (impact.type === 'dissolve') {
        db.prepare('DELETE FROM circle_assignments WHERE group_id = ?').run(impact.groupId);
        db.prepare("UPDATE groups SET status = 'draft', published_at = NULL WHERE id = ?").run(
          impact.groupId
        );
      } else {
        const asReceiver = db
          .prepare('SELECT id, position FROM circle_assignments WHERE group_id = ? AND receiver_id = ?')
          .get(impact.groupId, targetId);
        const asGiver = db
          .prepare('SELECT id FROM circle_assignments WHERE group_id = ? AND giver_id = ?')
          .get(impact.groupId, targetId);

        if (asReceiver && asGiver) {
          const insertPos = asReceiver.position;
          db.prepare('DELETE FROM circle_assignments WHERE id IN (?, ?)').run(
            asReceiver.id,
            asGiver.id
          );
          db.prepare(
            'INSERT INTO circle_assignments (group_id, position, giver_id, receiver_id) VALUES (?, ?, ?, ?)'
          ).run(impact.groupId, insertPos, impact.prevGiver.id, impact.nextReceiver.id);

          const remaining = db
            .prepare('SELECT id FROM circle_assignments WHERE group_id = ? ORDER BY position ASC, id ASC')
            .all(impact.groupId);
          const updatePos = db.prepare('UPDATE circle_assignments SET position = ? WHERE id = ?');
          remaining.forEach((row, idx) => updatePos.run(idx, row.id));

          if (impact.groupStatus === 'published') {
            notificationsToSend.push({
              userId: impact.prevGiver.id,
              groupName: impact.groupName,
              nextReceiverName: impact.nextReceiver.name,
            });
          }
        }
      }
    }

    db.prepare('DELETE FROM users WHERE id = ?').run(targetId);
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    return res.status(500).json({ error: err.message });
  }

  for (const n of notificationsToSend) {
    sendPushToUsers([n.userId], {
      title: '🔄 تحديث في السيركل الخاص بك',
      body: `الشخص الذي ستشتري له الهدية الآن هو: ${n.nextReceiverName} 🎁`,
      url: '/',
    }).catch(() => {});
  }

  res.json({ ok: true, deletedUser: preview.user, circleImpacts: preview.circleImpacts });
});

// Groups & Circles
function hydrateGroup(group) {
  const members = db
    .prepare(
      `SELECT u.id, u.name, u.phone, u.gender, u.birth_date, u.role, u.status
       FROM group_members gm
       JOIN users u ON u.id = gm.user_id
       WHERE gm.group_id = ?
       ORDER BY u.name ASC`
    )
    .all(group.id);

  const circle = getGroupCircle(group.id);
  const backups = listCircleBackups(group.id);
  return {
    ...group,
    members,
    circle,
    backups,
  };
}

router.get('/admin/groups', requireAuth, requireAdmin, (req, res) => {
  const groups = db.prepare('SELECT * FROM groups ORDER BY id DESC').all();
  res.json({ groups: groups.map(hydrateGroup) });
});

function ensureUniqueGroupMembership(memberIds, excludeGroupId = null) {
  if (!Array.isArray(memberIds) || memberIds.length === 0) return;
  const checkStmt = excludeGroupId
    ? db.prepare(
        `SELECT u.name AS user_name, g.name AS group_name
         FROM group_members gm
         JOIN users u ON u.id = gm.user_id
         JOIN groups g ON g.id = gm.group_id
         WHERE gm.user_id = ? AND gm.group_id != ?
         LIMIT 1`
      )
    : db.prepare(
        `SELECT u.name AS user_name, g.name AS group_name
         FROM group_members gm
         JOIN users u ON u.id = gm.user_id
         JOIN groups g ON g.id = gm.group_id
         WHERE gm.user_id = ?
         LIMIT 1`
      );

  for (const uid of memberIds) {
    const conflict = excludeGroupId
      ? checkStmt.get(Number(uid), Number(excludeGroupId))
      : checkStmt.get(Number(uid));
    if (conflict) {
      throw new Error(
        `العضو "${conflict.user_name}" مشترك بالفعل في مجموعة "${conflict.group_name}" — لا يمكن إدخال شخص في أكثر من سيركل`
      );
    }
  }
}

router.post('/admin/groups', requireAuth, requireAdmin, (req, res) => {
  const { name, description, budget, event_date, memberIds } = req.body || {};
  const cleanName = String(name || '').trim();
  if (cleanName.length < 2) {
    return res.status(400).json({ error: 'برجاء إدخال اسم المجموعة' });
  }

  try {
    ensureUniqueGroupMembership(memberIds, null);
  } catch (err) {
    return res.status(400).json({ error: err.message });
  }

  db.exec('BEGIN');
  let groupId;
  try {
    const result = db
      .prepare(
        'INSERT INTO groups (name, description, budget, event_date, created_by) VALUES (?, ?, ?, ?, ?)'
      )
      .run(
        cleanName,
        String(description || '').trim(),
        String(budget || '').trim(),
        String(event_date || '').trim(),
        req.user.id
      );
    groupId = result.lastInsertRowid;

    if (Array.isArray(memberIds) && memberIds.length > 0) {
      const insertMember = db.prepare(
        'INSERT OR IGNORE INTO group_members (group_id, user_id) VALUES (?, ?)'
      );
      const checkApproved = db.prepare("SELECT id FROM users WHERE id = ? AND status = 'approved'");
      for (const uid of memberIds) {
        if (checkApproved.get(Number(uid))) {
          insertMember.run(groupId, Number(uid));
        }
      }
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    return res.status(500).json({ error: err.message });
  }

  const group = db.prepare('SELECT * FROM groups WHERE id = ?').get(groupId);
  res.status(201).json({ group: hydrateGroup(group) });
});

router.put('/admin/groups/:id', requireAuth, requireAdmin, (req, res) => {
  const groupId = Number(req.params.id);
  const group = db.prepare('SELECT * FROM groups WHERE id = ?').get(groupId);
  if (!group) return res.status(404).json({ error: 'المجموعة غير موجودة' });

  const { name, description, budget, event_date, memberIds } = req.body || {};

  db.exec('BEGIN');
  try {
    db.prepare(
      'UPDATE groups SET name = ?, description = ?, budget = ?, event_date = ? WHERE id = ?'
    ).run(
      typeof name === 'string' && name.trim() ? name.trim() : group.name,
      typeof description === 'string' ? description.trim() : group.description,
      typeof budget === 'string' ? budget.trim() : group.budget,
      typeof event_date === 'string' ? event_date.trim() : group.event_date,
      groupId
    );

    if (Array.isArray(memberIds)) {
      if (group.status === 'published') {
        throw new Error('لا يمكن تغيير أعضاء مجموعة منشورة؛ قم بإلغاء النشر أولاً');
      }
      ensureUniqueGroupMembership(memberIds, groupId);

      const currentMemberIds = db
        .prepare('SELECT user_id FROM group_members WHERE group_id = ?')
        .all(groupId)
        .map((r) => Number(r.user_id));

      const checkApproved = db.prepare("SELECT id FROM users WHERE id = ? AND status = 'approved'");
      const validOrderedIds = [];
      const seenIds = new Set();
      for (const uid of memberIds) {
        const numId = Number(uid);
        if (!numId || seenIds.has(numId)) continue;
        if (checkApproved.get(numId)) {
          seenIds.add(numId);
          validOrderedIds.push(numId);
        }
      }

      const membersChanged =
        currentMemberIds.length !== validOrderedIds.length ||
        currentMemberIds.some((id) => !seenIds.has(id));

      const existingCircle = getGroupCircle(groupId);
      if (membersChanged && existingCircle.length >= 2) {
        createCircleBackup(groupId, 'نسخة تلقائية قبل تعديل الأعضاء', req.user.id);
      }

      db.prepare('DELETE FROM group_members WHERE group_id = ?').run(groupId);
      const insertMember = db.prepare(
        'INSERT OR IGNORE INTO group_members (group_id, user_id) VALUES (?, ?)'
      );
      for (const numId of validOrderedIds) {
        insertMember.run(groupId, numId);
      }

      if (existingCircle.length >= 2) {
        syncCircleOrderOnMemberUpdate(groupId, validOrderedIds);
      }
    }

    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    return res.status(400).json({ error: err.message });
  }

  const updated = db.prepare('SELECT * FROM groups WHERE id = ?').get(groupId);
  res.json({ group: hydrateGroup(updated) });
});

router.delete('/admin/groups/:id', requireAuth, requireAdmin, (req, res) => {
  const groupId = Number(req.params.id);
  const group = db.prepare('SELECT id FROM groups WHERE id = ?').get(groupId);
  if (!group) return res.status(404).json({ error: 'المجموعة غير موجودة' });
  db.prepare('DELETE FROM groups WHERE id = ?').run(groupId);
  res.json({ ok: true });
});

router.post('/admin/groups/:id/circle/generate', requireAuth, requireAdmin, (req, res) => {
  const groupId = Number(req.params.id);
  const group = db.prepare('SELECT * FROM groups WHERE id = ?').get(groupId);
  if (!group) return res.status(404).json({ error: 'المجموعة غير موجودة' });
  if (group.status === 'published') {
    return res.status(400).json({ error: 'المجموعة منشورة بالفعل؛ قم بإلغاء النشر أولاً لإعادة عمل السيركل' });
  }

  try {
    if (getGroupCircle(groupId).length >= 2) {
      createCircleBackup(groupId, 'نسخة تلقائية قبل إعادة التوزيع العشوائي', req.user.id);
    }
    generateCircle(groupId);
    const updated = db.prepare('SELECT * FROM groups WHERE id = ?').get(groupId);
    res.json({ group: hydrateGroup(updated) });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// Circle Backups & Restore
router.post('/admin/groups/:id/circle/backups', requireAuth, requireAdmin, (req, res) => {
  const groupId = Number(req.params.id);
  const group = db.prepare('SELECT * FROM groups WHERE id = ?').get(groupId);
  if (!group) return res.status(404).json({ error: 'المجموعة غير موجودة' });

  const { label } = req.body || {};
  try {
    const backup = createCircleBackup(groupId, label, req.user.id);
    const updated = db.prepare('SELECT * FROM groups WHERE id = ?').get(groupId);
    res.status(201).json({ backup, group: hydrateGroup(updated) });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.post('/admin/groups/:id/circle/backups/:backupId/restore', requireAuth, requireAdmin, (req, res) => {
  const groupId = Number(req.params.id);
  const backupId = Number(req.params.backupId);
  try {
    const { skippedUsers } = restoreCircleBackup(groupId, backupId, req.user.id);
    const updated = db.prepare('SELECT * FROM groups WHERE id = ?').get(groupId);
    res.json({ group: hydrateGroup(updated), skippedUsers });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.delete('/admin/groups/:id/circle/backups/:backupId', requireAuth, requireAdmin, (req, res) => {
  const groupId = Number(req.params.id);
  const backupId = Number(req.params.backupId);
  const group = db.prepare('SELECT * FROM groups WHERE id = ?').get(groupId);
  if (!group) return res.status(404).json({ error: 'المجموعة غير موجودة' });

  deleteCircleBackup(groupId, backupId);
  const updated = db.prepare('SELECT * FROM groups WHERE id = ?').get(groupId);
  res.json({ ok: true, group: hydrateGroup(updated) });
});

function normalizeArabicText(str) {
  return String(str || '')
    .toLowerCase()
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/[\u064B-\u065F\u0670]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه');
}

function cellToString(cell) {
  const v = cell?.value;
  if (v === null || v === undefined) return '';
  if (typeof v === 'object') {
    if (v.result !== undefined) return String(v.result ?? '').trim();
    if (Array.isArray(v.richText)) return v.richText.map((r) => r.text || '').join('').trim();
    if (v.text !== undefined) return String(v.text || '').trim();
  }
  return String(v).trim();
}

function parseCsvRows(text) {
  const clean = String(text || '').replace(/^\uFEFF/, '');
  const lines = clean.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length === 0) return [];
  const firstLine = lines[0];
  const delim = firstLine.includes(';') && !firstLine.includes(',') ? ';' : ',';
  return lines.map((line) => {
    const cells = [];
    let cur = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        if (inQuotes && line[i + 1] === '"') {
          cur += '"';
          i++;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (ch === delim && !inQuotes) {
        cells.push(cur.trim());
        cur = '';
      } else {
        cur += ch;
      }
    }
    cells.push(cur.trim());
    return cells;
  });
}

// Excel Export: each row gives to the next row, last row gives to first row
router.get('/admin/groups/:id/circle/export', requireAuth, requireAdmin, async (req, res) => {
  const groupId = Number(req.params.id);
  const group = db.prepare('SELECT * FROM groups WHERE id = ?').get(groupId);
  if (!group) return res.status(404).json({ error: 'المجموعة غير موجودة' });

  const circle = getGroupCircle(groupId);
  if (circle.length === 0) {
    return res.status(400).json({ error: 'لا يوجد سيركل لهذه المجموعة بعد للتصدير' });
  }

  try {
    const workbook = new ExcelJS.Workbook();
    workbook.creator = 'Secret Santa — شباب شبين الكوم';
    workbook.created = new Date();

    const sheet = workbook.addWorksheet('السيركل', {
      views: [{ rightToLeft: true }],
    });

    sheet.columns = [
      { header: 'الترتيب', key: 'order', width: 10 },
      { header: 'الاسم', key: 'name', width: 28 },
      { header: 'رقم التليفون', key: 'phone', width: 18 },
      { header: 'هيجيب هدية لـ (تلقائي حسب الترتيب)', key: 'gives_to', width: 32 },
    ];

    const headerRow = sheet.getRow(1);
    headerRow.height = 26;
    headerRow.eachCell((cell) => {
      cell.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 12 };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F3A29' } };
      cell.alignment = { vertical: 'middle', horizontal: 'center' };
    });

    circle.forEach((c, idx) => {
      const next = circle[(idx + 1) % circle.length];
      const row = sheet.addRow({
        order: idx + 1,
        name: c.giver_name,
        phone: String(c.giver_phone || ''),
        gives_to: idx === circle.length - 1 ? `${next.giver_name} (أول واحد في الشيت)` : next.giver_name,
      });
      row.getCell('order').alignment = { horizontal: 'center', vertical: 'middle' };
      row.getCell('phone').numFmt = '@';
      row.getCell('phone').alignment = { horizontal: 'center', vertical: 'middle' };
      row.getCell('name').alignment = { horizontal: 'right', vertical: 'middle' };
      row.getCell('gives_to').alignment = { horizontal: 'right', vertical: 'middle' };
    });

    const guideSheet = workbook.addWorksheet('تعليمات', {
      views: [{ rightToLeft: true }],
    });
    guideSheet.columns = [{ header: 'طريقة استخدام شيت السيركل', key: 'note', width: 78 }];
    guideSheet.getRow(1).font = { bold: true, size: 13 };
    guideSheet.addRow({ note: `المجموعة: ${group.name}` });
    guideSheet.addRow({ note: '1) كل شخص في الصف يجيب هدية للشخص الموجود في الصف الذي يليه مباشرة.' });
    guideSheet.addRow({ note: '2) آخر شخص في الشيت يجيب هدية لأول شخص في الشيت.' });
    guideSheet.addRow({ note: '3) يمكنك تعديل ترتيب الصفوف أو إضافة/حذف أشخاص ثم استيراد الملف مرة أخرى، وسيتم تحديث السيركل بنفس الترتيب!' });
    guideSheet.addRow({ note: '4) عمود "هيجيب هدية لـ" للعرض فقط ويُحسب تلقائياً عند الاستيراد حسب ترتيب الصفوف.' });

    const buffer = await workbook.xlsx.writeBuffer();
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="secret-santa-circle-${groupId}.xlsx"`
    );
    res.send(Buffer.from(buffer));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Excel / CSV Import: row i gives to row i+1, last row gives to first row
router.post('/admin/groups/:id/circle/import', requireAuth, requireAdmin, async (req, res) => {
  const groupId = Number(req.params.id);
  const group = db.prepare('SELECT * FROM groups WHERE id = ?').get(groupId);
  if (!group) return res.status(404).json({ error: 'المجموعة غير موجودة' });
  if (group.status === 'published') {
    return res.status(400).json({ error: 'المجموعة منشورة بالفعل؛ قم بإلغاء النشر أولاً قبل استيراد السيركل' });
  }

  const { fileBase64, fileName } = req.body || {};
  if (!fileBase64 || typeof fileBase64 !== 'string') {
    return res.status(400).json({ error: 'يرجى اختيار ملف إكسل (.xlsx أو .csv) صحيح' });
  }

  const base64Body = fileBase64.includes(',') ? fileBase64.split(',').pop() : fileBase64;
  const buf = Buffer.from(base64Body, 'base64');
  const lowerName = String(fileName || '').toLowerCase();

  let rawRows = [];
  try {
    if (lowerName.endsWith('.csv')) {
      rawRows = parseCsvRows(buf.toString('utf8'));
    } else {
      const workbook = new ExcelJS.Workbook();
      await workbook.xlsx.load(buf);
      const sheet = workbook.worksheets[0];
      if (!sheet) {
        return res.status(400).json({ error: 'ملف الإكسل فارغ' });
      }
      sheet.eachRow({ includeEmpty: false }, (row) => {
        const vals = [];
        for (let c = 1; c <= Math.max(row.cellCount, 4); c++) {
          vals.push(cellToString(row.getCell(c)));
        }
        if (vals.some((v) => v !== '')) {
          rawRows.push(vals);
        }
      });
    }
  } catch (err) {
    return res.status(400).json({ error: `تعذر قراءة الملف: ${err.message}` });
  }

  if (rawRows.length === 0) {
    return res.status(400).json({ error: 'الشيت لا يحتوي على أي صفوف' });
  }

  // Detect headers on first row
  const firstRowNorm = rawRows[0].map((c) => normalizeArabicText(c));
  const findCol = (keywords) =>
    firstRowNorm.findIndex(
      (cell) =>
        cell &&
        !cell.includes('هيجيب') &&
        !cell.includes('gives') &&
        keywords.some((kw) => cell === kw || cell.includes(kw))
    );

  let nameCol = findCol(['الاسم', 'اسم', 'name', 'المهدي']);
  let phoneCol = findCol(['رقم التليفون', 'التليفون', 'الموبايل', 'تليفون', 'موبايل', 'phone', 'mobile']);
  const hasHeader = nameCol !== -1 || phoneCol !== -1 || firstRowNorm.includes('الترتيب');
  const dataRows = hasHeader ? rawRows.slice(1) : rawRows;

  // Build approved user lookup maps
  const approvedUsers = db
    .prepare("SELECT id, name, phone FROM users WHERE status = 'approved'")
    .all();

  const byPhone = new Map();
  const byName = new Map();
  for (const u of approvedUsers) {
    const p = normalizePhone(u.phone);
    if (p) byPhone.set(p, u);
    const nKey = normalizeArabicText(u.name);
    if (nKey) {
      if (!byName.has(nKey)) byName.set(nKey, []);
      byName.get(nKey).push(u);
    }
  }

  const orderedUserIds = [];
  const seenUserIds = new Set();

  for (let i = 0; i < dataRows.length; i++) {
    const row = dataRows[i];
    const rowNum = hasHeader ? i + 2 : i + 1;
    let rawName = nameCol >= 0 ? String(row[nameCol] || '').trim() : '';
    let rawPhone = phoneCol >= 0 ? String(row[phoneCol] || '').trim() : '';

    // Flexible fallback if sheet has no explicit name/phone headers
    if (nameCol === -1 && phoneCol === -1) {
      for (const cell of row) {
        const cleanCell = String(cell || '').trim();
        if (!cleanCell) continue;
        const digits = normalizePhone(cleanCell);
        if (!rawPhone && digits.length >= 9 && /^\+?\d[\d\s-]+$/.test(cleanCell)) {
          rawPhone = cleanCell;
        } else if (!rawName && !/^\d+$/.test(cleanCell)) {
          rawName = cleanCell;
        }
      }
    }

    if (!rawName && !rawPhone) continue;

    let matchedUser = null;
    if (rawPhone) {
      let normP = normalizePhone(rawPhone);
      matchedUser = byPhone.get(normP) || null;
      if (!matchedUser && normP.length === 10 && normP.startsWith('1')) {
        matchedUser = byPhone.get(`0${normP}`) || null;
      }
    }

    if (!matchedUser && rawName) {
      const nameCandidates = byName.get(normalizeArabicText(rawName)) || [];
      if (nameCandidates.length === 1) {
        matchedUser = nameCandidates[0];
      } else if (nameCandidates.length > 1) {
        return res.status(400).json({
          error: `يوجد أكثر من عضو بنفس الاسم "${rawName}" في الصف ${rowNum} — برجاء كتابة رقم التليفون للتمييز`,
        });
      }
    }

    if (!matchedUser) {
      return res.status(400).json({
        error: `الصف ${rowNum}: لم يتم العثور على عضو معتمد مطابق (${rawName || rawPhone})`,
      });
    }

    if (seenUserIds.has(matchedUser.id)) {
      return res.status(400).json({
        error: `الصف ${rowNum}: العضو "${matchedUser.name}" مكرر في الشيت — لا يمكن تكرار نفس الشخص`,
      });
    }

    seenUserIds.add(matchedUser.id);
    orderedUserIds.push(matchedUser.id);
  }

  if (orderedUserIds.length < 2) {
    return res.status(400).json({ error: 'يجب أن يحتوي الشيت على شخصين معتمدين على الأقل لعمل السيركل' });
  }

  try {
    ensureUniqueGroupMembership(orderedUserIds, groupId);
  } catch (err) {
    return res.status(400).json({ error: err.message });
  }

  try {
    if (getGroupCircle(groupId).length >= 2) {
      createCircleBackup(groupId, 'نسخة تلقائية قبل استيراد شيت إكسل', req.user.id);
    }

    db.exec('BEGIN');
    try {
      db.prepare('DELETE FROM group_members WHERE group_id = ?').run(groupId);
      const insertMember = db.prepare(
        'INSERT OR IGNORE INTO group_members (group_id, user_id) VALUES (?, ?)'
      );
      for (const uid of orderedUserIds) {
        insertMember.run(groupId, uid);
      }
      applyCircleRing(groupId, orderedUserIds);
      db.exec('COMMIT');
    } catch (innerErr) {
      db.exec('ROLLBACK');
      throw innerErr;
    }

    const updated = db.prepare('SELECT * FROM groups WHERE id = ?').get(groupId);
    res.json({ group: hydrateGroup(updated), importedCount: orderedUserIds.length });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.post('/admin/groups/:id/circle/swap', requireAuth, requireAdmin, (req, res) => {
  const groupId = Number(req.params.id);
  const { userIdA, userIdB, mode } = req.body || {};
  const group = db.prepare('SELECT * FROM groups WHERE id = ?').get(groupId);
  if (!group) return res.status(404).json({ error: 'المجموعة غير موجودة' });
  if (group.status === 'published') {
    return res.status(400).json({ error: 'المجموعة منشورة بالفعل؛ قم بإلغاء النشر أولاً للتبديل' });
  }

  try {
    if (mode === 'receivers') {
      swapReceivers(groupId, userIdA, userIdB);
    } else {
      swapCircleMembers(groupId, userIdA, userIdB);
    }
    const updated = db.prepare('SELECT * FROM groups WHERE id = ?').get(groupId);
    res.json({ group: hydrateGroup(updated) });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// Replace a member in an active circle (draft or published) with an unassigned approved member,
// clearing old chats on the two affected edges and sending fresh notifications.
router.post('/admin/groups/:id/circle/replace', requireAuth, requireAdmin, (req, res) => {
  const groupId = Number(req.params.id);
  const oldUserId = Number(req.body?.oldUserId);
  const newUserId = Number(req.body?.newUserId);

  const group = db.prepare('SELECT * FROM groups WHERE id = ?').get(groupId);
  if (!group) return res.status(404).json({ error: 'المجموعة غير موجودة' });

  if (!oldUserId || !newUserId || oldUserId === newUserId) {
    return res.status(400).json({ error: 'برجاء اختيار العضو المنسحب والعضو البديل بشكل صحيح' });
  }

  const oldUser = db.prepare('SELECT id, name FROM users WHERE id = ?').get(oldUserId);
  const newUser = db.prepare("SELECT id, name, status FROM users WHERE id = ? AND status = 'approved'").get(newUserId);
  if (!oldUser) return res.status(404).json({ error: 'العضو المنسحب غير موجود' });
  if (!newUser) return res.status(400).json({ error: 'العضو البديل غير موجود أو غير معتمد بعد' });

  try {
    ensureUniqueGroupMembership([newUserId], null);
  } catch (err) {
    return res.status(400).json({ error: err.message });
  }

  const asReceiver = db
    .prepare('SELECT id, giver_id, position FROM circle_assignments WHERE group_id = ? AND receiver_id = ?')
    .get(groupId, oldUserId);
  const asGiver = db
    .prepare('SELECT id, receiver_id, position FROM circle_assignments WHERE group_id = ? AND giver_id = ?')
    .get(groupId, oldUserId);

  if (!asReceiver || !asGiver) {
    return res.status(400).json({ error: 'العضو المنسحب غير موجود في السيركل الحالي لهذه المجموعة' });
  }

  createCircleBackup(groupId, `نسخة تلقائية قبل استبدال ${oldUser.name} بـ ${newUser.name}`, req.user.id);

  db.exec('BEGIN');
  try {
    db.prepare('DELETE FROM group_members WHERE group_id = ? AND user_id = ?').run(groupId, oldUserId);
    db.prepare('INSERT OR IGNORE INTO group_members (group_id, user_id) VALUES (?, ?)').run(groupId, newUserId);

    // Clear old chat history & read cursors on the two affected edges so chats start fresh
    db.prepare('DELETE FROM messages WHERE assignment_id IN (?, ?)').run(asReceiver.id, asGiver.id);
    db.prepare(
      "DELETE FROM chat_read_cursors WHERE scope IN ('circle_participant', 'circle_staff') AND thread_id IN (?, ?)"
    ).run(asReceiver.id, asGiver.id);

    db.prepare('UPDATE circle_assignments SET receiver_id = ? WHERE id = ?').run(newUserId, asReceiver.id);
    db.prepare('UPDATE circle_assignments SET giver_id = ? WHERE id = ?').run(newUserId, asGiver.id);

    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    return res.status(500).json({ error: err.message });
  }

  broadcastAssignmentMessage(asReceiver.id);
  broadcastAssignmentMessage(asGiver.id);
  broadcastEventToUsers([oldUserId, newUserId], 'user_approved', { groupId });

  if (group.status === 'published') {
    const prevGiverId = Number(asReceiver.giver_id);
    const nextReceiverId = Number(asGiver.receiver_id);

    sendPushToUsers([newUserId], {
      title: '🎄 تم إضافتك إلى Secret Santa!',
      body: 'ادخل الآن لتعرف الشخص الذي ستهديه وتبدأ الشات السري 🎁',
      url: '/?open=matches',
    }).catch(() => {});

    sendPushToUsers([prevGiverId], {
      title: '🔄 تحديث في Secret Santa',
      body: `تم تغيير الشخص الذي ستشتري له الهدية إلى: ${newUser.name} 🎁 افتح التطبيق الآن!`,
      url: '/?open=matches',
    }).catch(() => {});

    if (nextReceiverId !== prevGiverId) {
      sendPushToUsers([nextReceiverId], {
        title: '🔄 تحديث في Secret Santa',
        body: 'تم تعيين Secret Santa جديد لك! يمكنك التواصل معه في الشات السري الآن 🎁',
        url: `/?open=chat&thread=${asGiver.id}`,
      }).catch(() => {});
    }

    sendPushToUsers([oldUserId], {
      title: 'ℹ️ تم إخراجك من السيركل',
      body: 'تم تنفيذ طلب انسحابك وإخراجك من السيركل الحالي بنجاح.',
      url: '/',
    }).catch(() => {});
  }

  const updated = db.prepare('SELECT * FROM groups WHERE id = ?').get(groupId);
  res.json({ group: hydrateGroup(updated) });
});

// Remove / withdraw a member from a group/circle without deleting their user account.
router.post('/admin/groups/:id/circle/remove-member', requireAuth, requireAdmin, (req, res) => {
  const groupId = Number(req.params.id);
  const targetId = Number(req.body?.userId);

  const group = db.prepare('SELECT * FROM groups WHERE id = ?').get(groupId);
  if (!group) return res.status(404).json({ error: 'المجموعة غير موجودة' });

  const targetUser = db.prepare('SELECT id, name FROM users WHERE id = ?').get(targetId);
  if (!targetUser) return res.status(404).json({ error: 'المستخدم غير موجود' });

  const inGroup = db
    .prepare('SELECT 1 FROM group_members WHERE group_id = ? AND user_id = ?')
    .get(groupId, targetId);
  if (!inGroup) {
    return res.status(400).json({ error: 'هذا العضو غير موجود في هذه المجموعة' });
  }

  const circleRows = db
    .prepare('SELECT id, position, giver_id, receiver_id FROM circle_assignments WHERE group_id = ? ORDER BY position ASC')
    .all(groupId);

  const wasPublished = group.status === 'published';
  let dissolved = false;
  let prevGiverId = null;
  let nextReceiverId = null;
  let newAssignmentId = null;

  if (circleRows.length >= 2) {
    createCircleBackup(groupId, `نسخة تلقائية قبل إخراج ${targetUser.name}`, req.user.id);
  }

  db.exec('BEGIN');
  try {
    db.prepare('DELETE FROM group_members WHERE group_id = ? AND user_id = ?').run(groupId, targetId);

    if (circleRows.length > 0) {
      if (circleRows.length <= 2) {
        dissolved = true;
        const ids = circleRows.map((r) => r.id);
        for (const id of ids) {
          db.prepare(
            "DELETE FROM chat_read_cursors WHERE scope IN ('circle_participant', 'circle_staff') AND thread_id = ?"
          ).run(id);
        }
        db.prepare('DELETE FROM circle_assignments WHERE group_id = ?').run(groupId);
        db.prepare("UPDATE groups SET status = 'draft', published_at = NULL WHERE id = ?").run(groupId);
      } else {
        const asReceiver = circleRows.find((r) => r.receiver_id === targetId);
        const asGiver = circleRows.find((r) => r.giver_id === targetId);
        if (asReceiver && asGiver) {
          prevGiverId = Number(asReceiver.giver_id);
          nextReceiverId = Number(asGiver.receiver_id);
          const insertPos = asReceiver.position;

          db.prepare(
            "DELETE FROM chat_read_cursors WHERE scope IN ('circle_participant', 'circle_staff') AND thread_id IN (?, ?)"
          ).run(asReceiver.id, asGiver.id);
          db.prepare('DELETE FROM circle_assignments WHERE id IN (?, ?)').run(asReceiver.id, asGiver.id);

          const ins = db
            .prepare(
              'INSERT INTO circle_assignments (group_id, position, giver_id, receiver_id) VALUES (?, ?, ?, ?)'
            )
            .run(groupId, insertPos, prevGiverId, nextReceiverId);
          newAssignmentId = Number(ins.lastInsertRowid);

          const remaining = db
            .prepare('SELECT id FROM circle_assignments WHERE group_id = ? ORDER BY position ASC, id ASC')
            .all(groupId);
          const updatePos = db.prepare('UPDATE circle_assignments SET position = ? WHERE id = ?');
          remaining.forEach((row, idx) => updatePos.run(idx, row.id));
        }
      }
    }

    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    return res.status(500).json({ error: err.message });
  }

  if (newAssignmentId) {
    broadcastAssignmentMessage(newAssignmentId);
  }
  broadcastEventToUsers([targetId], 'user_approved', { groupId });

  if (wasPublished) {
    if (!dissolved && prevGiverId && nextReceiverId) {
      const nextRecUser = db.prepare('SELECT name FROM users WHERE id = ?').get(nextReceiverId);
      sendPushToUsers([prevGiverId], {
        title: '🔄 تحديث في Secret Santa',
        body: `الشخص الذي ستشتري له الهدية الآن هو: ${nextRecUser?.name || 'مشارك جديد'} 🎁`,
        url: '/?open=matches',
      }).catch(() => {});

      sendPushToUsers([nextReceiverId], {
        title: '🔄 تحديث في Secret Santa',
        body: 'تم تعيين Secret Santa جديد لك! يمكنك التواصل معه في الشات السري الآن 🎁',
        url: `/?open=chat&thread=${newAssignmentId}`,
      }).catch(() => {});
    }

    sendPushToUsers([targetId], {
      title: 'ℹ️ تم إخراجك من السيركل',
      body: 'تم إخراجك من السيركل الحالي بناءً على طلبك، ويمكنك المشاركة في أي جولة قادمة.',
      url: '/',
    }).catch(() => {});
  }

  const updated = db.prepare('SELECT * FROM groups WHERE id = ?').get(groupId);
  res.json({ group: hydrateGroup(updated), dissolved });
});

router.post('/admin/groups/:id/publish', requireAuth, requireAdmin, (req, res) => {
  const groupId = Number(req.params.id);
  const group = db.prepare('SELECT * FROM groups WHERE id = ?').get(groupId);
  if (!group) return res.status(404).json({ error: 'المجموعة غير موجودة' });

  const memberCount = db
    .prepare('SELECT COUNT(*) AS cnt FROM group_members WHERE group_id = ?')
    .get(groupId).cnt;
  const circleCount = db
    .prepare('SELECT COUNT(*) AS cnt FROM circle_assignments WHERE group_id = ?')
    .get(groupId).cnt;

  if (memberCount < 2) {
    return res.status(400).json({ error: 'يجب إضافة شخصين على الأقل للمجموعة قبل النشر' });
  }
  if (circleCount !== memberCount) {
    return res.status(400).json({ error: 'يرجى عمل السيركل أولاً قبل الموافقة والنشر' });
  }

  db.prepare("UPDATE groups SET status = 'published', published_at = datetime('now') WHERE id = ?").run(
    groupId
  );
  const updated = db.prepare('SELECT * FROM groups WHERE id = ?').get(groupId);

  const memberIds = db
    .prepare('SELECT user_id FROM group_members WHERE group_id = ?')
    .all(groupId)
    .map((r) => r.user_id);
  sendPushToUsers(memberIds, {
    title: '🎄 تم نشر سيركل Secret Santa!',
    body: 'ادخل الآن لتعرف الشخص الذي ستهديه وتبدأ الشات السري 🎁',
    url: '/?open=matches',
  }).catch(() => {});

  res.json({ group: hydrateGroup(updated) });
});

router.post('/admin/groups/:id/unpublish', requireAuth, requireAdmin, (req, res) => {
  const groupId = Number(req.params.id);
  const group = db.prepare('SELECT * FROM groups WHERE id = ?').get(groupId);
  if (!group) return res.status(404).json({ error: 'المجموعة غير موجودة' });

  db.prepare("UPDATE groups SET status = 'draft', published_at = NULL WHERE id = ?").run(groupId);
  const updated = db.prepare('SELECT * FROM groups WHERE id = ?').get(groupId);
  res.json({ group: hydrateGroup(updated) });
});

router.get('/admin/chats', requireAuth, requireChatModerator, (req, res) => {
  const revealIds = new Set(
    String(req.query.revealIds || '')
      .split(',')
      .map((s) => Number(s.trim()))
      .filter(Boolean)
  );

  const hasHiddenOwnGroup = Boolean(
    db
      .prepare(
        `SELECT 1
         FROM group_members gm
         JOIN groups g ON g.id = gm.group_id
         WHERE gm.user_id = ? AND g.status = 'published'
         LIMIT 1`
      )
      .get(req.user.id)
  );

  const publishedGroups = db
    .prepare(
      `SELECT g.id, g.name
       FROM groups g
       WHERE g.status = 'published'
         AND NOT EXISTS (
           SELECT 1 FROM group_members gm WHERE gm.group_id = g.id AND gm.user_id = ?
         )
       ORDER BY g.id DESC`
    )
    .all(req.user.id);

  const rows = db
    .prepare(
      `SELECT ca.id AS assignment_id, ca.giver_id, ca.receiver_id,
              g.id AS group_id, g.name AS group_name,
              gu.name AS giver_name, ru.name AS receiver_name
       FROM circle_assignments ca
       JOIN groups g ON g.id = ca.group_id
       JOIN users gu ON gu.id = ca.giver_id
       JOIN users ru ON ru.id = ca.receiver_id
       WHERE g.status = 'published'
         AND NOT EXISTS (
           SELECT 1 FROM group_members gm WHERE gm.group_id = g.id AND gm.user_id = ?
         )
       ORDER BY COALESCE((SELECT MAX(m.id) FROM messages m WHERE m.assignment_id = ca.id), 0) DESC, g.id DESC, ca.position ASC`
    )
    .all(req.user.id);

  const lastMsgStmt = db.prepare(
    'SELECT * FROM messages WHERE assignment_id = ? ORDER BY id DESC LIMIT 1'
  );
  const countMsgStmt = db.prepare(
    'SELECT COUNT(*) AS cnt FROM messages WHERE assignment_id = ?'
  );
  const unreadStaffStmt = db.prepare(
    "SELECT COUNT(*) AS cnt FROM messages WHERE assignment_id = ? AND sender_role != 'santa_claus' AND id > ?"
  );

  const threads = rows.map((row) => {
    const isSelfReceiver = req.user.id === row.receiver_id;
    const reveal = !isSelfReceiver || revealIds.has(row.assignment_id);
    const lastRaw = lastMsgStmt.get(row.assignment_id);
    const messageCount = countMsgStmt.get(row.assignment_id).cnt;
    const staffLastReadId = getReadCursor('circle_staff', row.assignment_id, 0);
    const unreadCount = Number(unreadStaffStmt.get(row.assignment_id, staffLastReadId)?.cnt || 0);

    let lastMessage = null;
    if (lastRaw) {
      const [projected] = projectMessages([lastRaw], req.user.id, row, 'admin', reveal);
      lastMessage = projected;
    }

    return {
      assignmentId: row.assignment_id,
      groupId: row.group_id,
      groupName: row.group_name,
      isSelfReceiver,
      revealed: reveal,
      giverName: reveal ? row.giver_name : 'Secret Santa (مخفي لحمايتك)',
      receiverName: row.receiver_name,
      messageCount,
      unreadCount,
      staffLastReadId,
      lastMessage,
    };
  });

  res.json({ threads, groups: publishedGroups, hasHiddenOwnGroup });
});

// ---------------------------------------------------------------------------
// Push Notifications & Group Announcements
// ---------------------------------------------------------------------------
router.get('/push/vapid-key', (req, res) => {
  res.json({ publicKey: getPublicVapidKey() });
});

router.post('/push/subscribe', requireAuth, (req, res) => {
  const { subscription } = req.body || {};
  const endpoint = subscription?.endpoint;
  const p256dh = subscription?.keys?.p256dh;
  const auth = subscription?.keys?.auth;

  if (!endpoint || !p256dh || !auth) {
    return res.status(400).json({ error: 'بيانات اشتراك الإشعارات غير مكتملة' });
  }

  const ua = String(req.headers['user-agent'] || '').slice(0, 250);
  db.prepare(
    `INSERT INTO push_subscriptions (user_id, endpoint, p256dh, auth, user_agent)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(endpoint) DO UPDATE SET user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth`
  ).run(req.user.id, endpoint, p256dh, auth, ua);

  res.json({ ok: true });
});

router.post('/push/unsubscribe', requireAuth, (req, res) => {
  const endpoint = req.body?.endpoint;
  if (endpoint) {
    db.prepare('DELETE FROM push_subscriptions WHERE endpoint = ? AND user_id = ?').run(
      endpoint,
      req.user.id
    );
  }
  res.json({ ok: true });
});

router.post('/push/test', requireAuth, async (req, res) => {
  const result = await sendPushToUsers([req.user.id], {
    title: '🔔 تجربة إشعارات Secret Santa',
    body: 'الإشعارات شغالة تمام على موبايلك! ستصلك تنبيهات الرسائل والإشعارات الجماعية هنا 🎅✨',
    url: '/',
  });
  res.json({ ok: true, ...result });
});

router.get('/announcements', requireAuth, requireApproved, (req, res) => {
  const rows = db
    .prepare(
      `SELECT a.id, a.title, a.body, a.target_type, a.target_group_id, a.created_at,
              'إدارة Secret Santa 🎅' AS sender_name,
              CASE WHEN ar.user_id IS NOT NULL THEN 1 ELSE 0 END AS is_read
       FROM announcements a
       LEFT JOIN announcement_reads ar ON ar.announcement_id = a.id AND ar.user_id = ?
       WHERE a.target_type = 'all'
          OR (a.target_type = 'group' AND EXISTS (
                SELECT 1 FROM group_members gm WHERE gm.group_id = a.target_group_id AND gm.user_id = ?
              ))
       ORDER BY a.id DESC
       LIMIT 30`
    )
    .all(req.user.id, req.user.id);

  const unreadCount = rows.filter((r) => !r.is_read).length;
  res.json({ announcements: rows, unreadCount });
});

router.post('/announcements/read-all', requireAuth, requireApproved, (req, res) => {
  const rows = db
    .prepare(
      `SELECT a.id FROM announcements a
       WHERE a.target_type = 'all'
          OR (a.target_type = 'group' AND EXISTS (
                SELECT 1 FROM group_members gm WHERE gm.group_id = a.target_group_id AND gm.user_id = ?
              ))`
    )
    .all(req.user.id);

  const insert = db.prepare(
    'INSERT OR IGNORE INTO announcement_reads (announcement_id, user_id) VALUES (?, ?)'
  );
  for (const r of rows) {
    insert.run(r.id, req.user.id);
  }
  res.json({ ok: true });
});

router.get('/admin/announcements', requireAuth, requireAdmin, (req, res) => {
  const rows = db
    .prepare(
      `SELECT a.id, a.title, a.body, a.target_type, a.target_group_id, a.created_at,
              g.name AS group_name, 'إدارة Secret Santa 🎅' AS sender_name
       FROM announcements a
       LEFT JOIN groups g ON g.id = a.target_group_id
       ORDER BY a.id DESC
       LIMIT 50`
    )
    .all();

  const subscriberCount = db
    .prepare('SELECT COUNT(DISTINCT user_id) AS cnt FROM push_subscriptions')
    .get().cnt;

  res.json({ announcements: rows, subscriberCount });
});

router.post('/admin/announcements', requireAuth, requireAdmin, async (req, res) => {
  const { title, body, targetType, targetGroupId, alsoPostToChats } = req.body || {};
  const cleanTitle = String(title || '').trim() || '📢 رسالة من Santa Claus';
  const cleanBody = String(body || '').trim();
  const mode = targetType === 'group' ? 'group' : 'all';
  const gid = mode === 'group' ? Number(targetGroupId) : null;

  if (!cleanBody) {
    return res.status(400).json({ error: 'برجاء كتابة نص الرسالة أو الإشعار الجماعي' });
  }
  if (mode === 'group') {
    const grp = db.prepare('SELECT id, name FROM groups WHERE id = ?').get(gid);
    if (!grp) {
      return res.status(400).json({ error: 'المجموعة المحددة غير موجودة' });
    }
  }

  const ins = db
    .prepare(
      `INSERT INTO announcements (title, body, target_type, target_group_id, created_by)
       VALUES (?, ?, ?, ?, ?)`
    )
    .run(cleanTitle, cleanBody, mode, gid, req.user.id);

  let targetUsers = [];
  if (mode === 'all') {
    targetUsers = db
      .prepare("SELECT id FROM users WHERE status = 'approved'")
      .all()
      .map((r) => r.id);
  } else {
    targetUsers = db
      .prepare(
        `SELECT gm.user_id AS id FROM group_members gm
         JOIN users u ON u.id = gm.user_id
         WHERE gm.group_id = ? AND u.status = 'approved'`
      )
      .all(gid)
      .map((r) => r.id);
  }

  let postedChatsCount = 0;
  if (alsoPostToChats) {
    const assignments =
      mode === 'all'
        ? db
            .prepare(
              `SELECT ca.id FROM circle_assignments ca
               JOIN groups g ON g.id = ca.group_id
               WHERE g.status = 'published'`
            )
            .all()
        : db
            .prepare(
              `SELECT ca.id FROM circle_assignments ca
               JOIN groups g ON g.id = ca.group_id
               WHERE g.status = 'published' AND ca.group_id = ?`
            )
            .all(gid);

    const insertMsg = db.prepare(
      "INSERT INTO messages (assignment_id, sender_user_id, sender_role, body) VALUES (?, ?, 'santa_claus', ?)"
    );
    const chatText = cleanTitle ? `📢 ${cleanTitle}\n${cleanBody}` : cleanBody;
    for (const a of assignments) {
      insertMsg.run(a.id, req.user.id, chatText);
      broadcastAssignmentMessage(a.id);
      postedChatsCount++;
    }
  }

  broadcastEventToUsers(targetUsers, 'announcement', { id: Number(ins.lastInsertRowid) });

  const pushUsers = targetUsers.filter((id) => id !== req.user.id);
  const pushResult = await sendPushToUsers(pushUsers.length > 0 ? pushUsers : targetUsers, {
    title: cleanTitle,
    body: cleanBody,
    url: '/?open=matches',
  });

  const created = db
    .prepare(
      `SELECT a.id, a.title, a.body, a.target_type, a.target_group_id, a.created_at,
              g.name AS group_name, 'إدارة Secret Santa 🎅' AS sender_name
       FROM announcements a
       LEFT JOIN groups g ON g.id = a.target_group_id
       WHERE a.id = ?`
    )
    .get(ins.lastInsertRowid);

  res.status(201).json({
    announcement: created,
    targetCount: targetUsers.length,
    postedChatsCount,
    pushResult,
  });
});

router.delete('/admin/announcements/:id', requireAuth, requireAdmin, (req, res) => {
  const announcementId = Number(req.params.id);
  const existing = db.prepare('SELECT id FROM announcements WHERE id = ?').get(announcementId);
  if (!existing) {
    return res.status(404).json({ error: 'الإشعار غير موجود' });
  }

  db.prepare('DELETE FROM announcements WHERE id = ?').run(announcementId);
  const approvedIds = db
    .prepare("SELECT id FROM users WHERE status = 'approved'")
    .all()
    .map((r) => r.id);
  broadcastEventToUsers(approvedIds, 'announcement', { action: 'deleted', id: announcementId });

  res.json({ ok: true });
});

router.delete('/admin/announcements', requireAuth, requireAdmin, (req, res) => {
  const result = db.prepare('DELETE FROM announcements').run();
  const approvedIds = db
    .prepare("SELECT id FROM users WHERE status = 'approved'")
    .all()
    .map((r) => r.id);
  broadcastEventToUsers(approvedIds, 'announcement', { action: 'deleted' });

  res.json({ ok: true, deletedCount: Number(result.changes || 0) });
});

module.exports = router;
