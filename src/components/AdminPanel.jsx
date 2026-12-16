import React, { useEffect, useState } from 'react';
import {
  Users,
  Layers,
  MessageSquareHeart,
  Copy,
  Check,
  UserCheck,
  UserX,
  Shield,
  ShieldOff,
  Shuffle,
  ArrowLeftRight,
  Rocket,
  Plus,
  Trash2,
  Wand2,
  EyeOff,
  Share2,
  Megaphone,
  Send,
} from 'lucide-react';
import { apiRequest, formatAge, formatGender, formatTime, subscribeChatStream } from '../api';
import ChatRoom from './ChatRoom';

export default function AdminPanel({ currentUser }) {
  const [subtab, setSubtab] = useState('users'); // 'users' | 'groups' | 'chats'
  const [users, setUsers] = useState([]);
  const [groups, setGroups] = useState([]);
  const [adminThreads, setAdminThreads] = useState([]);
  const [announcements, setAnnouncements] = useState([]);
  const [pushSubscriberCount, setPushSubscriberCount] = useState(0);
  const [broadcastForm, setBroadcastForm] = useState({
    title: '📢 رسالة من Santa Claus',
    body: '',
    targetType: 'all',
    targetGroupId: '',
    alsoPostToChats: false,
  });
  const [sendingBroadcast, setSendingBroadcast] = useState(false);
  const [selectedThreadId, setSelectedThreadId] = useState(null);
  const [revealedIds, setRevealedIds] = useState([]);
  const [groupFilter, setGroupFilter] = useState('all');

  const [copied, setCopied] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  // Create/Edit group state
  const [newGroup, setNewGroup] = useState({
    name: '',
    description: '',
    budget: '',
    event_date: '',
    memberIds: [],
  });
  const [editingGroupId, setEditingGroupId] = useState(null);
  const [deletePreview, setDeletePreview] = useState(null);
  const [deleteLoading, setDeleteLoading] = useState(false);

  // Swap selection per group: { [groupId]: [userIdA, userIdB] }
  const [swapSelection, setSwapSelection] = useState({});

  const inviteUrl = `${window.location.origin}/?join=1`;

  const loadAll = async () => {
    try {
      const [uRes, gRes, cRes, aRes] = await Promise.all([
        apiRequest('/admin/users'),
        apiRequest('/admin/groups'),
        apiRequest(`/admin/chats?revealIds=${revealedIds.join(',')}`),
        apiRequest('/admin/announcements'),
      ]);
      setUsers(uRes.users);
      setGroups(gRes.groups);
      setAdminThreads(cRes.threads);
      setAnnouncements(aRes.announcements);
      setPushSubscriberCount(aRes.subscriberCount || 0);
      if (!selectedThreadId && cRes.threads.length > 0) {
        setSelectedThreadId(cRes.threads[0].assignmentId);
      }
    } catch (err) {
      setError(err.message);
    }
  };

  useEffect(() => {
    loadAll();
  }, [revealedIds.join(',')]);

  useEffect(() => {
    const unsub = subscribeChatStream(() => {
      apiRequest(`/admin/chats?revealIds=${revealedIds.join(',')}`)
        .then((cRes) => setAdminThreads(cRes.threads))
        .catch(() => {});
    });
    return unsub;
  }, [revealedIds.join(',')]);

  const showSuccess = (msg) => {
    setError('');
    setNotice(msg);
    setTimeout(() => setNotice(''), 4000);
  };

  const handleCopyInvite = async () => {
    try {
      await navigator.clipboard.writeText(inviteUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      setNotice(`انسخ الرابط: ${inviteUrl}`);
    }
  };

  const handleUserAction = async (userId, action, body) => {
    setError('');
    try {
      await apiRequest(`/admin/users/${userId}/${action}`, { method: 'POST', body });
      await loadAll();
      showSuccess('تم تحديث حالة العضو بنجاح');
    } catch (err) {
      setError(err.message);
    }
  };

  const requestDeleteUser = async (userId) => {
    setError('');
    setDeleteLoading(true);
    try {
      const preview = await apiRequest(`/admin/users/${userId}/delete-preview`);
      setDeletePreview(preview);
    } catch (err) {
      setError(err.message);
    } finally {
      setDeleteLoading(false);
    }
  };

  const confirmDeleteUser = async () => {
    if (!deletePreview?.user) return;
    setError('');
    setDeleteLoading(true);
    try {
      const res = await apiRequest(`/admin/users/${deletePreview.user.id}`, { method: 'DELETE' });
      const hadReassign = (res.circleImpacts || []).some((c) => c.type === 'reassign');
      setDeletePreview(null);
      await loadAll();
      showSuccess(
        hadReassign
          ? 'تم حذف العضو وترحيل هديته في السيركل بنجاح ✅'
          : 'تم حذف المستخدم بنجاح'
      );
    } catch (err) {
      setError(err.message);
    } finally {
      setDeleteLoading(false);
    }
  };

  const handleSeedDemo = async () => {
    setError('');
    try {
      const res = await apiRequest('/admin/seed-demo', { method: 'POST' });
      await loadAll();
      showSuccess(res.message);
    } catch (err) {
      setError(err.message);
    }
  };

  const approvedUsers = users.filter((u) => u.status === 'approved');
  const pendingUsers = users.filter((u) => u.status === 'pending');

  const userGroupMap = new Map();
  for (const g of groups) {
    for (const m of g.members) {
      if (!userGroupMap.has(m.id)) {
        userGroupMap.set(m.id, {
          id: g.id,
          name: g.name,
          hasCircle: g.circle.length > 0,
          status: g.status,
        });
      }
    }
  }

  const availableApprovedUsers = approvedUsers.filter((u) => {
    const assigned = userGroupMap.get(u.id);
    return !assigned || assigned.id === editingGroupId;
  });

  const toggleNewGroupMember = (uid) => {
    const assigned = userGroupMap.get(uid);
    if (assigned && assigned.id !== editingGroupId) return;
    setNewGroup((prev) => {
      const exists = prev.memberIds.includes(uid);
      return {
        ...prev,
        memberIds: exists ? prev.memberIds.filter((id) => id !== uid) : [...prev.memberIds, uid],
      };
    });
  };

  const handleSaveGroup = async (e) => {
    e.preventDefault();
    setError('');
    try {
      if (editingGroupId) {
        await apiRequest(`/admin/groups/${editingGroupId}`, {
          method: 'PUT',
          body: newGroup,
        });
        showSuccess('تم تحديث المجموعة بنجاح');
      } else {
        await apiRequest('/admin/groups', {
          method: 'POST',
          body: newGroup,
        });
        showSuccess('تم إنشاء المجموعة بنجاح');
      }
      setNewGroup({ name: '', description: '', budget: '', event_date: '', memberIds: [] });
      setEditingGroupId(null);
      await loadAll();
    } catch (err) {
      setError(err.message);
    }
  };

  const startEditGroup = (g) => {
    setEditingGroupId(g.id);
    setNewGroup({
      name: g.name,
      description: g.description || '',
      budget: g.budget || '',
      event_date: g.event_date || '',
      memberIds: g.members.map((m) => m.id),
    });
  };

  const handleDeleteGroup = async (gid) => {
    setError('');
    try {
      await apiRequest(`/admin/groups/${gid}`, { method: 'DELETE' });
      await loadAll();
      showSuccess('تم حذف المجموعة');
    } catch (err) {
      setError(err.message);
    }
  };

  const handleGenerateCircle = async (gid) => {
    setError('');
    try {
      await apiRequest(`/admin/groups/${gid}/circle/generate`, { method: 'POST' });
      setSwapSelection((prev) => ({ ...prev, [gid]: [] }));
      await loadAll();
      showSuccess('تم توليد السيركل بنجاح! تقدر تبدّل بين أي شخصين أو تضغط نشر.');
    } catch (err) {
      setError(err.message);
    }
  };

  const toggleSwapPick = (gid, userId) => {
    setSwapSelection((prev) => {
      const cur = prev[gid] || [];
      if (cur.includes(userId)) {
        return { ...prev, [gid]: cur.filter((id) => id !== userId) };
      }
      if (cur.length >= 2) {
        return { ...prev, [gid]: [cur[1], userId] };
      }
      return { ...prev, [gid]: [...cur, userId] };
    });
  };

  const handleSwapPicked = async (gid) => {
    const picked = swapSelection[gid] || [];
    if (picked.length !== 2) return;
    setError('');
    try {
      await apiRequest(`/admin/groups/${gid}/circle/swap`, {
        method: 'POST',
        body: { userIdA: picked[0], userIdB: picked[1], mode: 'circle' },
      });
      setSwapSelection((prev) => ({ ...prev, [gid]: [] }));
      await loadAll();
      showSuccess('تم تبديل الشخصين في السيركل بنجاح 🔄');
    } catch (err) {
      setError(err.message);
    }
  };

  const handlePublishToggle = async (g) => {
    setError('');
    try {
      const endpoint = g.status === 'published' ? 'unpublish' : 'publish';
      await apiRequest(`/admin/groups/${g.id}/${endpoint}`, { method: 'POST' });
      await loadAll();
      showSuccess(
        g.status === 'published'
          ? 'تم إرجاع المجموعة إلى المسودة'
          : 'تم اعتماد ونشر السيركل! كل عضو دلوقتي شايف هيجيب هدية لمين 🚀'
      );
    } catch (err) {
      setError(err.message);
    }
  };

  const handleSendBroadcast = async (e) => {
    e.preventDefault();
    setSendingBroadcast(true);
    setError('');
    try {
      const res = await apiRequest('/admin/announcements', {
        method: 'POST',
        body: broadcastForm,
      });
      setBroadcastForm((prev) => ({ ...prev, body: '' }));
      await loadAll();
      showSuccess(
        `تم إرسال الإشعار لـ ${res.targetCount} مشارك (وإرسال ${res.pushResult?.sent || 0} إشعار موبايل${
          res.postedChatsCount ? ` + ${res.postedChatsCount} محادثة شات` : ''
        }) 📢`
      );
    } catch (err) {
      setError(err.message);
    } finally {
      setSendingBroadcast(false);
    }
  };

  const toggleRevealThread = (assignmentId) => {
    setRevealedIds((prev) =>
      prev.includes(assignmentId) ? prev.filter((id) => id !== assignmentId) : [...prev, assignmentId]
    );
  };

  const filteredThreads =
    groupFilter === 'all'
      ? adminThreads
      : adminThreads.filter((t) => String(t.groupId) === String(groupFilter));

  const selectedAdminThread = adminThreads.find((t) => t.assignmentId === selectedThreadId);

  return (
    <div>
      {/* Invite Link Banner */}
      <div className="card" style={{ marginBottom: 18, background: 'linear-gradient(135deg, #fffdf9 0%, #fff4dc 100%)', borderColor: '#ebd298' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
          <div>
            <h3 style={{ margin: '0 0 4px', display: 'flex', alignItems: 'center', gap: 8 }}>
              <Share2 size={20} color="#c81e32" />
              رابط تسجيل شباب شبين الكوم
            </h3>
            <p style={{ margin: 0, fontSize: '0.88rem', color: 'var(--text-muted)' }}>
              ابعت الرابط ده لأي حد يحب يشارك — هيسجل بياناته وقائمة أمنياته ويفضل في الانتظار لحد موافقتك.
            </p>
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            <code style={{ background: '#fff', padding: '8px 12px', borderRadius: 10, border: '1px solid var(--border)', fontSize: '0.85rem', direction: 'ltr' }}>
              {inviteUrl}
            </code>
            <button type="button" className="btn btn-primary btn-sm" onClick={handleCopyInvite}>
              {copied ? <Check size={16} /> : <Copy size={16} />}
              {copied ? 'تم النسخ!' : 'نسخ الرابط'}
            </button>
            <a
              className="btn btn-emerald btn-sm"
              href={`https://wa.me/?text=${encodeURIComponent(`🎄 تعالوا شاركوا معانا في لعبة Secret Santa — شباب شبين الكوم!\nسجل حسابك وقائمة أمنياتك من هنا:\n${inviteUrl}`)}`}
              target="_blank"
              rel="noreferrer"
            >
              مشاركة واتساب
            </a>
          </div>
        </div>
      </div>

      <div className="subtabs">
        <button
          type="button"
          className={`subtab ${subtab === 'users' ? 'active' : ''}`}
          onClick={() => setSubtab('users')}
        >
          <Users size={17} />
          الطلبات والأعضاء ({pendingUsers.length} انتظار / {approvedUsers.length} معتمد)
        </button>
        <button
          type="button"
          className={`subtab ${subtab === 'groups' ? 'active' : ''}`}
          onClick={() => setSubtab('groups')}
        >
          <Layers size={17} />
          المجموعات والسيركل ({groups.length})
        </button>
        <button
          type="button"
          className={`subtab ${subtab === 'chats' ? 'active' : ''}`}
          onClick={() => setSubtab('chats')}
        >
          <MessageSquareHeart size={17} />
          غرفة Santa Claus للشات ({adminThreads.length})
        </button>
        <button
          type="button"
          className={`subtab ${subtab === 'broadcast' ? 'active' : ''}`}
          onClick={() => setSubtab('broadcast')}
        >
          <Megaphone size={17} />
          رسالة وإشعار جماعي ({announcements.length})
        </button>
      </div>

      {error && <div className="alert alert-error">{error}</div>}
      {notice && <div className="alert alert-success">{notice}</div>}

      {/* TAB 1: USERS & APPROVALS & MULTI-ADMIN */}
      {subtab === 'users' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          <div className="card">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10, marginBottom: 14 }}>
              <h2 style={{ margin: 0 }}>طلبات في انتظار الموافقة ({pendingUsers.length})</h2>
              <button type="button" className="btn btn-outline btn-sm" onClick={handleSeedDemo}>
                <Wand2 size={15} />
                إضافة شباب تجريبيين للتجربة (Demo)
              </button>
            </div>

            {pendingUsers.length === 0 ? (
              <p style={{ color: 'var(--text-muted)', margin: 0 }}>لا توجد طلبات جديدة في الانتظار حالياً ✨</p>
            ) : (
              <div className="grid-2">
                {pendingUsers.map((u) => (
                  <div key={u.id} className="card-soft" style={{ borderColor: '#ecd494', background: '#fffcf3' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                      <div>
                        <h3 style={{ margin: '0 0 4px' }}>{u.name}</h3>
                        <div style={{ fontSize: '0.84rem', color: 'var(--text-muted)' }}>
                          📱 {u.phone} • {formatGender(u.gender)} • 🎂 {formatAge(u.birth_date)}
                        </div>
                      </div>
                      <span className="badge badge-pending">في الانتظار</span>
                    </div>

                    <div style={{ marginTop: 10, fontSize: '0.85rem' }}>
                      <strong>قائمة الأمنيات:</strong>{' '}
                      {u.wishlist.items.length > 0 ? u.wishlist.items.join('، ') : '—'}
                      {u.wishlist.notes && <div style={{ color: 'var(--text-muted)', marginTop: 4 }}>📝 {u.wishlist.notes}</div>}
                    </div>

                    <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
                      <button
                        type="button"
                        className="btn btn-emerald btn-sm"
                        style={{ flex: 1 }}
                        onClick={() => handleUserAction(u.id, 'approve')}
                      >
                        <UserCheck size={15} />
                        موافقة
                      </button>
                      <button
                        type="button"
                        className="btn btn-danger-outline btn-sm"
                        style={{ flex: 1 }}
                        onClick={() => handleUserAction(u.id, 'reject')}
                      >
                        <UserX size={15} />
                        رفض
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="card">
            <h2 style={{ marginTop: 0 }}>كل الأعضاء وإدارة الأدمن ({users.length})</h2>
            <p style={{ color: 'var(--text-muted)', fontSize: '0.88rem', marginTop: 0 }}>
              يمكنك ترقية أي عضو معتمد إلى <strong>أدمن</strong> ليساعدك في الموافقات وفتح حوارات في الشات باسم{' '}
              <strong>Santa Claus</strong>.
            </p>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>الاسم</th>
                    <th>الموبايل</th>
                    <th>النوع / الميلاد</th>
                    <th>الحالة</th>
                    <th>المجموعة / السيركل</th>
                    <th>الصلاحية</th>
                    <th>إجراءات</th>
                  </tr>
                </thead>
                <tbody>
                  {users.map((u) => {
                    const ug = userGroupMap.get(u.id);
                    return (
                    <tr key={u.id}>
                      <td>
                        <strong>{u.name}</strong>
                        {u.id === currentUser.id && <span style={{ fontSize: '0.75rem', color: 'var(--emerald)' }}> (أنت)</span>}
                      </td>
                      <td style={{ direction: 'ltr', textAlign: 'right' }}>{u.phone}</td>
                      <td>
                        {formatGender(u.gender)} • {u.birth_date}
                      </td>
                      <td>
                        <span className={`badge badge-${u.status}`}>
                          {u.status === 'approved' ? 'معتمد' : u.status === 'pending' ? 'انتظار' : 'مرفوض'}
                        </span>
                      </td>
                      <td>
                        {ug ? (
                          <span className={`badge ${ug.hasCircle ? 'badge-santa' : 'badge-approved'}`}>
                            {ug.hasCircle ? `🎁 ${ug.name}` : ug.name}
                          </span>
                        ) : (
                          <span style={{ color: 'var(--text-muted)', fontSize: '0.82rem' }}>غير منضم</span>
                        )}
                      </td>
                      <td>
                        {u.role === 'admin' ? (
                          <span className="badge badge-admin">⭐ أدمن</span>
                        ) : (
                          <span>مشارك</span>
                        )}
                      </td>
                      <td>
                        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                          {u.status !== 'approved' && (
                            <button
                              type="button"
                              className="btn btn-emerald btn-sm"
                              onClick={() => handleUserAction(u.id, 'approve')}
                            >
                              موافقة
                            </button>
                          )}
                          {u.status === 'approved' && !u.is_super_admin && (
                            <button
                              type="button"
                              className="btn btn-outline btn-sm"
                              onClick={() =>
                                handleUserAction(u.id, 'role', {
                                  role: u.role === 'admin' ? 'member' : 'admin',
                                })
                              }
                            >
                              {u.role === 'admin' ? (
                                <>
                                  <ShieldOff size={14} /> سحب الأدمن
                                </>
                              ) : (
                                <>
                                  <Shield size={14} /> ترقية لأدمن
                                </>
                              )}
                            </button>
                          )}
                          {u.id !== currentUser.id && !u.is_super_admin && (
                            <button
                              type="button"
                              className="btn btn-danger-outline btn-sm"
                              onClick={() => requestDeleteUser(u.id)}
                              disabled={deleteLoading}
                              title="حذف"
                            >
                              <Trash2 size={14} />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: GROUPS & CIRCLES */}
      {subtab === 'groups' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          <div className="card">
            <h2 style={{ marginTop: 0 }}>
              {editingGroupId ? 'تعديل المجموعة' : 'إنشاء مجموعة جديدة'}
            </h2>
            <form onSubmit={handleSaveGroup}>
              <div className="grid-3">
                <div className="form-group">
                  <label className="form-label">اسم المجموعة</label>
                  <input
                    type="text"
                    className="form-control"
                    placeholder="مثال: مجموعة شلة الكلية / مجموعة النادي"
                    value={newGroup.name}
                    onChange={(e) => setNewGroup({ ...newGroup, name: e.target.value })}
                    required
                  />
                </div>
                <div className="form-group">
                  <label className="form-label">ميزانية مقترحة (اختياري)</label>
                  <input
                    type="text"
                    className="form-control"
                    placeholder="مثال: 200 - 300 جنيه"
                    value={newGroup.budget}
                    onChange={(e) => setNewGroup({ ...newGroup, budget: e.target.value })}
                  />
                </div>
                <div className="form-group">
                  <label className="form-label">موعد تبادل الهدايا (اختياري)</label>
                  <input
                    type="date"
                    className="form-control"
                    value={newGroup.event_date}
                    onChange={(e) => setNewGroup({ ...newGroup, event_date: e.target.value })}
                  />
                </div>
              </div>

              <div className="form-group">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                  <label className="form-label" style={{ margin: 0 }}>
                    اختر المشاركين في المجموعة ({newGroup.memberIds.length} محدد)
                  </label>
                  <button
                    type="button"
                    className="btn btn-outline btn-sm"
                    onClick={() =>
                      setNewGroup((prev) => ({
                        ...prev,
                        memberIds:
                          prev.memberIds.length === availableApprovedUsers.length
                            ? []
                            : availableApprovedUsers.map((u) => u.id),
                      }))
                    }
                  >
                    {availableApprovedUsers.length > 0 && newGroup.memberIds.length === availableApprovedUsers.length
                      ? 'إلغاء تحديد الكل'
                      : `تحديد كل المتاحين (${availableApprovedUsers.length})`}
                  </button>
                </div>

                {approvedUsers.length === 0 ? (
                  <p style={{ color: 'var(--text-muted)' }}>لا يوجد أعضاء معتمدين بعد.</p>
                ) : (
                  <div className="chip-list">
                    {approvedUsers.map((u) => {
                      const assigned = userGroupMap.get(u.id);
                      const inOtherGroup = Boolean(assigned && assigned.id !== editingGroupId);
                      const selected = newGroup.memberIds.includes(u.id);
                      return (
                        <button
                          type="button"
                          key={u.id}
                          disabled={inOtherGroup}
                          className={`chip ${selected ? 'selected' : ''}`}
                          style={inOtherGroup ? { opacity: 0.55, cursor: 'not-allowed' } : undefined}
                          title={inOtherGroup ? `مشترك بالفعل في مجموعة: ${assigned.name}` : undefined}
                          onClick={() => toggleNewGroupMember(u.id)}
                        >
                          {selected ? '✓ ' : ''}
                          {u.name} ({formatGender(u.gender)})
                          {inOtherGroup ? ` — في: ${assigned.name}` : ''}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              <div style={{ display: 'flex', gap: 10 }}>
                <button type="submit" className="btn btn-primary">
                  <Plus size={17} />
                  {editingGroupId ? 'حفظ تعديلات المجموعة' : 'إنشاء المجموعة'}
                </button>
                {editingGroupId && (
                  <button
                    type="button"
                    className="btn btn-outline"
                    onClick={() => {
                      setEditingGroupId(null);
                      setNewGroup({ name: '', description: '', budget: '', event_date: '', memberIds: [] });
                    }}
                  >
                    إلغاء التعديل
                  </button>
                )}
              </div>
            </form>
          </div>

          {groups.map((g) => {
            const picked = swapSelection[g.id] || [];
            return (
              <div key={g.id} className="card">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12, marginBottom: 14 }}>
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <h3 style={{ margin: 0 }}>{g.name}</h3>
                      <span className={`badge ${g.status === 'published' ? 'badge-approved' : 'badge-pending'}`}>
                        {g.status === 'published' ? '🚀 منشورة للمشاركين' : '📝 مسودة (غير منشورة)'}
                      </span>
                    </div>
                    <div style={{ fontSize: '0.84rem', color: 'var(--text-muted)', marginTop: 4 }}>
                      الأعضاء: {g.members.length} {g.budget ? `• الميزانية: ${g.budget}` : ''}{' '}
                      {g.event_date ? `• الموعد: ${g.event_date}` : ''}
                    </div>
                  </div>

                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    {g.status === 'draft' && (
                      <>
                        <button type="button" className="btn btn-outline btn-sm" onClick={() => startEditGroup(g)}>
                          تعديل الأعضاء
                        </button>
                        <button
                          type="button"
                          className="btn btn-gold btn-sm"
                          onClick={() => handleGenerateCircle(g.id)}
                        >
                          <Shuffle size={15} />
                          {g.circle.length > 0 ? 'إعادة عمل السيركل' : 'عمل السيركل'}
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      className={`btn btn-sm ${g.status === 'published' ? 'btn-outline' : 'btn-emerald'}`}
                      onClick={() => handlePublishToggle(g)}
                    >
                      <Rocket size={15} />
                      {g.status === 'published' ? 'إلغاء النشر' : 'الموافقة والنشر'}
                    </button>
                    <button
                      type="button"
                      className="btn btn-danger-outline btn-sm"
                      onClick={() => handleDeleteGroup(g.id)}
                    >
                      <Trash2 size={15} />
                    </button>
                  </div>
                </div>

                {g.circle.length === 0 ? (
                  <div className="alert alert-info" style={{ marginBottom: 0 }}>
                    لم يتم عمل السيركل لهذه المجموعة بعد — اضغط على <strong>"عمل السيركل"</strong> لتوزيع كل شخص على شخص واحد.
                  </div>
                ) : (
                  <div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginBottom: 10 }}>
                      <strong style={{ fontSize: '0.92rem' }}>
                        السيركل الحالي {g.status === 'draft' ? '(اضغط على أي شخصين لتبديلهم)' : '(منشور)'}:
                      </strong>
                      {g.status === 'draft' && (
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          disabled={picked.length !== 2}
                          onClick={() => handleSwapPicked(g.id)}
                        >
                          <ArrowLeftRight size={15} />
                          تبديل الشخصين المحددين ({picked.length}/2)
                        </button>
                      )}
                    </div>

                    {/* Visual Ring */}
                    <div className="circle-chain" style={{ marginBottom: 14 }}>
                      {g.circle.map((c, idx) => (
                        <React.Fragment key={c.id}>
                          <button
                            type="button"
                            disabled={g.status === 'published'}
                            className={`circle-node ${picked.includes(c.giver_id) ? 'picked' : ''}`}
                            onClick={() => toggleSwapPick(g.id, c.giver_id)}
                          >
                            {c.giver_name}
                          </button>
                          <span style={{ color: 'var(--crimson)', fontWeight: 900 }}>➔</span>
                          {idx === g.circle.length - 1 && (
                            <span className="circle-node" style={{ opacity: 0.75, cursor: 'default' }}>
                              {g.circle[0].giver_name} (نهاية الدائرة)
                            </span>
                          )}
                        </React.Fragment>
                      ))}
                    </div>

                    {/* Assignments Table */}
                    <div className="table-wrap">
                      <table>
                        <thead>
                          <tr>
                            <th>#</th>
                            <th>المُهدي (Secret Santa)</th>
                            <th>هيجيب هدية لـ</th>
                            {g.status === 'draft' && <th>تبديل</th>}
                          </tr>
                        </thead>
                        <tbody>
                          {g.circle.map((c, idx) => (
                            <tr key={c.id}>
                              <td>{idx + 1}</td>
                              <td><strong>{c.giver_name}</strong></td>
                              <td style={{ color: 'var(--crimson-dark)', fontWeight: 700 }}>🎁 {c.receiver_name}</td>
                              {g.status === 'draft' && (
                                <td>
                                  <button
                                    type="button"
                                    className={`btn btn-sm ${picked.includes(c.giver_id) ? 'btn-gold' : 'btn-outline'}`}
                                    onClick={() => toggleSwapPick(g.id, c.giver_id)}
                                  >
                                    {picked.includes(c.giver_id) ? 'محدد ✓' : 'اختيار للتبديل'}
                                  </button>
                                </td>
                              )}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* TAB 3: SANTA CLAUS CHAT MODERATOR */}
      {subtab === 'chats' && (
        <div>
          <div className="card" style={{ marginBottom: 16, padding: 14 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
              <div>
                <strong>🎅 مشاركة الأدمن في الشات باسم Santa Claus:</strong>{' '}
                <span style={{ fontSize: '0.88rem', color: 'var(--text-muted)' }}>
                  تقدر تدخل أي محادثة بين الطرفين وتفتح حوار أو تبعت تلميحات باسم <strong>Santa Claus</strong>.
                </span>
              </div>
              <select
                className="form-control"
                style={{ width: 'auto', minWidth: 200 }}
                value={groupFilter}
                onChange={(e) => setGroupFilter(e.target.value)}
              >
                <option value="all">كل المجموعات المنشورة</option>
                {groups
                  .filter((g) => g.status === 'published')
                  .map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name}
                    </option>
                  ))}
              </select>
            </div>
          </div>

          <div className="chat-layout">
            <div className="thread-list">
              {filteredThreads.length === 0 ? (
                <div className="card-soft">لا توجد محادثات بعد — قم بنشر مجموعة أولاً لتفعيل الشات.</div>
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
                      <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)', marginTop: 4, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                        <strong>{t.lastMessage.display_sender_name}:</strong> {t.lastMessage.body}
                      </div>
                    )}
                  </button>
                ))
              )}
            </div>

            <ChatRoom
              assignmentId={selectedThreadId}
              mode="admin"
              revealOwnSanta={selectedAdminThread ? revealedIds.includes(selectedAdminThread.assignmentId) : false}
              onToggleReveal={() => selectedAdminThread && toggleRevealThread(selectedAdminThread.assignmentId)}
            />
          </div>
        </div>
      )}

      {/* TAB 4: BROADCAST / GROUP NOTIFICATIONS */}
      {subtab === 'broadcast' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          <div className="card">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10, marginBottom: 12 }}>
              <h2 style={{ margin: 0, display: 'flex', alignItems: 'center', gap: 8 }}>
                <Megaphone size={22} color="#c81e32" />
                إرسال رسالة أو إشعار جماعي
              </h2>
              <span className="badge badge-approved">
                🔔 {pushSubscriberCount} مستخدم مفعّل إشعارات الموبايل
              </span>
            </div>

            <form onSubmit={handleSendBroadcast}>
              <div className="grid-2">
                <div className="form-group">
                  <label className="form-label">عنوان الإشعار</label>
                  <input
                    type="text"
                    className="form-control"
                    value={broadcastForm.title}
                    onChange={(e) => setBroadcastForm({ ...broadcastForm, title: e.target.value })}
                    required
                  />
                </div>

                <div className="form-group">
                  <label className="form-label">إرسال إلى</label>
                  <select
                    className="form-control"
                    value={broadcastForm.targetType === 'all' ? 'all' : broadcastForm.targetGroupId}
                    onChange={(e) => {
                      if (e.target.value === 'all') {
                        setBroadcastForm({ ...broadcastForm, targetType: 'all', targetGroupId: '' });
                      } else {
                        setBroadcastForm({ ...broadcastForm, targetType: 'group', targetGroupId: e.target.value });
                      }
                    }}
                  >
                    <option value="all">كل الأعضاء المعتمدين ({approvedUsers.length})</option>
                    {groups.map((g) => (
                      <option key={g.id} value={g.id}>
                        مجموعة: {g.name} ({g.members.length} عضو)
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="form-group">
                <label className="form-label">نص الرسالة الجماعية</label>
                <textarea
                  rows={3}
                  className="form-control"
                  placeholder="مثال: يا شباب شبين الكوم! متنسوش معاد تسليم الهدايا يوم الخميس الساعة 7 مساءً 🎄🎁"
                  value={broadcastForm.body}
                  onChange={(e) => setBroadcastForm({ ...broadcastForm, body: e.target.value })}
                  required
                />
              </div>

              <div className="form-group">
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, cursor: 'pointer', fontWeight: 700, fontSize: '0.9rem' }}>
                  <input
                    type="checkbox"
                    checked={broadcastForm.alsoPostToChats}
                    onChange={(e) => setBroadcastForm({ ...broadcastForm, alsoPostToChats: e.target.checked })}
                  />
                  إرسال نسخة أيضاً داخل شات كل الأطراف المستهدفة باسم Santa Claus 🎅
                </label>
              </div>

              <button type="submit" className="btn btn-primary" disabled={sendingBroadcast}>
                <Send size={17} />
                {sendingBroadcast ? 'جاري الإرسال...' : 'إرسال الإشعار والرسالة الجماعية'}
              </button>
            </form>
          </div>

          <div className="card">
            <h3 style={{ marginTop: 0 }}>سجل الإشعارات الجماعية المرسلة ({announcements.length})</h3>
            {announcements.length === 0 ? (
              <p style={{ color: 'var(--text-muted)', margin: 0 }}>لم يتم إرسال إشعارات جماعية بعد.</p>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {announcements.map((a) => (
                  <div key={a.id} className="card-soft">
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginBottom: 4 }}>
                      <strong>{a.title}</strong>
                      <div style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                        <span className="badge badge-approved">
                          {a.target_type === 'all' ? 'الجميع' : a.group_name || 'مجموعة'}
                        </span>
                        <span>بواسطة: {a.sender_name || 'أدمن'}</span>
                        <span>{formatTime(a.created_at)}</span>
                      </div>
                    </div>
                    <div style={{ fontSize: '0.9rem', whiteSpace: 'pre-wrap' }}>{a.body}</div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Delete User Confirmation Modal */}
      {deletePreview && (
        <div className="modal-backdrop" onClick={() => !deleteLoading && setDeletePreview(null)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <h3 style={{ marginTop: 0, color: 'var(--crimson-dark)', display: 'flex', alignItems: 'center', gap: 8 }}>
              <Trash2 size={20} />
              تأكيد حذف عضو
            </h3>
            <p style={{ margin: '0 0 12px', fontSize: '0.95rem' }}>
              هل أنت متأكد من حذف <strong>{deletePreview.user.name}</strong> ({deletePreview.user.phone})؟
            </p>

            {deletePreview.inCircle ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginBottom: 16 }}>
                {deletePreview.circleImpacts.map((imp) => (
                  <div key={imp.groupId} className="alert alert-info" style={{ marginBottom: 0 }}>
                    <div style={{ fontWeight: 800, marginBottom: 6 }}>
                      ⚠️ هذا العضو مشترك في سيركل مجموعة: {imp.groupName}{' '}
                      ({imp.groupStatus === 'published' ? 'منشورة' : 'مسودة'})
                    </div>
                    {imp.type === 'reassign' ? (
                      <div style={{ fontSize: '0.9rem', lineHeight: 1.75 }}>
                        <div>
                          • كان يستلم هدية من: <strong>{imp.prevGiver.name}</strong>
                        </div>
                        <div>
                          • وكان هيجيب هدية لـ: <strong>{imp.nextReceiver.name}</strong>
                        </div>
                        <div style={{ marginTop: 6, padding: '8px 10px', background: '#fff', borderRadius: 10, border: '1px solid #ebc978' }}>
                          🔄 <strong>ترحيل الهدية عند المسح:</strong> هدية {deletePreview.user.name} هتترحل إلى{' '}
                          <strong>{imp.nextReceiver.name}</strong>، يعني <strong>{imp.prevGiver.name}</strong> هيجيب هدية لـ{' '}
                          <strong>{imp.nextReceiver.name}</strong> بدلاً منه (وهيفضل في السيركل {imp.remainingCount} أعضاء).
                        </div>
                      </div>
                    ) : (
                      <div style={{ fontSize: '0.9rem', lineHeight: 1.7 }}>
                        لأن المتبقي بعد الحذف عضو واحد فقط (<strong>{imp.prevGiver.name}</strong>)، سيتم{' '}
                        <strong>إلغاء السيركل الحالي</strong> وإرجاع المجموعة إلى مسودة.
                      </div>
                    )}
                  </div>
                ))}
              </div>
            ) : deletePreview.inGroup ? (
              <div className="alert alert-info">
                ℹ️ هذا العضو غير مشترك في سيركل مُولّد بعد، لكنه مضاف في مجموعة:{' '}
                <strong>{deletePreview.memberships.map((m) => m.group_name).join('، ')}</strong> وسيتم إخراجه منها عند الحذف.
              </div>
            ) : (
              <div className="alert alert-success">
                ✅ هذا العضو غير مشترك في أي مجموعة أو سيركل حالياً.
              </div>
            )}

            <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
              <button
                type="button"
                className="btn btn-outline"
                disabled={deleteLoading}
                onClick={() => setDeletePreview(null)}
              >
                إلغاء
              </button>
              <button
                type="button"
                className="btn btn-primary"
                disabled={deleteLoading}
                onClick={confirmDeleteUser}
              >
                <Trash2 size={16} />
                {deleteLoading ? 'جاري الحذف...' : 'تأكيد الحذف النهائي'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
