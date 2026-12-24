const TOKEN_KEY = 'ss_shebin_token';
const SOUND_MUTE_KEY = 'ss_mute_chime';

export function isSoundMuted() {
  return localStorage.getItem(SOUND_MUTE_KEY) === '1';
}

export function setSoundMuted(muted) {
  if (muted) {
    localStorage.setItem(SOUND_MUTE_KEY, '1');
  } else {
    localStorage.removeItem(SOUND_MUTE_KEY);
  }
}

export function playChristmasChime() {
  if (isSoundMuted()) return;
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    // Festive Jingle-Bells inspired sparkling sleigh chime (E5 - E5 - E5 - G5)
    const notes = [
      { freq: 659.25, delay: 0.0, dur: 0.18 },
      { freq: 659.25, delay: 0.16, dur: 0.18 },
      { freq: 659.25, delay: 0.32, dur: 0.28 },
      { freq: 783.99, delay: 0.52, dur: 0.36 },
      { freq: 1318.5, delay: 0.52, dur: 0.36 },
    ];
    for (const n of notes) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(n.freq, now + n.delay);
      gain.gain.setValueAtTime(0.001, now + n.delay);
      gain.gain.exponentialRampToValueAtTime(0.14, now + n.delay + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + n.delay + n.dur);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + n.delay);
      osc.stop(now + n.delay + n.dur + 0.02);
    }
    setTimeout(() => ctx.close().catch(() => {}), 1200);
  } catch {
    // ignore audio autoplay restrictions
  }
}

export function getToken() {
  return localStorage.getItem(TOKEN_KEY) || '';
}

export function setToken(token) {
  if (token) {
    localStorage.setItem(TOKEN_KEY, token);
  } else {
    localStorage.removeItem(TOKEN_KEY);
  }
}

export async function apiRequest(path, options = {}) {
  const token = getToken();
  const headers = {
    'Content-Type': 'application/json',
    ...(options.headers || {}),
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const res = await fetch(`/api${path}`, {
    ...options,
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || 'حدث خطأ غير متوقع');
  }
  return data;
}

export function subscribeAppEvents({
  onMessage,
  onAnnouncement,
  onPreApprovalMessage,
  onUserApproved,
  onReadReceipt,
}) {
  const token = getToken();
  if (!token) return () => {};
  const source = new EventSource(`/api/chat/stream?token=${encodeURIComponent(token)}`);
  if (onMessage) {
    source.addEventListener('message', (ev) => {
      try {
        playChristmasChime();
        onMessage(JSON.parse(ev.data));
      } catch {
        // ignore
      }
    });
  }
  if (onAnnouncement) {
    source.addEventListener('announcement', (ev) => {
      try {
        const data = JSON.parse(ev.data);
        if (data?.action !== 'deleted') {
          playChristmasChime();
        }
        onAnnouncement(data);
      } catch {
        // ignore
      }
    });
  }
  if (onPreApprovalMessage) {
    source.addEventListener('pre_approval_message', (ev) => {
      try {
        playChristmasChime();
        onPreApprovalMessage(JSON.parse(ev.data));
      } catch {
        // ignore
      }
    });
  }
  if (onUserApproved) {
    source.addEventListener('user_approved', (ev) => {
      try {
        playChristmasChime();
        onUserApproved(JSON.parse(ev.data));
      } catch {
        // ignore
      }
    });
  }
  if (onReadReceipt) {
    source.addEventListener('read_receipt', (ev) => {
      try {
        onReadReceipt(JSON.parse(ev.data));
      } catch {
        // ignore
      }
    });
  }
  return () => source.close();
}

export function subscribeChatStream(onMessageEvent) {
  return subscribeAppEvents({ onMessage: onMessageEvent });
}

export function isIosDevice() {
  const ua = navigator.userAgent || '';
  return /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

export function isStandalonePwa() {
  return (
    window.matchMedia?.('(display-mode: standalone)')?.matches ||
    window.navigator.standalone === true
  );
}

function urlBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export async function getCurrentPushSubscription() {
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) return null;
  const reg = await navigator.serviceWorker.ready;
  return reg.pushManager.getSubscription();
}

export async function enablePushNotifications() {
  if (!('Notification' in window) || !('serviceWorker' in navigator) || !('PushManager' in window)) {
    throw new Error('المتصفح الحالي لا يدعم إشعارات الويب. جرب تثبيت التطبيق على الشاشة الرئيسية أولاً.');
  }

  const permission = await Notification.requestPermission();
  if (permission !== 'granted') {
    throw new Error('لم يتم السماح بالإشعارات. يمكنك تفعيلها من إعدادات المتصفح.');
  }

  const reg = await navigator.serviceWorker.ready;
  const { publicKey } = await apiRequest('/push/vapid-key');
  const existing = await reg.pushManager.getSubscription();
  const sub =
    existing ||
    (await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(publicKey),
    }));

  await apiRequest('/push/subscribe', {
    method: 'POST',
    body: { subscription: sub.toJSON() },
  });

  playChristmasChime();
  return sub;
}

export async function disablePushNotifications() {
  const sub = await getCurrentPushSubscription();
  if (sub) {
    await apiRequest('/push/unsubscribe', {
      method: 'POST',
      body: { endpoint: sub.endpoint },
    }).catch(() => {});
    await sub.unsubscribe().catch(() => {});
  }
}

export function formatGender(gender) {
  return gender === 'female' ? 'أنثى' : 'ذكر';
}

export function normalizeArabicSearch(str) {
  return String(str || '')
    .toLowerCase()
    .trim()
    .replace(/[\u064B-\u065F\u0670]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه');
}

export function formatAge(birthDate) {
  if (!birthDate) return '';
  const dob = new Date(birthDate);
  if (Number.isNaN(dob.getTime())) return birthDate;
  const now = new Date();
  let age = now.getFullYear() - dob.getFullYear();
  const m = now.getMonth() - dob.getMonth();
  if (m < 0 || (m === 0 && now.getDate() < dob.getDate())) {
    age--;
  }
  return `${birthDate} (${age} سنة)`;
}

export function formatTime(isoStr) {
  if (!isoStr) return '';
  const d = new Date(isoStr.includes('T') ? isoStr : isoStr.replace(' ', 'T') + 'Z');
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' });
}
