import React, { useEffect, useRef, useState } from 'react';
import { Clock, RefreshCw, XCircle, Save, MessageCircle, Send } from 'lucide-react';
import { apiRequest, formatTime, subscribeAppEvents } from '../api';
import WishlistEditor from './WishlistEditor';

export default function PendingScreen({ user, onRefreshUser, navIntent }) {
  const [wishlist, setWishlist] = useState(user.wishlist || { items: [], notes: '' });
  const [saving, setSaving] = useState(false);
  const [checking, setChecking] = useState(false);
  const [notice, setNotice] = useState('');

  // Pre-approval direct messages with admin
  const [adminMessages, setAdminMessages] = useState([]);
  const [staffLastReadId, setStaffLastReadId] = useState(0);
  const [replyText, setReplyText] = useState('');
  const [sendingReply, setSendingReply] = useState(false);
  const [chatErr, setChatErr] = useState('');
  const msgListRef = useRef(null);

  const loadMessages = async () => {
    try {
      const data = await apiRequest('/my/admin-messages?markRead=1');
      setAdminMessages(data.messages || []);
      setStaffLastReadId(Number(data.staffLastReadId || 0));
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    loadMessages();
    const unsub = subscribeAppEvents({
      onPreApprovalMessage: () => loadMessages(),
      onReadReceipt: (ev) => {
        if (ev?.type === 'dm_staff') {
          setStaffLastReadId((prev) => Math.max(prev, Number(ev.lastReadMessageId || 0)));
        }
      },
      onUserApproved: () => {
        apiRequest('/auth/me')
          .then((data) => onRefreshUser(data.user))
          .catch(() => {});
      },
    });
    return unsub;
  }, []);

  const lastAdminMsgId =
    adminMessages.length > 0 ? adminMessages[adminMessages.length - 1].id : null;

  useEffect(() => {
    requestAnimationFrame(() => {
      if (msgListRef.current) {
        msgListRef.current.scrollTop = msgListRef.current.scrollHeight;
      }
    });
  }, [adminMessages.length, lastAdminMsgId]);

  useEffect(() => {
    if (navIntent?.open === 'pending_chat') {
      loadMessages();
    }
  }, [navIntent?.seq]);

  const handleCheck = async () => {
    setChecking(true);
    setNotice('');
    try {
      const data = await apiRequest('/auth/me');
      onRefreshUser(data.user);
      if (data.user.status === 'pending') {
        setNotice('حسابك ما زال في الانتظار، جرب تاني بعد شوية بعد موافقة الأدمن.');
      }
    } catch (err) {
      setNotice(err.message);
    } finally {
      setChecking(false);
    }
  };

  const handleSaveWishlist = async () => {
    setSaving(true);
    setNotice('');
    try {
      const data = await apiRequest('/auth/me', {
        method: 'PUT',
        body: { wishlist },
      });
      onRefreshUser(data.user);
      setNotice('تم تحديث قائمة أمنياتك بنجاح ✨');
    } catch (err) {
      setNotice(err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleSendReply = async (e) => {
    e.preventDefault();
    const clean = replyText.trim();
    if (!clean) return;
    setSendingReply(true);
    setChatErr('');
    try {
      await apiRequest('/my/admin-messages', {
        method: 'POST',
        body: { body: clean },
      });
      setReplyText('');
      await loadMessages();
    } catch (err) {
      setChatErr(err.message);
    } finally {
      setSendingReply(false);
    }
  };

  const messagesSection = (
    <div
      className="card"
      style={{
        marginBottom: 20,
        borderColor: adminMessages.length > 0 ? '#e5a93c' : 'var(--border)',
        background: adminMessages.length > 0 ? '#fffdf6' : 'var(--card-bg)',
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginBottom: 10 }}>
        <h3 style={{ margin: 0, display: 'flex', alignItems: 'center', gap: 8 }}>
          <MessageCircle size={20} color="#c81e32" />
          رسائل من إدارة Secret Santa
        </h3>
        {adminMessages.length > 0 && (
          <span className="badge badge-santa">{adminMessages.length} رسالة</span>
        )}
      </div>

      <div
        ref={msgListRef}
        style={{
          maxHeight: 260,
          overflowY: 'auto',
          padding: 12,
          borderRadius: 12,
          background: '#fbf9f4',
          border: '1px solid var(--border)',
          display: 'flex',
          flexDirection: 'column',
          gap: 10,
          marginBottom: 10,
        }}
      >
        {adminMessages.length === 0 ? (
          <div style={{ textAlign: 'center', color: 'var(--text-muted)', fontSize: '0.88rem', padding: '12px 0' }}>
            لا توجد رسائل من الأدمن حتى الآن — لو حابب تبعت استفسار لإدارة اللعبة اكتب رسالتك هنا 👇
          </div>
        ) : (
          (() => {
            const mineMsgs = adminMessages.filter((msg) => msg.is_mine);
            const lastMineId = mineMsgs.length > 0 ? mineMsgs[mineMsgs.length - 1].id : null;
            return adminMessages.map((m) => {
              const showReceipt = m.is_mine && m.id === lastMineId;
              const isReadByStaff = Number(m.id) <= Number(staffLastReadId || 0);
              return (
                <div key={m.id} className={`msg-row ${m.is_mine ? 'mine' : 'other'}`}>
                  <div className="msg-sender">
                    {m.display_sender_name} • {formatTime(m.created_at)}
                  </div>
                  <div className="msg-bubble">{m.body}</div>
                  {showReceipt && (
                    <div
                      style={{
                        fontSize: '0.72rem',
                        marginTop: 2,
                        color: isReadByStaff ? 'var(--emerald)' : 'var(--text-muted)',
                        fontWeight: isReadByStaff ? 700 : 500,
                        textAlign: 'left',
                      }}
                    >
                      {isReadByStaff ? '✓✓ قرأتها الإدارة' : '✓ أُرسلت — لم تُفتح بعد'}
                    </div>
                  )}
                </div>
              );
            });
          })()
        )}
      </div>

      {chatErr && <div className="alert alert-error">{chatErr}</div>}

      <form onSubmit={handleSendReply} style={{ display: 'flex', gap: 8 }}>
        <input
          type="text"
          className="form-control"
          placeholder="اكتب رد أو استفسار لإدارة اللعبة..."
          value={replyText}
          onChange={(e) => setReplyText(e.target.value)}
        />
        <button type="submit" className="btn btn-primary" disabled={sendingReply || !replyText.trim()}>
          <Send size={16} />
          إرسال
        </button>
      </form>
    </div>
  );

  if (user.status === 'rejected') {
    return (
      <div style={{ maxWidth: 680, margin: '20px auto' }}>
        <div className="card" style={{ textAlign: 'center', marginBottom: 20 }}>
          <XCircle size={54} color="#c81e32" style={{ marginBottom: 10 }} />
          <h2>تم رفض طلب الانضمام</h2>
          <p style={{ color: 'var(--text-muted)' }}>
            للأسف لم يتم قبول طلبك للمشاركة في لعبة Secret Santa شباب شبين الكوم حالياً. تقدر تتواصل مع أحد الأدمن من هنا لو في أي استفسار.
          </p>
        </div>
        {messagesSection}
      </div>
    );
  }

  return (
    <div style={{ maxWidth: 680, margin: '0 auto' }}>
      <div className="card" style={{ textAlign: 'center', marginBottom: 20 }}>
        <Clock size={54} color="#e5a93c" style={{ marginBottom: 10 }} />
        <h2 style={{ marginTop: 0 }}>أهلاً {user.name} — حسابك في قائمة الانتظار ⏳</h2>
        <p style={{ color: 'var(--text-muted)', lineHeight: 1.7 }}>
          تم استلام تسجيلك بنجاح! حسابك الآن في انتظار موافقة أحد المسؤولين عن{' '}
          <strong>Secret Santa — شباب شبين الكوم</strong>، وبعدها سيتم إضافتك للمجموعة وظهور الشخص اللي هتجبله هدية.
        </p>

        {notice && <div className="alert alert-info">{notice}</div>}

        <button className="btn btn-primary" onClick={handleCheck} disabled={checking}>
          <RefreshCw size={17} />
          {checking ? 'جاري التحقق...' : 'تحديث حالة الموافقة'}
        </button>
      </div>

      {messagesSection}

      <div className="card">
        <h3 style={{ marginTop: 0 }}>تقدر تعدل قائمة أمنياتك أثناء الانتظار 🎁</h3>
        <WishlistEditor value={wishlist} onChange={setWishlist} />
        <div style={{ marginTop: 16 }}>
          <button className="btn btn-emerald" onClick={handleSaveWishlist} disabled={saving}>
            <Save size={17} />
            {saving ? 'جاري الحفظ...' : 'حفظ التعديلات'}
          </button>
        </div>
      </div>
    </div>
  );
}
