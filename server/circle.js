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

function getGroupCircle(groupId) {
  return db
    .prepare(
      `SELECT ca.id, ca.group_id, ca.position,
              ca.giver_id, g.name AS giver_name, g.gender AS giver_gender,
              ca.receiver_id, r.name AS receiver_name, r.gender AS receiver_gender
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
  getGroupCircle,
};
