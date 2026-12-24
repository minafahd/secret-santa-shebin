const webpush = require('web-push');
const { db } = require('./db');

function getOrCreateVapidKeys() {
  if (process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY) {
    return {
      publicKey: process.env.VAPID_PUBLIC_KEY,
      privateKey: process.env.VAPID_PRIVATE_KEY,
    };
  }

  const pubRow = db.prepare("SELECT value FROM settings WHERE key = 'vapid_public_key'").get();
  const privRow = db.prepare("SELECT value FROM settings WHERE key = 'vapid_private_key'").get();
  if (pubRow && privRow) {
    return { publicKey: pubRow.value, privateKey: privRow.value };
  }

  const keys = webpush.generateVAPIDKeys();
  db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('vapid_public_key', ?)").run(
    keys.publicKey
  );
  db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('vapid_private_key', ?)").run(
    keys.privateKey
  );
  return keys;
}

const vapidKeys = getOrCreateVapidKeys();
const contactEmail =
  process.env.VAPID_SUBJECT ||
  (process.env.RAILWAY_PUBLIC_DOMAIN
    ? `https://${process.env.RAILWAY_PUBLIC_DOMAIN}`
    : 'mailto:admin@secret-santa-shebin.app');
webpush.setVapidDetails(contactEmail, vapidKeys.publicKey, vapidKeys.privateKey);

function getPublicVapidKey() {
  return vapidKeys.publicKey;
}

async function sendPushToUsers(userIds, payload) {
  const uniqueIds = [...new Set((userIds || []).map(Number).filter(Boolean))];
  if (uniqueIds.length === 0) return { sent: 0, failed: 0 };

  const placeholders = uniqueIds.map(() => '?').join(',');
  const subs = db
    .prepare(`SELECT id, endpoint, p256dh, auth FROM push_subscriptions WHERE user_id IN (${placeholders})`)
    .all(...uniqueIds);

  if (subs.length === 0) return { sent: 0, failed: 0, subscriptionCount: 0, errors: [] };

  const bodyStr = JSON.stringify({
    title: payload.title || 'Secret Santa — شباب شبين الكوم',
    body: payload.body || '',
    url: payload.url || '/',
  });

  let sent = 0;
  let failed = 0;
  const errors = [];

  await Promise.all(
    subs.map(async (sub) => {
      try {
        await webpush.sendNotification(
          {
            endpoint: sub.endpoint,
            keys: { p256dh: sub.p256dh, auth: sub.auth },
          },
          bodyStr
        );
        sent++;
      } catch (err) {
        failed++;
        const msg = err?.body || err?.message || `HTTP ${err?.statusCode || 'error'}`;
        errors.push({ statusCode: err?.statusCode || null, message: String(msg).slice(0, 180) });
        console.error('WebPush error:', err?.statusCode, msg);
        if (err && (err.statusCode === 404 || err.statusCode === 410)) {
          db.prepare('DELETE FROM push_subscriptions WHERE id = ?').run(sub.id);
        }
      }
    })
  );

  return { sent, failed, subscriptionCount: subs.length, errors };
}

module.exports = {
  getPublicVapidKey,
  sendPushToUsers,
};
