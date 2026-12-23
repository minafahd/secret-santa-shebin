const crypto = require('node:crypto');
const { db } = require('./db');

/**
 * Generates a single-cycle Secret Santa ring for all members of a group.
 * Every participant gives to exactly 1 other participant and receives from 1.
 */
function generateCircle(groupId) {
  const members = db
    .prepare(
      `SELECT u.id, u.name
       FROM group_members gm
       JOIN users u ON u.id = gm.user_id
       WHERE gm.group_id = ? AND u.status = 'approved'
       ORDER BY u.id ASC`
    )
    .all(groupId);

  if (members.length < 2) {
    throw new Error('يجب أن تحتوي المجموعة على شخصين معتمدين على الأقل لعمل السيركل');
  }

  // Fisher-Yates shuffle using crypto.randomInt
  const shuffled = [...members];
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = crypto.randomInt(0, i + 1);
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }

  db.exec('BEGIN');
  try {
    db.prepare('DELETE FROM circle_assignments WHERE group_id = ?').run(groupId);
    const insert = db.prepare(
      'INSERT INTO circle_assignments (group_id, position, giver_id, receiver_id) VALUES (?, ?, ?, ?)'
    );
    for (let i = 0; i < shuffled.length; i++) {
      const giver = shuffled[i];
      const receiver = shuffled[(i + 1) % shuffled.length];
      insert.run(groupId, i, giver.id, receiver.id);
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  return getGroupCircle(groupId);
}

/**
 * Swaps two participants' positions in the circle ring, guaranteeing a valid
 * single-cycle derangement with no self-gifting.
 */
function swapCircleMembers(groupId, userIdA, userIdB) {
  if (Number(userIdA) === Number(userIdB)) {
    throw new Error('اختر شخصين مختلفين للتبديل');
  }

  const rows = db
    .prepare('SELECT id, position, giver_id, receiver_id FROM circle_assignments WHERE group_id = ? ORDER BY position ASC')
    .all(groupId);

  if (rows.length < 2) {
    throw new Error('لا يوجد سيركل لهذه المجموعة بعد');
  }

  const ring = rows.map((r) => r.giver_id);
  const idxA = ring.indexOf(Number(userIdA));
  const idxB = ring.indexOf(Number(userIdB));
  if (idxA === -1 || idxB === -1) {
    throw new Error('أحد الشخصين غير موجود في السيركل الحالي');
  }

  [ring[idxA], ring[idxB]] = [ring[idxB], ring[idxA]];

  // Preserve existing assignment rows (and their chat threads!) by updating giver_id/receiver_id/position
  // Wait: if we update by row id, we should keep existing chat threads intact cleanly if unpublished,
  // or update giver_id/receiver_id on the position slots.
  db.exec('BEGIN');
  try {
    // Clear unique constraints temporarily by deleting and re-inserting if draft, or updating carefully.
    // Since circle swaps happen before or while managing circle, let's check if messages exist.
    const msgCount = db
      .prepare(
        `SELECT COUNT(*) AS cnt FROM messages m
         JOIN circle_assignments ca ON ca.id = m.assignment_id
         WHERE ca.group_id = ?`
      )
      .get(groupId).cnt;

    if (msgCount > 0) {
      throw new Error('لا يمكن تعديل السيركل بعد بدء المحادثات، يمكنك إلغاء النشر أولاً أو إنشاء سيركل جديد');
    }

    db.prepare('DELETE FROM circle_assignments WHERE group_id = ?').run(groupId);
    const insert = db.prepare(
      'INSERT INTO circle_assignments (group_id, position, giver_id, receiver_id) VALUES (?, ?, ?, ?)'
    );
    for (let i = 0; i < ring.length; i++) {
      insert.run(groupId, i, ring[i], ring[(i + 1) % ring.length]);
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  return getGroupCircle(groupId);
}

/**
 * Swaps only the receivers between two givers (e.g., A->B and C->D becomes A->D and C->B)
 * when doing so does not cause anyone to gift themselves.
 */
function swapReceivers(groupId, giverIdA, giverIdB) {
  if (Number(giverIdA) === Number(giverIdB)) {
    throw new Error('اختر شخصين مختلفين للتبديل');
  }

  const rowA = db
    .prepare('SELECT id, position, giver_id, receiver_id FROM circle_assignments WHERE group_id = ? AND giver_id = ?')
    .get(groupId, Number(giverIdA));
  const rowB = db
    .prepare('SELECT id, position, giver_id, receiver_id FROM circle_assignments WHERE group_id = ? AND giver_id = ?')
    .get(groupId, Number(giverIdB));

  if (!rowA || !rowB) {
    throw new Error('أحد الشخصين غير موجود في السيركل الحالي');
  }

  if (rowA.giver_id === rowB.receiver_id || rowB.giver_id === rowA.receiver_id) {
    // Fallback automatically to ring position swap so swapping adjacent members never fails!
    return swapCircleMembers(groupId, giverIdA, giverIdB);
  }

  const msgCount = db
    .prepare(
      `SELECT COUNT(*) AS cnt FROM messages m
       JOIN circle_assignments ca ON ca.id = m.assignment_id
       WHERE ca.group_id = ?`
    )
    .get(groupId).cnt;
  if (msgCount > 0) {
    throw new Error('لا يمكن تعديل السيركل بعد بدء المحادثات');
  }

  db.exec('BEGIN');
  try {
    // Use temporary negative receiver_id to avoid UNIQUE(group_id, receiver_id) collision
    db.prepare('UPDATE circle_assignments SET receiver_id = ? WHERE id = ?').run(-rowB.receiver_id, rowA.id);
    db.prepare('UPDATE circle_assignments SET receiver_id = ? WHERE id = ?').run(rowA.receiver_id, rowB.id);
    db.prepare('UPDATE circle_assignments SET receiver_id = ? WHERE id = ?').run(rowB.receiver_id, rowA.id);
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  return getGroupCircle(groupId);
}

/**
 * Applies an explicit ordered ring [u0, u1, ..., u_{n-1}] where u_i gifts u_{(i+1)%n}.
 * Preserves existing circle_assignments rows (and any chat history) whose (giver_id, receiver_id)
 * edge stays unchanged.
 */
function applyCircleRing(groupId, orderedUserIds) {
  const uniqueIds = [];
  const seen = new Set();
  for (const rawId of orderedUserIds || []) {
    const uid = Number(rawId);
    if (!uid || seen.has(uid)) continue;
    seen.add(uid);
    uniqueIds.push(uid);
  }

  if (uniqueIds.length < 2) {
    throw new Error('يجب أن يحتوي السيركل على شخصين على الأقل');
  }

  const desiredPairs = uniqueIds.map((giverId, idx) => ({
    position: idx,
    giverId,
    receiverId: uniqueIds[(idx + 1) % uniqueIds.length],
  }));

  db.exec('SAVEPOINT apply_ring_sp');
  try {
    const existingRows = db
      .prepare('SELECT id, giver_id, receiver_id FROM circle_assignments WHERE group_id = ?')
      .all(groupId);

    const desiredByEdge = new Map(
      desiredPairs.map((p) => [`${p.giverId}->${p.receiverId}`, p])
    );

    const keptEdges = new Set();
    const toDeleteIds = [];
    for (const row of existingRows) {
      const key = `${row.giver_id}->${row.receiver_id}`;
      if (desiredByEdge.has(key)) {
        keptEdges.add(key);
      } else {
        toDeleteIds.push(row.id);
      }
    }

    if (toDeleteIds.length > 0) {
      const delStmt = db.prepare('DELETE FROM circle_assignments WHERE id = ?');
      for (const id of toDeleteIds) {
        delStmt.run(id);
      }
    }

    const updatePosStmt = db.prepare(
      'UPDATE circle_assignments SET position = ? WHERE group_id = ? AND giver_id = ? AND receiver_id = ?'
    );
    const insertStmt = db.prepare(
      'INSERT INTO circle_assignments (group_id, position, giver_id, receiver_id) VALUES (?, ?, ?, ?)'
    );

    for (const p of desiredPairs) {
      const key = `${p.giverId}->${p.receiverId}`;
      if (keptEdges.has(key)) {
        updatePosStmt.run(p.position, groupId, p.giverId, p.receiverId);
      } else {
        insertStmt.run(groupId, p.position, p.giverId, p.receiverId);
      }
    }

    db.exec('RELEASE SAVEPOINT apply_ring_sp');
  } catch (err) {
    db.exec('ROLLBACK TO SAVEPOINT apply_ring_sp');
    db.exec('RELEASE SAVEPOINT apply_ring_sp');
    throw err;
  }

  return getGroupCircle(groupId);
}

/**
 * Keeps existing circle ring order intact when group members change,
 * appending any newly added members to the end of the ring (instead of reshuffling).
 */
function syncCircleOrderOnMemberUpdate(groupId, orderedMemberIds) {
  const existingRing = db
    .prepare('SELECT giver_id FROM circle_assignments WHERE group_id = ? ORDER BY position ASC, id ASC')
    .all(groupId)
    .map((r) => Number(r.giver_id));

  if (existingRing.length < 2) {
    return null;
  }

  const nextOrdered = [];
  const nextSet = new Set();
  for (const rawId of orderedMemberIds || []) {
    const uid = Number(rawId);
    if (!uid || nextSet.has(uid)) continue;
    nextSet.add(uid);
    nextOrdered.push(uid);
  }

  if (nextOrdered.length < 2) {
    db.prepare('DELETE FROM circle_assignments WHERE group_id = ?').run(groupId);
    return [];
  }

  const kept = existingRing.filter((uid) => nextSet.has(uid));
  const keptSet = new Set(kept);
  const added = nextOrdered.filter((uid) => !keptSet.has(uid));
  const finalRing = [...kept, ...added];

  if (finalRing.length < 2) {
    db.prepare('DELETE FROM circle_assignments WHERE group_id = ?').run(groupId);
    return [];
  }

  return applyCircleRing(groupId, finalRing);
}

function formatBackupRow(row) {
  let ring = [];
  try {
    const parsed = JSON.parse(row.ring_json || '[]');
    if (Array.isArray(parsed)) ring = parsed;
  } catch {
    ring = [];
  }
  return {
    id: row.id,
    group_id: row.group_id,
    label: row.label,
    created_at: row.created_at,
    created_by_name: row.created_by_name || null,
    memberCount: ring.length,
    ring,
  };
}

function listCircleBackups(groupId) {
  const rows = db
    .prepare(
      `SELECT cb.id, cb.group_id, cb.label, cb.ring_json, cb.created_at, u.name AS created_by_name
       FROM circle_backups cb
       LEFT JOIN users u ON u.id = cb.created_by
       WHERE cb.group_id = ?
       ORDER BY cb.id DESC
       LIMIT 20`
    )
    .all(groupId);
  return rows.map(formatBackupRow);
}

function createCircleBackup(groupId, label = '', createdBy = null) {
  const circle = getGroupCircle(groupId);
  if (circle.length < 2) {
    throw new Error('لا يوجد سيركل حالي لحفظ نسخة احتياطية منه');
  }
  const ring = circle.map((c) => ({
    id: c.giver_id,
    name: c.giver_name,
    phone: c.giver_phone,
  }));
  const cleanLabel = String(label || '').trim() || 'نسخة احتياطية يدوية';
  const res = db
    .prepare('INSERT INTO circle_backups (group_id, label, ring_json, created_by) VALUES (?, ?, ?, ?)')
    .run(groupId, cleanLabel, JSON.stringify(ring), createdBy || null);

  const created = db
    .prepare(
      `SELECT cb.id, cb.group_id, cb.label, cb.ring_json, cb.created_at, u.name AS created_by_name
       FROM circle_backups cb
       LEFT JOIN users u ON u.id = cb.created_by
       WHERE cb.id = ?`
    )
    .get(res.lastInsertRowid);
  return formatBackupRow(created);
}

function restoreCircleBackup(groupId, backupId, actorId = null) {
  const group = db.prepare('SELECT * FROM groups WHERE id = ?').get(groupId);
  if (!group) throw new Error('المجموعة غير موجودة');
  if (group.status === 'published') {
    throw new Error('المجموعة منشورة بالفعل؛ قم بإلغاء النشر أولاً قبل استرجاع النسخة');
  }

  const backupRow = db
    .prepare('SELECT * FROM circle_backups WHERE id = ? AND group_id = ?')
    .get(backupId, groupId);
  if (!backupRow) {
    throw new Error('النسخة الاحتياطية غير موجودة');
  }

  let ring;
  try {
    ring = JSON.parse(backupRow.ring_json || '[]');
  } catch {
    ring = [];
  }
  if (!Array.isArray(ring) || ring.length < 2) {
    throw new Error('بيانات النسخة الاحتياطية غير صالحة');
  }

  const checkUser = db.prepare("SELECT id, name, status FROM users WHERE id = ?");
  const checkOtherGroup = db.prepare(
    `SELECT g.name AS group_name
     FROM group_members gm
     JOIN groups g ON g.id = gm.group_id
     WHERE gm.user_id = ? AND gm.group_id != ?
     LIMIT 1`
  );

  const validIds = [];
  const skippedUsers = [];
  const seen = new Set();

  for (const item of ring) {
    const uid = Number(item?.id);
    if (!uid || seen.has(uid)) continue;
    const u = checkUser.get(uid);
    if (!u || u.status !== 'approved') {
      skippedUsers.push(item?.name || `#${uid}`);
      continue;
    }
    const conflict = checkOtherGroup.get(uid, groupId);
    if (conflict) {
      throw new Error(
        `لا يمكن استرجاع النسخة لأن "${u.name}" مشترك حالياً في مجموعة أخرى (${conflict.group_name})`
      );
    }
    seen.add(uid);
    validIds.push(uid);
  }

  if (validIds.length < 2) {
    throw new Error('لا يتبقى أعضاء معتمدون كافون (على الأقل شخصان) لاسترجاع هذه النسخة');
  }

  const currentCircle = getGroupCircle(groupId);
  const currentIds = currentCircle.map((c) => c.giver_id);
  const sameAsCurrent =
    currentIds.length === validIds.length && currentIds.every((id, i) => id === validIds[i]);
  if (currentCircle.length >= 2 && !sameAsCurrent) {
    createCircleBackup(groupId, 'نسخة تلقائية قبل الاسترجاع', actorId);
  }

  db.prepare('DELETE FROM group_members WHERE group_id = ?').run(groupId);
  const insertMember = db.prepare('INSERT OR IGNORE INTO group_members (group_id, user_id) VALUES (?, ?)');
  for (const uid of validIds) {
    insertMember.run(groupId, uid);
  }

  const restoredCircle = applyCircleRing(groupId, validIds);
  return { circle: restoredCircle, skippedUsers };
}

function deleteCircleBackup(groupId, backupId) {
  return db.prepare('DELETE FROM circle_backups WHERE id = ? AND group_id = ?').run(backupId, groupId);
}

function getGroupCircle(groupId) {
  return db
    .prepare(
      `SELECT ca.id, ca.group_id, ca.position,
              ca.giver_id, g.name AS giver_name, g.phone AS giver_phone, g.gender AS giver_gender,
              ca.receiver_id, r.name AS receiver_name, r.phone AS receiver_phone, r.gender AS receiver_gender
       FROM circle_assignments ca
       JOIN users g ON g.id = ca.giver_id
       JOIN users r ON r.id = ca.receiver_id
       WHERE ca.group_id = ?
       ORDER BY ca.position ASC`
    )
    .all(groupId);
}

module.exports = {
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
};
