const TOKEN_KEY = 'ss_shebin_token';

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

export function subscribeAppEvents({ onMessage, onAnnouncement, onPreApprovalMessage, onUserApproved }) {
  const token = getToken();
  if (!token) return () => {};
  const source = new EventSource(`/api/chat/stream?token=${encodeURIComponent(token)}`);
  if (onMessage) {
    source.addEventListener('message', (ev) => {
      try {
        onMessage(JSON.parse(ev.data));
      } catch {
        // ignore
      }
    });
  }
  if (onAnnouncement) {
    source.addEventListener('announcement', (ev) => {
      try {
        onAnnouncement(JSON.parse(ev.data));
      } catch {
        // ignore
      }
    });
  }
  if (onPreApprovalMessage) {
    source.addEventListener('pre_approval_message', (ev) => {
      try {
        onPreApprovalMessage(JSON.parse(ev.data));
      } catch {
        // ignore
      }
    });
  }
  if (onUserApproved) {
    source.addEventListener('user_approved', (ev) => {
      try {
        onUserApproved(JSON.parse(ev.data));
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
