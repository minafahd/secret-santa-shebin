import React, { useEffect, useState } from 'react';
import { Megaphone, CheckCheck } from 'lucide-react';
import { apiRequest, formatTime, subscribeAppEvents } from '../api';

export default function AnnouncementsBox() {
  const [announcements, setAnnouncements] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);

  const loadAnnouncements = async () => {
    try {
      const data = await apiRequest('/announcements');
      setAnnouncements(data.announcements);
      setUnreadCount(data.unreadCount);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    loadAnnouncements();
    const unsub = subscribeAppEvents({
      onAnnouncement: () => loadAnnouncements(),
    });
    return unsub;
  }, []);

  const markAllRead = async () => {
    try {
      await apiRequest('/announcements/read-all', { method: 'POST' });
      await loadAnnouncements();
    } catch {
      // ignore
    }
  };

  if (announcements.length === 0) return null;

  return (
    <div className="card" style={{ marginBottom: 18, borderColor: unreadCount > 0 ? '#e5a93c' : 'var(--border)', background: unreadCount > 0 ? '#fffaf0' : '#fffdf9' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10, marginBottom: 12 }}>
        <h3 style={{ margin: 0, display: 'flex', alignItems: 'center', gap: 8 }}>
          <Megaphone size={20} color="#c81e32" />
          رسائل وإشعارات جماعية
          {unreadCount > 0 && <span className="badge badge-santa">{unreadCount} جديد</span>}
        </h3>
        {unreadCount > 0 && (
          <button type="button" className="btn btn-outline btn-sm" onClick={markAllRead}>
            <CheckCheck size={15} />
            تحديد الكل كمقروء
          </button>
        )}
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        {announcements.slice(0, 5).map((a) => (
          <div
            key={a.id}
            className="card-soft"
            style={{
              background: a.is_read ? '#fff' : '#fff5df',
              borderColor: a.is_read ? 'var(--border)' : '#ebc978',
              padding: 12,
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 4 }}>
              <strong>{a.title}</strong>
              <div style={{ display: 'flex', gap: 6, alignItems: 'center', fontSize: '0.76rem', color: 'var(--text-muted)' }}>
                <span className="badge badge-approved">
                  {a.target_type === 'all' ? 'لكل المشاركين' : a.group_name || 'مجموعة'}
                </span>
                <span>{formatTime(a.created_at)}</span>
              </div>
            </div>
            <div style={{ fontSize: '0.9rem', whiteSpace: 'pre-wrap' }}>{a.body}</div>
          </div>
        ))}
      </div>
    </div>
  );
}
