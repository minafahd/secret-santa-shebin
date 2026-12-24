import React, { useEffect, useRef, useState } from 'react';
import {
  Gift,
  MessageCircle,
  User,
  Sparkles,
  Calendar,
  Save,
  CheckCircle2,
  KeyRound,
  Send,
  ArrowRight,
  Shield,
} from 'lucide-react';
import { apiRequest, formatAge, formatGender, formatTime, subscribeAppEvents } from '../api';
import ChatRoom from './ChatRoom';
import WishlistEditor from './WishlistEditor';
import AnnouncementsBox from './AnnouncementsBox';

export default function ParticipantView({
  user,
  onRefreshUser,
  navIntent,
  navState,
  pushNav,
  replaceNav,
  popNavOrReplace,
}) {
  const [localTab, setLocalTab] = useState('matches'); // 'matches' | 'chat' | 'profile'
  const [matchesData, setMatchesData] = useState({ matches: [], draftGroups: [] });
  const [threads, setThreads] = useState([]);
  const [adminMessages, setAdminMessages] = useState([]);
  const [adminUnreadCount, setAdminUnreadCount] = useState(0);
  const [adminStaffLastReadId, setAdminStaffLastReadId] = useState(0);
  const [adminReplyText, setAdminReplyText] = useState('');
  const [sendingAdminReply, setSendingAdminReply] = useState(false);
  const [adminChatErr, setAdminChatErr] = useState('');
  const adminMsgListRef = useRef(null);
  const adminChatBoxRef = useRef(null);
  const [localThreadId, setLocalThreadId] = useState(null);
  const [loading, setLoading] = useState(true);

  const tab = navState?.participantTab ?? localTab;
  const selectedThreadId = navState?.participantThreadId ?? localThreadId;
  const setTab = (nextTab) => {
    setLocalTab(nextTab);
    if (pushNav) pushNav({ participantTab: nextTab });
  };
  const setSelectedThreadId = (nextId, push = true) => {
    setLocalThreadId(nextId);
    if (push && pushNav) pushNav({ participantThreadId: nextId });
    else if (!push && replaceNav) replaceNav({ participantThreadId: nextId });
  };

  // Profile form
  const [profileName, setProfileName] = useState(user.name);
  const [profileBirthDate, setProfileBirthDate] = useState(user.birth_date);
  const [profileGender, setProfileGender] = useState(user.gender);
  const [wishlist, setWishlist] = useState(user.wishlist || { items: [], notes: '' });
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileMsg, setProfileMsg] = useState('');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [savingPassword, setSavingPassword] = useState(false);
  const [passwordMsg, setPasswordMsg] = useState('');
  const [passwordErr, setPasswordErr] = useState('');

  const loadAdminMessages = async (markRead = false) => {
    try {
      const res = await apiRequest(`/my/admin-messages${markRead ? '?markRead=1' : ''}`);
      setAdminMessages(res.messages || []);
      setAdminUnreadCount(Number(res.unreadCount || 0));
      setAdminStaffLastReadId(Number(res.staffLastReadId || 0));
    } catch {
      // ignore
    }
  };

  const markAdminMessagesRead = async () => {
    try {
      await apiRequest('/my/admin-messages/read', { method: 'POST' });
      setAdminUnreadCount(0);
    } catch {
      // ignore
    }
  };

  const loadData = async () => {
    try {
      const [m, t, am] = await Promise.all([
        apiRequest('/my/matches'),
        apiRequest('/chat/threads'),
        apiRequest('/my/admin-messages').catch(() => ({ messages: [], unreadCount: 0, staffLastReadId: 0 })),
      ]);
      setMatchesData(m);
      setThreads(t.threads);
      setAdminMessages(am.messages || []);
      setAdminUnreadCount(Number(am.unreadCount || 0));
      setAdminStaffLastReadId(Number(am.staffLastReadId || 0));
      if (!selectedThreadId) {
        if (navIntent?.open === 'pending_chat') {
          setSelectedThreadId('admin_dm', false);
        } else if (navIntent?.open === 'chat' && navIntent?.threadId) {
          setSelectedThreadId(navIntent.threadId, false);
        }
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  useEffect(() => {
    if (!navIntent) return;
    if (navIntent.open === 'chat') {
      setLocalTab('chat');
      if (navIntent.threadId) {
        setLocalThreadId(navIntent.threadId);
      }
      refreshThreads();
    } else if (navIntent.open === 'pending_chat') {
      setLocalTab('chat');
      setLocalThreadId('admin_dm');
      loadAdminMessages(true);
    } else if (navIntent.open === 'matches') {
      setLocalTab('matches');
      loadData();
    }
  }, [navIntent?.seq]);

  const refreshThreads = () => {
    apiRequest('/chat/threads').then((t) => setThreads(t.threads)).catch(() => {});
  };

  useEffect(() => {
    const isAdminDmOpen = tab === 'chat' && selectedThreadId === 'admin_dm';
    const unsub = subscribeAppEvents({
      onMessage: () => refreshThreads(),
      onPreApprovalMessage: () => loadAdminMessages(isAdminDmOpen),
      onReadReceipt: (ev) => {
        if (ev?.type === 'circle_participant') {
          refreshThreads();
        } else if (ev?.type === 'dm_member') {
          loadAdminMessages(false);
        } else if (ev?.type === 'dm_staff') {
          setAdminStaffLastReadId((prev) => Math.max(prev, Number(ev.lastReadMessageId || 0)));
        }
      },
    });
    return unsub;
  }, [tab, selectedThreadId]);

  const lastAdminMsgId =
    adminMessages.length > 0 ? adminMessages[adminMessages.length - 1].id : null;

  useEffect(() => {
    if (tab !== 'chat' || selectedThreadId !== 'admin_dm') return;
    if (adminUnreadCount > 0 || adminMessages.length > 0) {
      markAdminMessagesRead();
    }
    requestAnimationFrame(() => {
      if (adminMsgListRef.current) {
        adminMsgListRef.current.scrollTop = adminMsgListRef.current.scrollHeight;
      }
      if (window.innerWidth <= 820 && adminChatBoxRef.current) {
        adminChatBoxRef.current.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }
    });
  }, [tab, selectedThreadId, adminMessages.length, lastAdminMsgId]);

  const handleSendAdminReply = async (e) => {
    e.preventDefault();
    const clean = adminReplyText.trim();
    if (!clean) return;
    setSendingAdminReply(true);
    setAdminChatErr('');
    try {
      await apiRequest('/my/admin-messages', {
        method: 'POST',
        body: { body: clean },
      });
      setAdminReplyText('');
      await loadAdminMessages(true);
    } catch (err) {
      setAdminChatErr(err.message);
    } finally {
      setSendingAdminReply(false);
    }
  };

  const openChatThread = (assignmentId) => {
    setLocalThreadId(assignmentId);
    setLocalTab('chat');
    if (pushNav) {
      pushNav({ participantTab: 'chat', participantThreadId: assignmentId });
    }
  };

  const handleChatBack = () => {
    if (popNavOrReplace) {
      popNavOrReplace((s) => (s.__depth || 0) > 0, { participantTab: 'matches' });
    } else {
      setTab('matches');
    }
  };

  const handleSaveProfile = async (e) => {
    e.preventDefault();
    setSavingProfile(true);
    setProfileMsg('');
    try {
      const data = await apiRequest('/auth/me', {
        method: 'PUT',
        body: {
          name: profileName,
          birth_date: profileBirthDate,
          gender: profileGender,
          wishlist,
        },
      });
      onRefreshUser(data.user);
      setProfileMsg('تم حفظ بياناتك وقائمة أمنياتك بنجاح ✨');
    } catch (err) {
      setProfileMsg(err.message);
    } finally {
      setSavingProfile(false);
    }
  };

  const handleChangeOwnPassword = async (e) => {
    e.preventDefault();
    setSavingPassword(true);
    setPasswordMsg('');
    setPasswordErr('');
    try {
      await apiRequest('/auth/me', {
        method: 'PUT',
        body: { current_password: currentPassword, new_password: newPassword },
      });
      setCurrentPassword('');
      setNewPassword('');
      setPasswordMsg('تم تغيير كلمة المرور الخاصة بك بنجاح 🔐');
    } catch (err) {
      setPasswordErr(err.message);
    } finally {
      setSavingPassword(false);
    }
  };

  return (
    <div>
      <div className="subtabs">
        <button
          type="button"
          className={`subtab ${tab === 'matches' ? 'active' : ''}`}
          onClick={() => setTab('matches')}
        >
          <Gift size={17} />
          قرعتي والهدايا ({matchesData.matches.length})
        </button>
        {(() => {
          const totalUnread =
            threads.reduce((sum, t) => sum + Number(t.unreadCount || 0), 0) +
            Number(adminUnreadCount || 0);
          return (
            <button
              type="button"
              className={`subtab ${tab === 'chat' ? 'active' : ''}`}
              onClick={() => setTab('chat')}
            >
              <MessageCircle size={17} />
              الشات والمحادثات ({threads.length + 1})
              {totalUnread > 0 && <span className="unread-badge">{totalUnread} جديد</span>}
            </button>
          );
        })()}
        <button
          type="button"
          className={`subtab ${tab === 'profile' ? 'active' : ''}`}
          onClick={() => setTab('profile')}
        >
          <User size={17} />
          حسابي وقائمة الأمنيات
        </button>
      </div>

      {tab === 'matches' && (
        <div>
          <AnnouncementsBox />
          {adminMessages.length > 0 && (
            <div
              className="alert alert-info"
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                flexWrap: 'wrap',
                gap: 10,
              }}
            >
              <span>
                💬 لديك <strong>{adminMessages.length}</strong> رسالة في محادثتك مع{' '}
                <strong>إدارة Secret Santa</strong>
              </span>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => openChatThread('admin_dm')}
              >
                <MessageCircle size={15} />
                فتح شات الإدارة
              </button>
            </div>
          )}
          {loading ? (
            <div className="card">جاري تحميل بياناتك...</div>
          ) : matchesData.matches.length === 0 && matchesData.draftGroups.length === 0 ? (
            <div className="card" style={{ textAlign: 'center', padding: 36 }}>
              <Gift size={48} color="#c81e32" style={{ marginBottom: 10 }} />
              <h2 style={{ marginTop: 0 }}>حسابك معتمد وجاهز! 🎉</h2>
              <p style={{ color: 'var(--text-muted)', maxWidth: 520, margin: '0 auto 16px' }}>
                تمت الموافقة على حسابك بنجاح. بمجرد ما الأدمن يضيفك لمجموعة وينشر السيركل الخاص بيها، هيظهرلك هنا الشخص اللي هتجيبله هدية وقائمة أمنياته!
              </p>
              <button
                type="button"
                className="btn btn-gold"
                onClick={() => openChatThread('admin_dm')}
              >
                <MessageCircle size={17} />
                {adminMessages.length > 0
                  ? `متابعة الشات مع إدارة Secret Santa (${adminMessages.length})`
                  : 'التواصل مع إدارة Secret Santa'}
              </button>
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
              {matchesData.draftGroups.map((dg) => (
                <div key={dg.id} className="alert alert-info" style={{ marginBottom: 0 }}>
                  ⏳ أنت عضو في مجموعة <strong>{dg.name}</strong> — السيركل قيد التجهيز والمراجعة من الأدمن، وهيتنشر قريباً!
                </div>
              ))}

              {matchesData.matches.map((m) => (
                <div key={m.group.id} className="card">
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10, marginBottom: 16 }}>
                    <div>
                      <span className="badge badge-approved" style={{ marginBottom: 6 }}>
                        🎄 {m.group.name}
                      </span>
                      <h2 style={{ margin: 0 }}>قرعة Secret Santa جاهزة!</h2>
                    </div>
                    <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', fontSize: '0.85rem', color: 'var(--text-muted)' }}>
                      {m.group.budget && <span>💰 الميزانية: {m.group.budget}</span>}
                      {m.group.event_date && (
                        <span>
                          <Calendar size={14} style={{ verticalAlign: 'middle' }} /> موعد التبادل: {m.group.event_date}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="grid-2">
                    {/* Who you are buying a gift for */}
                    <div
                      className="card-soft"
                      style={{
                        border: '2px solid #c81e32',
                        background: 'linear-gradient(180deg, #fff9f9 0%, #fff 100%)',
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                        <span className="badge badge-santa">🎁 الشخص اللي هتجبله هدية</span>
                      </div>
                      <h3 style={{ margin: '6px 0 8px', fontSize: '1.35rem', color: '#9e1424' }}>
                        {m.givingTo.receiver.name}
                      </h3>
                      <p style={{ margin: '4px 0', fontSize: '0.9rem', color: 'var(--text-muted)' }}>
                        <strong>النوع:</strong> {formatGender(m.givingTo.receiver.gender)} •{' '}
                        <strong>الميلاد:</strong> {formatAge(m.givingTo.receiver.birth_date)}
                      </p>

                      <div style={{ marginTop: 12 }}>
                        <strong style={{ fontSize: '0.9rem' }}>✨ قائمة أمنياته:</strong>
                        {m.givingTo.receiver.wishlist.items.length > 0 ? (
                          <div className="chip-list" style={{ marginTop: 8 }}>
                            {m.givingTo.receiver.wishlist.items.map((item, idx) => (
                              <span key={idx} className="chip selected">
                                <Sparkles size={13} />
                                {item}
                              </span>
                            ))}
                          </div>
                        ) : (
                          <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>لم يضف عناصر محددة</p>
                        )}
                        {m.givingTo.receiver.wishlist.notes && (
                          <p style={{ marginTop: 8, fontSize: '0.86rem', background: '#fff', padding: 10, borderRadius: 10, border: '1px solid var(--border)' }}>
                            📝 {m.givingTo.receiver.wishlist.notes}
                          </p>
                        )}
                      </div>

                      <button
                        type="button"
                        className="btn btn-primary"
                        style={{ width: '100%', marginTop: 14 }}
                        onClick={() => openChatThread(m.givingTo.assignmentId)}
                      >
                        <MessageCircle size={17} />
                        فتح الشات مع {m.givingTo.receiver.name}
                      </button>
                    </div>

                    {/* Your Secret Santa chat */}
                    <div className="card-soft" style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
                      <div>
                        <span className="badge badge-admin">🎅 هديتك أنت</span>
                        <h3 style={{ margin: '10px 0 8px' }}>رسائل من Secret Santa</h3>
                        <p style={{ color: 'var(--text-muted)', fontSize: '0.92rem', lineHeight: 1.7 }}>
                          شخص من شباب المجموعة بيجيبلك هدية دلوقتي! تقدر تتكلم معاه في الشات السري لو بعتلك يسألك عن ذوقك أو مقاسك — هيظهرلك باسم{' '}
                          <strong>Secret Santa</strong> بدون ما تعرف هو مين.
                        </p>
                      </div>

                      {m.receivingFrom && (
                        <button
                          type="button"
                          className="btn btn-emerald"
                          style={{ width: '100%', marginTop: 14 }}
                          onClick={() => openChatThread(m.receivingFrom.assignmentId)}
                        >
                          <MessageCircle size={17} />
                          فتح شات Secret Santa 🎁
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {tab === 'chat' && (() => {
        const lastAdminMsg =
          adminMessages.length > 0 ? adminMessages[adminMessages.length - 1] : null;
        const adminThreadItem = {
          kind: 'admin_dm',
          key: 'admin_dm',
          sortTime: lastAdminMsg?.created_at || '',
        };
        const combinedThreads = [
          ...threads.map((t) => ({
            kind: 'circle',
            key: t.assignmentId,
            sortTime: t.lastMessage?.created_at || '',
            thread: t,
          })),
          adminThreadItem,
        ].sort((a, b) => {
          if (a.sortTime && b.sortTime) return b.sortTime.localeCompare(a.sortTime);
          if (a.sortTime) return -1;
          if (b.sortTime) return 1;
          return a.kind === 'circle' ? -1 : 1;
        });

        return (
          <div className={`chat-layout ${selectedThreadId ? 'has-selection' : 'no-selection'}`}>
            <div className="thread-list">
              {combinedThreads.map((item) => {
                if (item.kind === 'admin_dm') {
                  const isAdminUnread = Number(adminUnreadCount || 0) > 0;
                  return (
                    <button
                      type="button"
                      key="admin_dm"
                      className={`thread-item ${selectedThreadId === 'admin_dm' ? 'active' : ''} ${
                        isAdminUnread ? 'unread' : ''
                      }`}
                      onClick={() => setSelectedThreadId('admin_dm')}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6, marginBottom: 4 }}>
                        <strong style={{ fontSize: '0.94rem', fontWeight: isAdminUnread ? 900 : 700, display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                          <Shield size={15} color="#c81e32" />
                          إدارة Secret Santa 🎅
                        </strong>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                          {isAdminUnread ? (
                            <span className="unread-badge">{adminUnreadCount} جديد</span>
                          ) : adminMessages.length > 0 ? (
                            <span style={{ fontSize: '0.72rem', color: 'var(--emerald)', fontWeight: 700 }}>
                              ✓ مقروء
                            </span>
                          ) : null}
                          <span className="badge badge-admin" style={{ fontSize: '0.7rem' }}>
                            الإدارة
                          </span>
                        </div>
                      </div>
                      <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)', marginBottom: 4 }}>
                        تواصل مباشر مع إدارة اللعبة
                      </div>
                      {lastAdminMsg ? (
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                          <div
                            className="thread-preview"
                            style={{
                              fontSize: '0.82rem',
                              color: isAdminUnread ? 'var(--text-dark)' : '#555',
                              fontWeight: isAdminUnread ? 700 : 400,
                              whiteSpace: 'nowrap',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                            }}
                          >
                            <strong>{lastAdminMsg.display_sender_name}:</strong> {lastAdminMsg.body}
                          </div>
                          <span style={{ fontSize: '0.72rem', color: '#888', flexShrink: 0 }}>
                            {formatTime(lastAdminMsg.created_at)}
                          </span>
                        </div>
                      ) : (
                        <div style={{ fontSize: '0.78rem', color: '#888' }}>
                          ابعت استفسارك لإدارة اللعبة...
                        </div>
                      )}
                    </button>
                  );
                }

                const t = item.thread;
                const isThreadUnread = Number(t.unreadCount || 0) > 0;
                return (
                  <button
                    type="button"
                    key={t.assignmentId}
                    className={`thread-item ${selectedThreadId === t.assignmentId ? 'active' : ''} ${
                      isThreadUnread ? 'unread' : ''
                    }`}
                    onClick={() => setSelectedThreadId(t.assignmentId)}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6, marginBottom: 4 }}>
                      <strong style={{ fontSize: '0.94rem', fontWeight: isThreadUnread ? 900 : 700 }}>{t.title}</strong>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        {isThreadUnread ? (
                          <span className="unread-badge">{t.unreadCount} جديد</span>
                        ) : t.messageCount > 0 ? (
                          <span style={{ fontSize: '0.72rem', color: 'var(--emerald)', fontWeight: 700 }}>
                            ✓ مقروء
                          </span>
                        ) : null}
                        <span className="badge badge-approved" style={{ fontSize: '0.7rem' }}>
                          {t.groupName}
                        </span>
                      </div>
                    </div>
                    <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)', marginBottom: 4 }}>
                      {t.subtitle}
                    </div>
                    {t.lastMessage ? (
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                        <div
                          className="thread-preview"
                          style={{
                            fontSize: '0.82rem',
                            color: isThreadUnread ? 'var(--text-dark)' : '#555',
                            fontWeight: isThreadUnread ? 700 : 400,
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
                    ) : (
                      <div style={{ fontSize: '0.78rem', color: '#888' }}>ابدأ المحادثة الآن...</div>
                    )}
                  </button>
                );
              })}
            </div>

            {selectedThreadId === 'admin_dm' ? (
              <div ref={adminChatBoxRef} className="chat-box">
                <div className="chat-header">
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                    <button
                      type="button"
                      className="btn btn-sm btn-outline chat-back-btn"
                      onClick={handleChatBack}
                      title="رجوع"
                    >
                      <ArrowRight size={15} />
                      رجوع
                    </button>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontWeight: 800, fontSize: '1rem' }}>
                        🎅 إدارة Secret Santa
                      </div>
                      <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                        تواصل مباشر مع إدارة اللعبة — مستمر معك قبل وبعد الموافقة
                      </div>
                    </div>
                  </div>
                </div>

                <div ref={adminMsgListRef} className="chat-messages">
                  {adminMessages.length === 0 ? (
                    <div style={{ textAlign: 'center', margin: 'auto', color: 'var(--text-muted)', maxWidth: 360 }}>
                      <p style={{ fontSize: '1.05rem', fontWeight: 700, marginBottom: 6 }}>
                        تواصل مع إدارة Secret Santa 💬
                      </p>
                      <p style={{ fontSize: '0.86rem' }}>
                        لو عندك أي سؤال أو استفسار لإدارة اللعبة ابعت رسالتك هنا وهنرد عليك فوراً!
                      </p>
                    </div>
                  ) : (
                    (() => {
                      const mineMsgs = adminMessages.filter((msg) => msg.is_mine);
                      const lastMineId = mineMsgs.length > 0 ? mineMsgs[mineMsgs.length - 1].id : null;
                      return adminMessages.map((m) => {
                        const showReceipt = m.is_mine && m.id === lastMineId;
                        const isReadByStaff = Number(m.id) <= Number(adminStaffLastReadId || 0);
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

                {adminChatErr && (
                  <div className="alert alert-error" style={{ margin: '0 12px 8px' }}>
                    {adminChatErr}
                  </div>
                )}

                <form className="chat-input-bar" onSubmit={handleSendAdminReply}>
                  <input
                    type="text"
                    className="form-control"
                    placeholder="اكتب رسالتك لإدارة Secret Santa..."
                    value={adminReplyText}
                    onChange={(e) => setAdminReplyText(e.target.value)}
                  />
                  <button
                    type="submit"
                    className="btn btn-primary"
                    disabled={sendingAdminReply || !adminReplyText.trim()}
                  >
                    <Send size={17} />
                    {sendingAdminReply ? 'جاري الإرسال...' : 'إرسال'}
                  </button>
                </form>
              </div>
            ) : (
              <ChatRoom
                assignmentId={selectedThreadId}
                mode="participant"
                onRead={refreshThreads}
                onMessageSent={refreshThreads}
                onBack={handleChatBack}
              />
            )}
          </div>
        );
      })()}

      {tab === 'profile' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 18, maxWidth: 720 }}>
          <div className="card">
            <h2 style={{ marginTop: 0 }}>ملفي الشخصي وقائمة الأمنيات</h2>
            {profileMsg && (
              <div className="alert alert-success" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <CheckCircle2 size={18} />
                {profileMsg}
              </div>
            )}
            <form onSubmit={handleSaveProfile}>
              <div className="grid-2">
                <div className="form-group">
                  <label className="form-label">الاسم</label>
                  <input
                    type="text"
                    className="form-control"
                    value={profileName}
                    onChange={(e) => setProfileName(e.target.value)}
                  />
                </div>
                <div className="form-group">
                  <label className="form-label">تاريخ الميلاد</label>
                  <input
                    type="date"
                    className="form-control"
                    value={profileBirthDate}
                    onChange={(e) => setProfileBirthDate(e.target.value)}
                  />
                </div>
              </div>
              <div className="form-group">
                <label className="form-label">النوع</label>
                <select
                  className="form-control"
                  value={profileGender}
                  onChange={(e) => setProfileGender(e.target.value)}
                >
                  <option value="male">ذكر</option>
                  <option value="female">أنثى</option>
                </select>
              </div>
              <WishlistEditor value={wishlist} onChange={setWishlist} />
              <div style={{ marginTop: 18 }}>
                <button type="submit" className="btn btn-emerald" disabled={savingProfile}>
                  <Save size={17} />
                  {savingProfile ? 'جاري الحفظ...' : 'حفظ التعديلات'}
                </button>
              </div>
            </form>
          </div>

          <div className="card">
            <h3 style={{ marginTop: 0, display: 'flex', alignItems: 'center', gap: 8 }}>
              <KeyRound size={19} color="#c81e32" />
              تغيير كلمة المرور الخاصة بي
            </h3>
            {passwordMsg && <div className="alert alert-success">{passwordMsg}</div>}
            {passwordErr && <div className="alert alert-error">{passwordErr}</div>}
            <form onSubmit={handleChangeOwnPassword}>
              <div className="grid-2">
                <div className="form-group">
                  <label className="form-label">كلمة المرور الحالية</label>
                  <input
                    type="password"
                    className="form-control"
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                    required
                  />
                </div>
                <div className="form-group">
                  <label className="form-label">كلمة المرور الجديدة</label>
                  <input
                    type="password"
                    className="form-control"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    minLength={4}
                    required
                  />
                </div>
              </div>
              <button type="submit" className="btn btn-primary" disabled={savingPassword}>
                <KeyRound size={16} />
                {savingPassword ? 'جاري التغيير...' : 'تغيير كلمة المرور'}
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
