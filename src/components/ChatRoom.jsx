import React, { useEffect, useRef, useState } from 'react';
import { Send, Eye, ShieldAlert, ArrowRight } from 'lucide-react';
import { apiRequest, formatTime, subscribeAppEvents } from '../api';

const ADMIN_ICEBREAKERS = [
  'أهلاً بكم! أنا Santa Claus 🎅 جيت أساعدكم تبدأوا الكلام — تحبوا تسألوا عن إيه بخصوص الهدية؟',
  'تلميح لطيف من Santa Claus ✨: راجعوا قائمة الأمنيات ومقاسات اللبس والألوان المفضلة!',
  'يلا يا شباب شبين الكوم! متنسوش تفكروا بعض بموعد تسليم الهدايا 🎁🎄',
];

export default function ChatRoom({
  assignmentId,
  mode = 'participant',
  revealOwnSanta = false,
  onToggleReveal,
  onMessageSent,
  onRead,
  onBack,
}) {
  const [thread, setThread] = useState(null);
  const [messages, setMessages] = useState([]);
  const [partnerLastReadId, setPartnerLastReadId] = useState(0);
  const [text, setText] = useState('');
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const messagesContainerRef = useRef(null);
  const chatBoxRef = useRef(null);

  const loadMessages = async () => {
    if (!assignmentId) return;
    try {
      const data = await apiRequest(
        `/chat/threads/${assignmentId}/messages?mode=${mode}&reveal=${revealOwnSanta ? '1' : '0'}&markRead=1`
      );
      setThread(data.thread);
      setMessages(data.messages);
      setPartnerLastReadId(Number(data.partnerLastReadId || 0));
      setError('');
      onRead?.();
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!assignmentId) {
      setThread(null);
      setMessages([]);
      setPartnerLastReadId(0);
      setLoading(false);
      return;
    }
    setLoading(true);
    loadMessages();
  }, [assignmentId, mode, revealOwnSanta]);

  useEffect(() => {
    if (!assignmentId) return undefined;
    const unsub = subscribeAppEvents({
      onMessage: (ev) => {
        if (Number(ev.assignmentId) === Number(assignmentId)) {
          loadMessages();
        }
      },
      onReadReceipt: (ev) => {
        if (Number(ev.assignmentId) === Number(assignmentId) && ev.type === 'circle_participant') {
          apiRequest(
            `/chat/threads/${assignmentId}/messages?mode=${mode}&reveal=${revealOwnSanta ? '1' : '0'}`
          )
            .then((data) => setPartnerLastReadId(Number(data.partnerLastReadId || 0)))
            .catch(() => {});
        }
      },
    });
    return unsub;
  }, [assignmentId, mode, revealOwnSanta]);

  const lastMsgId = messages.length > 0 ? messages[messages.length - 1].id : null;

  useEffect(() => {
    if (loading) return;
    requestAnimationFrame(() => {
      const el = messagesContainerRef.current;
      if (el) {
        el.scrollTop = el.scrollHeight;
      }
      if (window.innerWidth <= 820 && chatBoxRef.current && assignmentId) {
        chatBoxRef.current.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }
    });
  }, [assignmentId, loading, messages.length, lastMsgId]);

  const sendMessage = async (bodyToSend) => {
    const clean = (bodyToSend ?? text).trim();
    if (!clean) return;
    setSending(true);
    setError('');
    try {
      await apiRequest(`/chat/threads/${assignmentId}/messages`, {
        method: 'POST',
        body: { body: clean, mode },
      });
      if (bodyToSend === undefined) setText('');
      await loadMessages();
      onMessageSent?.();
    } catch (err) {
      setError(err.message);
    } finally {
      setSending(false);
    }
  };

  if (!assignmentId) {
    return (
      <div className="chat-box" style={{ justifyContent: 'center', alignItems: 'center', padding: 24, textAlign: 'center' }}>
        <p style={{ color: 'var(--text-muted)' }}>اختر محادثة من القائمة لبدء الشات 🎅💬</p>
      </div>
    );
  }

  return (
    <div ref={chatBoxRef} className="chat-box">
      <div className="chat-header">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
          {onBack && (
            <button
              type="button"
              className="btn btn-sm btn-outline chat-back-btn"
              onClick={onBack}
              title="رجوع"
            >
              <ArrowRight size={15} />
              رجوع
            </button>
          )}
          <div style={{ minWidth: 0 }}>
            <div style={{ fontWeight: 800, fontSize: '1rem' }}>
              {mode === 'admin' && thread ? (
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                  <bdi>{thread.giverName}</bdi>
                  <span style={{ color: 'var(--crimson)', fontWeight: 900 }}>←</span>
                  <bdi>{thread.receiverName}</bdi>
                </span>
              ) : thread?.myRole === 'giver' ? (
                <>هدية لـ <bdi>{thread.partnerName}</bdi></>
              ) : (
                'Secret Santa 🎁'
              )}
            </div>
            {thread && (
              <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                {mode === 'admin' && thread.groupName ? `${thread.groupName} • ` : ''}
                {mode === 'admin' ? (
                  <>
                    <bdi>{thread.giverName}</bdi> هيجيب هدية لـ <bdi>{thread.receiverName}</bdi> • تشارك الآن باسم: Santa Claus 🎅
                  </>
                ) : thread.myRole === 'giver' ? (
                  'رسائلك تظهر له باسم: Secret Santa'
                ) : (
                  'رسائل السيكرت سانتا مخفية باسم: Secret Santa'
                )}
              </div>
            )}
          </div>
        </div>

        {mode === 'admin' && thread?.isSelfReceiver && onToggleReveal && (
          <button
            type="button"
            className="btn btn-sm btn-outline"
            onClick={onToggleReveal}
            title="حماية من حرق المفاجأة"
          >
            {revealOwnSanta ? (
              <>
                <ShieldAlert size={14} />
                إخفاء السيكرت سانتا بتاعي
              </>
            ) : (
              <>
                <Eye size={14} />
                إظهار (تنبيه: دي هديتك إنت!)
              </>
            )}
          </button>
        )}
      </div>

      <div ref={messagesContainerRef} className="chat-messages">
        {loading && <p style={{ textAlign: 'center', color: 'var(--text-muted)' }}>جاري تحميل الرسائل...</p>}
        {error && <div className="alert alert-error">{error}</div>}
        {!loading && messages.length === 0 && (
          <div style={{ textAlign: 'center', margin: 'auto', color: 'var(--text-muted)', maxWidth: 360 }}>
            <p style={{ fontSize: '1.05rem', fontWeight: 700, marginBottom: 6 }}>لا توجد رسائل بعد 🎄</p>
            <p style={{ fontSize: '0.86rem' }}>
              {mode === 'admin'
                ? 'ابدأ الحوار كـ Santa Claus لمساعدة الطرفين على كسر الجليد!'
                : 'ابعت أول رسالة واسأل عن تفاصيل الهدية أو ابعت تحية سرية!'}
            </p>
          </div>
        )}

        {(() => {
          const mineMsgs = messages.filter((msg) => msg.is_mine);
          const lastMineId = mineMsgs.length > 0 ? mineMsgs[mineMsgs.length - 1].id : null;
          return messages.map((m) => {
            const isSanta = m.sender_role === 'santa_claus';
            const rowClass = isSanta ? 'santa' : m.is_mine ? 'mine' : 'other';
            const showReceipt = m.is_mine && m.id === lastMineId;
            const isReadByOther = Number(m.id) <= Number(partnerLastReadId || 0);
            return (
              <div key={m.id} className={`msg-row ${rowClass}`}>
                <div className="msg-sender">
                  {isSanta ? '🎅 Santa Claus' : m.display_sender_name} • {formatTime(m.created_at)}
                </div>
                <div className="msg-bubble">{m.body}</div>
                {showReceipt && (
                  <div
                    style={{
                      fontSize: '0.72rem',
                      marginTop: 2,
                      color: isReadByOther ? 'var(--emerald)' : 'var(--text-muted)',
                      fontWeight: isReadByOther ? 700 : 500,
                      textAlign: 'left',
                    }}
                  >
                    {isReadByOther
                      ? mode === 'admin'
                        ? '✓✓ قرأها أحد الطرفين'
                        : '✓✓ تم القراءة'
                      : '✓ تم الإرسال — لم تُفتح بعد'}
                  </div>
                )}
              </div>
            );
          });
        })()}
      </div>

      {mode === 'admin' && (
        <div style={{ padding: '8px 12px', background: '#fffaf0', borderTop: '1px solid var(--border)', display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {ADMIN_ICEBREAKERS.map((hint, idx) => (
            <button
              key={idx}
              type="button"
              className="chip"
              style={{ fontSize: '0.75rem', padding: '4px 10px' }}
              onClick={() => setText(hint)}
            >
              تلميح {idx + 1} 🎅
            </button>
          ))}
        </div>
      )}

      <form
        className="chat-input-bar"
        onSubmit={(e) => {
          e.preventDefault();
          sendMessage();
        }}
      >
        <input
          type="text"
          className="form-control"
          placeholder={
            mode === 'admin'
              ? 'اكتب رسالة باسم Santa Claus...'
              : thread?.myRole === 'giver'
              ? `اكتب رسالة لـ ${thread.partnerName} (هتظهرله باسم Secret Santa)...`
              : 'اكتب رد للسيكرت سانتا الخاص بك...'
          }
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
        <button type="submit" className="btn btn-primary" disabled={sending || !text.trim()}>
          <Send size={17} />
          إرسال
        </button>
      </form>
    </div>
  );
}
