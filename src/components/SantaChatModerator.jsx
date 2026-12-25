import React, { useEffect, useState } from 'react';
import { EyeOff } from 'lucide-react';
import { apiRequest, formatTime, normalizeArabicSearch, subscribeAppEvents } from '../api';
import ChatRoom from './ChatRoom';
import SearchInput from './SearchInput';

export default function SantaChatModerator({
  navIntent,
  navState,
  pushNav,
  replaceNav,
  popNavOrReplace,
}) {
  const [threads, setThreads] = useState([]);
  const [groups, setGroups] = useState([]);
  const [hasHiddenOwnGroup, setHasHiddenOwnGroup] = useState(false);
  const [localThreadId, setLocalThreadId] = useState(null);
  const [revealedIds, setRevealedIds] = useState([]);
  const [groupFilter, setGroupFilter] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [error, setError] = useState('');

  const selectedThreadId = navState?.santaThreadId ?? localThreadId;
  const selectThread = (nextId, push = true) => {
    setLocalThreadId(nextId);
    if (push && pushNav) pushNav({ santaThreadId: nextId });
    else if (!push && replaceNav) replaceNav({ santaThreadId: nextId });
  };

  const loadChats = async () => {
    try {
      const res = await apiRequest(`/admin/chats?revealIds=${revealedIds.join(',')}`);
      setThreads(res.threads || []);
      setGroups(res.groups || []);
      setHasHiddenOwnGroup(Boolean(res.hasHiddenOwnGroup));
      setError('');
      if (navIntent?.open === 'santa_chat' && navIntent?.threadId && !selectedThreadId) {
        selectThread(navIntent.threadId, false);
      }
    } catch (err) {
      setError(err.message);
    }
  };

  useEffect(() => {
    loadChats();
  }, [revealedIds.join(',')]);

  useEffect(() => {
    if (navIntent?.open === 'santa_chat' && navIntent.threadId) {
      setLocalThreadId(navIntent.threadId);
      loadChats();
    }
  }, [navIntent?.seq]);

  useEffect(() => {
    const refreshOnly = () => {
      apiRequest(`/admin/chats?revealIds=${revealedIds.join(',')}`)
        .then((res) => {
          setThreads(res.threads || []);
          setGroups(res.groups || []);
          setHasHiddenOwnGroup(Boolean(res.hasHiddenOwnGroup));
        })
        .catch(() => {});
    };
    const unsub = subscribeAppEvents({
      onMessage: refreshOnly,
      onReadReceipt: (ev) => {
        if (ev?.type === 'circle_staff') refreshOnly();
      },
    });
    return unsub;
  }, [revealedIds.join(',')]);

  const toggleRevealThread = (assignmentId) => {
    setRevealedIds((prev) =>
      prev.includes(assignmentId) ? prev.filter((id) => id !== assignmentId) : [...prev, assignmentId]
    );
  };

  const normalizedQuery = normalizeArabicSearch(searchQuery);
  const filteredThreads = threads.filter((t) => {
    if (groupFilter !== 'all' && String(t.groupId) !== String(groupFilter)) {
      return false;
    }
    if (!normalizedQuery) return true;
    const haystack = normalizeArabicSearch(`${t.giverName} ${t.receiverName} ${t.groupName}`);
    return haystack.includes(normalizedQuery);
  });

  const selectedThread = threads.find((t) => t.assignmentId === selectedThreadId);

  return (
    <div>
      {error && <div className="alert alert-error">{error}</div>}
      {hasHiddenOwnGroup && (
        <div className="alert alert-info">
          🛡️ <strong>حماية سرية هديتك:</strong> محادثات المجموعة التي تشارك فيها مخفية من غرفة Santa Claus، ويمكنك لعب لعبتك الخاصة بشكل طبيعي من <strong>«لعبتي والشات»</strong>.
        </div>
      )}

      <div className="card" style={{ marginBottom: 16, padding: 14 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
          <div>
            <strong>🎅 غرفة Santa Claus للشات:</strong>{' '}
            <span style={{ fontSize: '0.88rem', color: 'var(--text-muted)' }}>
              تقدر تدخل أي محادثة في المجموعات الأخرى (باستثناء المجموعة اللي إنت مشترك فيها) وتفتح حوار باسم <strong>Santa Claus</strong>.
            </span>
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            <SearchInput
              value={searchQuery}
              onChange={setSearchQuery}
              placeholder="ابحث بالاسم للوصول للشات..."
              style={{ flex: 1 }}
            />

            <select
              className="form-control"
              style={{ width: 'auto', minWidth: 185 }}
              value={groupFilter}
              onChange={(e) => setGroupFilter(e.target.value)}
            >
              <option value="all">كل المجموعات المنشورة</option>
              {groups.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      <div className={`chat-layout ${selectedThreadId ? 'has-selection' : 'no-selection'}`}>
        <div className="thread-list">
          {filteredThreads.length === 0 ? (
            <div className="card-soft">
              {threads.length === 0
                ? 'لا توجد محادثات بعد — قم بنشر مجموعة أولاً لتفعيل الشات.'
                : 'لا توجد محادثات مطابقة للاسم الذي تبحث عنه 🔍'}
            </div>
          ) : (
            filteredThreads.map((t) => {
              const isUnread = Number(t.unreadCount || 0) > 0;
              return (
                <button
                  type="button"
                  key={t.assignmentId}
                  className={`thread-item ${selectedThreadId === t.assignmentId ? 'active' : ''} ${
                    isUnread ? 'unread' : ''
                  }`}
                  onClick={() => selectThread(t.assignmentId, true)}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6, marginBottom: 4 }}>
                    <span className="badge badge-approved" style={{ fontSize: '0.72rem' }}>
                      {t.groupName}
                    </span>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      {isUnread ? (
                        <span className="unread-badge">{t.unreadCount} جديد</span>
                      ) : t.messageCount > 0 ? (
                        <span style={{ fontSize: '0.72rem', color: 'var(--emerald)', fontWeight: 700 }}>
                          ✓ مقروء
                        </span>
                      ) : null}
                      <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                        {t.messageCount} رسالة
                      </span>
                    </div>
                  </div>
                  <div style={{ fontWeight: isUnread ? 900 : 700, fontSize: '0.92rem' }}>
                    {t.isSelfReceiver && !t.revealed ? (
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, flexWrap: 'wrap' }}>
                        <EyeOff size={14} color="#c81e32" />
                        <span>هديتك إنت</span>
                        <span style={{ color: 'var(--crimson)', fontWeight: 900 }}>←</span>
                        <bdi>{t.receiverName}</bdi>
                      </span>
                    ) : (
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, flexWrap: 'wrap' }}>
                        <bdi>{t.giverName}</bdi>
                        <span style={{ color: 'var(--crimson)', fontWeight: 900 }}>←</span>
                        <bdi>{t.receiverName}</bdi>
                      </span>
                    )}
                  </div>
                  {t.lastMessage && (
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6, marginTop: 4 }}>
                      <div
                        className="thread-preview"
                        style={{
                          fontSize: '0.8rem',
                          color: isUnread ? 'var(--text-dark)' : 'var(--text-muted)',
                          fontWeight: isUnread ? 700 : 400,
                          whiteSpace: 'nowrap',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                        }}
                      >
                        <strong>{t.lastMessage.display_sender_name}:</strong> {t.lastMessage.body}
                      </div>
                      <span style={{ fontSize: '0.72rem', color: '#888', flexShrink: 0 }}>
                        {formatTime(t.lastMessage.created_at)}
                      </span>
                    </div>
                  )}
                </button>
              );
            })
          )}
        </div>

        <ChatRoom
          assignmentId={selectedThreadId}
          mode="admin"
          revealOwnSanta={selectedThread ? revealedIds.includes(selectedThread.assignmentId) : false}
          onToggleReveal={() => selectedThread && toggleRevealThread(selectedThread.assignmentId)}
          onBack={() => {
            if (popNavOrReplace && (navState?.__depth || 0) > 0) {
              popNavOrReplace((s) => Boolean(s.santaThreadId), { santaThreadId: null });
            } else {
              selectThread(null, false);
            }
          }}
          onRead={loadChats}
          onMessageSent={loadChats}
        />
      </div>
    </div>
  );
}
