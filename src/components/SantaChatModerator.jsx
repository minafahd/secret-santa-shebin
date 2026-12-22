import React, { useEffect, useState } from 'react';
import { EyeOff, Search, X } from 'lucide-react';
import { apiRequest, formatTime, normalizeArabicSearch, subscribeChatStream } from '../api';
import ChatRoom from './ChatRoom';

export default function SantaChatModerator({ navIntent }) {
  const [threads, setThreads] = useState([]);
  const [groups, setGroups] = useState([]);
  const [selectedThreadId, setSelectedThreadId] = useState(null);
  const [revealedIds, setRevealedIds] = useState([]);
  const [groupFilter, setGroupFilter] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [error, setError] = useState('');

  const loadChats = async () => {
    try {
      const res = await apiRequest(`/admin/chats?revealIds=${revealedIds.join(',')}`);
      setThreads(res.threads || []);
      setGroups(res.groups || []);
      setError('');
      if (res.threads?.length > 0) {
        setSelectedThreadId((prev) => prev || (navIntent?.threadId ? navIntent.threadId : res.threads[0].assignmentId));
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
      setSelectedThreadId(navIntent.threadId);
      loadChats();
    }
  }, [navIntent?.seq]);

  useEffect(() => {
    const unsub = subscribeChatStream(() => {
      apiRequest(`/admin/chats?revealIds=${revealedIds.join(',')}`)
        .then((res) => {
          setThreads(res.threads || []);
          setGroups(res.groups || []);
        })
        .catch(() => {});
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

      <div className="card" style={{ marginBottom: 16, padding: 14 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
          <div>
            <strong>🎅 غرفة Santa Claus للشات:</strong>{' '}
            <span style={{ fontSize: '0.88rem', color: 'var(--text-muted)' }}>
              تقدر تدخل أي محادثة بين الطرفين وتفتح حوار أو تبعت تلميحات باسم <strong>Santa Claus</strong> (جميع مسؤولي الشات والأدمن يظهرون بنفس اسم Santa Claus).
            </span>
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            <div style={{ position: 'relative', minWidth: 230, flex: 1 }}>
              <Search
                size={16}
                style={{
                  position: 'absolute',
                  right: 12,
                  top: '50%',
                  transform: 'translateY(-50%)',
                  color: 'var(--text-muted)',
                  pointerEvents: 'none',
                }}
              />
              <input
                type="text"
                className="form-control"
                style={{ paddingRight: 36, paddingLeft: searchQuery ? 32 : 12 }}
                placeholder="ابحث بالاسم للوصول للشات..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="مسح البحث"
                  style={{
                    position: 'absolute',
                    left: 8,
                    top: '50%',
                    transform: 'translateY(-50%)',
                    background: 'none',
                    border: 'none',
                    cursor: 'pointer',
                    color: 'var(--text-muted)',
                    display: 'inline-flex',
                    padding: 2,
                  }}
                >
                  <X size={15} />
                </button>
              )}
            </div>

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

      <div className="chat-layout">
        <div className="thread-list">
          {filteredThreads.length === 0 ? (
            <div className="card-soft">
              {threads.length === 0
                ? 'لا توجد محادثات بعد — قم بنشر مجموعة أولاً لتفعيل الشات.'
                : 'لا توجد محادثات مطابقة للاسم الذي تبحث عنه 🔍'}
            </div>
          ) : (
            filteredThreads.map((t) => (
              <button
                type="button"
                key={t.assignmentId}
                className={`thread-item ${selectedThreadId === t.assignmentId ? 'active' : ''}`}
                onClick={() => setSelectedThreadId(t.assignmentId)}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
                  <span className="badge badge-approved" style={{ fontSize: '0.72rem' }}>
                    {t.groupName}
                  </span>
                  <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                    {t.messageCount} رسالة
                  </span>
                </div>
                <div style={{ fontWeight: 800, fontSize: '0.92rem' }}>
                  {t.isSelfReceiver && !t.revealed ? (
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                      <EyeOff size={14} color="#c81e32" /> هديتك إنت ➔ {t.receiverName}
                    </span>
                  ) : (
                    `${t.giverName} ➔ ${t.receiverName}`
                  )}
                </div>
                {t.lastMessage && (
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6, marginTop: 4 }}>
                    <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      <strong>{t.lastMessage.display_sender_name}:</strong> {t.lastMessage.body}
                    </div>
                    <span style={{ fontSize: '0.72rem', color: '#888', flexShrink: 0 }}>
                      {formatTime(t.lastMessage.created_at)}
                    </span>
                  </div>
                )}
              </button>
            ))
          )}
        </div>

        <ChatRoom
          assignmentId={selectedThreadId}
          mode="admin"
          revealOwnSanta={selectedThread ? revealedIds.includes(selectedThread.assignmentId) : false}
          onToggleReveal={() => selectedThread && toggleRevealThread(selectedThread.assignmentId)}
          onMessageSent={loadChats}
        />
      </div>
    </div>
  );
}
