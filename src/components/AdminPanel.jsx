import React, { useEffect, useRef, useState } from 'react';
import {
  Users,
  Layers,
  MessageSquareHeart,
  Copy,
  Check,
  UserCheck,
  UserX,
  Shuffle,
  ArrowLeftRight,
  Rocket,
  Plus,
  Trash2,
  Share2,
  Megaphone,
  Send,
  KeyRound,
  Dices,
  MessageCircle,
  Download,
  Upload,
  Save,
  History,
  RotateCcw,
  Lock,
  Unlock,
  RefreshCw,
  UserMinus,
} from 'lucide-react';
import {
  apiRequest,
  formatAge,
  formatGender,
  formatTime,
  getToken,
  normalizeArabicSearch,
  subscribeAppEvents,
} from '../api';
import SantaChatModerator from './SantaChatModerator';
import SearchInput from './SearchInput';

export default function AdminPanel({
  currentUser,
  navIntent,
  navState,
  pushNav,
  replaceNav,
  popNavOrReplace,
  onRegistrationChange,
}) {
  const [localSubtab, setLocalSubtab] = useState('users'); // 'users' | 'groups' | 'chats'
  const subtab = navState?.adminSubtab ?? localSubtab;
  const setSubtab = (nextSubtab) => {
    setLocalSubtab(nextSubtab);
    if (pushNav) pushNav({ adminSubtab: nextSubtab, adminModal: null, adminDmUserId: null });
  };
  const [users, setUsers] = useState([]);
  const [groups, setGroups] = useState([]);
  const [adminThreadsCountUnused] = useState(0);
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
  const [confirmClearAllAnn, setConfirmClearAllAnn] = useState(false);
  const [deletingAnnId, setDeletingAnnId] = useState(null);
  const [chatThreadCount, setChatThreadCount] = useState(0);
  const [unreadChatCount, setUnreadChatCount] = useState(0);
  const [registrationOpen, setRegistrationOpen] = useState(true);
  const [togglingReg, setTogglingReg] = useState(false);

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
  const [resetPwTarget, setResetPwTarget] = useState(null);
  const [resetPwValue, setResetPwValue] = useState('');
  const [resetPwSaving, setResetPwSaving] = useState(false);
  const [dmTargetUser, setDmTargetUser] = useState(null);
  const [dmMessages, setDmMessages] = useState([]);
  const [dmMemberLastReadId, setDmMemberLastReadId] = useState(0);
  const [dmText, setDmText] = useState('');
  const [dmSending, setDmSending] = useState(false);
  const [confirmClearDm, setConfirmClearDm] = useState(false);
  const [dmClearing, setDmClearing] = useState(false);
  const [pendingSearch, setPendingSearch] = useState('');
  const [userSearch, setUserSearch] = useState('');
  const [groupMemberSearch, setGroupMemberSearch] = useState('');
  const dmListRef = useRef(null);

  const lastDmId = dmMessages.length > 0 ? dmMessages[dmMessages.length - 1].id : null;
  useEffect(() => {
    if (!dmTargetUser) return;
    requestAnimationFrame(() => {
      if (dmListRef.current) {
        dmListRef.current.scrollTop = dmListRef.current.scrollHeight;
      }
    });
  }, [dmTargetUser?.id, dmMessages.length, lastDmId]);

  // Swap selection per group: { [groupId]: [userIdA, userIdB] }
  const [swapSelection, setSwapSelection] = useState({});
  const [confirmRegenGroupId, setConfirmRegenGroupId] = useState(null);
  const [openBackupsGroupId, setOpenBackupsGroupId] = useState(null);
  const [busyGroupId, setBusyGroupId] = useState(null);
  const [replaceTarget, setReplaceTarget] = useState(null);
  const [replaceNewUserId, setReplaceNewUserId] = useState('');
  const [replaceSaving, setReplaceSaving] = useState(false);
  const [removeCircleTarget, setRemoveCircleTarget] = useState(null);
  const [removingFromCircle, setRemovingFromCircle] = useState(false);
  const excelInputRefs = useRef({});

  const inviteUrl = `${window.location.origin}/?join=1`;

  const loadAll = async () => {
    try {
      const [uRes, gRes, cRes, aRes] = await Promise.all([
        apiRequest('/admin/users'),
        apiRequest('/admin/groups'),
        apiRequest('/admin/chats'),
        apiRequest('/admin/announcements'),
      ]);
      setUsers(uRes.users);
      if (uRes.registrationOpen !== undefined) {
        setRegistrationOpen(Boolean(uRes.registrationOpen));
      }
      setGroups(gRes.groups);
      const chatThreads = cRes.threads || [];
      setChatThreadCount(chatThreads.length);
      setUnreadChatCount(chatThreads.reduce((sum, t) => sum + Number(t.unreadCount || 0), 0));
      setAnnouncements(aRes.announcements);
      setPushSubscriberCount(aRes.subscriberCount || 0);
    } catch (err) {
      setError(err.message);
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  useEffect(() => {
    if (!navIntent) return;
    if (navIntent.open === 'admin_dm' && navIntent.userId) {
      setLocalSubtab('users');
      apiRequest(`/admin/users/${navIntent.userId}/messages?markRead=1`)
        .then((res) => {
          if (res.user) {
            setConfirmClearDm(false);
            setDmTargetUser(res.user);
            setDmMessages(res.messages || []);
            setDmMemberLastReadId(Number(res.memberLastReadId || 0));
            setDmText('');
            loadAll();
          }
        })
        .catch(() => {});
    } else if (navIntent.open === 'santa_chat') {
      setLocalSubtab('chats');
    }
  }, [navIntent?.seq]);

  useEffect(() => {
    if (!navState) return;
    if (navState.adminModal !== 'dm' && dmTargetUser) {
      setConfirmClearDm(false);
      setDmTargetUser(null);
    }
    if (navState.adminModal !== 'delete' && deletePreview) {
      setDeletePreview(null);
    }
    if (navState.adminModal !== 'resetPw' && resetPwTarget) {
      setResetPwTarget(null);
      setResetPwValue('');
    }
    if (navState.adminModal !== 'replaceCircle' && replaceTarget) {
      setReplaceTarget(null);
      setReplaceNewUserId('');
    }
    if (navState.adminModal !== 'removeCircle' && removeCircleTarget) {
      setRemoveCircleTarget(null);
    }
  }, [navState?.adminModal]);

  useEffect(() => {
    const refreshChatsSummary = () => {
      apiRequest('/admin/chats')
        .then((cRes) => {
          const chatThreads = cRes.threads || [];
          setChatThreadCount(chatThreads.length);
          setUnreadChatCount(chatThreads.reduce((sum, t) => sum + Number(t.unreadCount || 0), 0));
        })
        .catch(() => {});
    };
    const refreshUsersOnly = () => {
      apiRequest('/admin/users')
        .then((uRes) => setUsers(uRes.users || []))
        .catch(() => {});
    };
    const unsub = subscribeAppEvents({
      onMessage: refreshChatsSummary,
      onPreApprovalMessage: (ev) => {
        refreshUsersOnly();
        if (dmTargetUser && Number(ev.userId) === Number(dmTargetUser.id)) {
          apiRequest(`/admin/users/${dmTargetUser.id}/messages?markRead=1`)
            .then((mRes) => {
              setDmMessages(mRes.messages || []);
              setDmMemberLastReadId(Number(mRes.memberLastReadId || 0));
              refreshUsersOnly();
            })
            .catch(() => {});
        }
      },
      onReadReceipt: (ev) => {
        if (ev?.type === 'circle_staff') {
          refreshChatsSummary();
        } else if (ev?.type === 'dm_staff' || ev?.type === 'dm_member') {
          refreshUsersOnly();
          if (dmTargetUser && Number(ev.userId) === Number(dmTargetUser.id) && ev?.type === 'dm_member') {
            setDmMemberLastReadId((prev) => Math.max(prev, Number(ev.lastReadMessageId || 0)));
          }
        }
      },
    });
    return unsub;
  }, [dmTargetUser?.id]);

  const showSuccess = (msg) => {
    setError('');
    setNotice(msg);
    setTimeout(() => setNotice(''), 4000);
  };

  const handleToggleRegistration = async () => {
    setError('');
    setTogglingReg(true);
    try {
      const res = await apiRequest('/admin/settings/registration', {
        method: 'POST',
        body: { open: !registrationOpen },
      });
      setRegistrationOpen(Boolean(res.registrationOpen));
      onRegistrationChange?.(Boolean(res.registrationOpen));
      showSuccess(
        res.registrationOpen
          ? 'تم فتح التسجيل للأعضاء الجدد 🔓'
          : 'تم قفل التسجيل للأعضاء الجدد 🔒 (يمكن للمسجلين تسجيل الدخول فقط)'
      );
    } catch (err) {
      setError(err.message);
    } finally {
      setTogglingReg(false);
    }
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

  const closeDeleteModal = () => {
    setDeletePreview(null);
    if (popNavOrReplace) {
      popNavOrReplace((s) => s.adminModal === 'delete', { adminModal: null });
    }
  };

  const requestDeleteUser = async (userId) => {
    setError('');
    setDeleteLoading(true);
    try {
      const preview = await apiRequest(`/admin/users/${userId}/delete-preview`);
      setDeletePreview(preview);
      if (pushNav) pushNav({ adminModal: 'delete' });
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
      closeDeleteModal();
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

  const closeDmModal = () => {
    setConfirmClearDm(false);
    setDmTargetUser(null);
    if (popNavOrReplace) {
      popNavOrReplace((s) => s.adminModal === 'dm', { adminModal: null, adminDmUserId: null });
    }
  };

  const openPreApprovalChat = async (user) => {
    setError('');
    setConfirmClearDm(false);
    setDmTargetUser(user);
    setDmText('');
    if (pushNav) pushNav({ adminModal: 'dm', adminDmUserId: user.id });
    try {
      const res = await apiRequest(`/admin/users/${user.id}/messages?markRead=1`);
      setDmMessages(res.messages || []);
      setDmMemberLastReadId(Number(res.memberLastReadId || 0));
      await loadAll();
    } catch (err) {
      setError(err.message);
    }
  };

  const handleSendPreApprovalMessage = async (e) => {
    e.preventDefault();
    if (!dmTargetUser) return;
    const clean = dmText.trim();
    if (!clean) return;
    setError('');
    setDmSending(true);
    try {
      await apiRequest(`/admin/users/${dmTargetUser.id}/messages`, {
        method: 'POST',
        body: { body: clean },
      });
      setDmText('');
      const res = await apiRequest(`/admin/users/${dmTargetUser.id}/messages?markRead=1`);
      setDmMessages(res.messages || []);
      setDmMemberLastReadId(Number(res.memberLastReadId || 0));
      await loadAll();
    } catch (err) {
      setError(err.message);
    } finally {
      setDmSending(false);
    }
  };

  const handleClearPreApprovalChat = async () => {
    if (!dmTargetUser) return;
    setError('');
    setDmClearing(true);
    try {
      await apiRequest(`/admin/users/${dmTargetUser.id}/messages`, { method: 'DELETE' });
      setDmMessages([]);
      setConfirmClearDm(false);
      await loadAll();
      showSuccess(`تم مسح الشات مع ${dmTargetUser.name} بنجاح 🗑️`);
    } catch (err) {
      setError(err.message);
    } finally {
      setDmClearing(false);
    }
  };

  const closeResetPasswordModal = () => {
    setResetPwTarget(null);
    setResetPwValue('');
    if (popNavOrReplace) {
      popNavOrReplace((s) => s.adminModal === 'resetPw', { adminModal: null });
    }
  };

  const openResetPassword = (user) => {
    setError('');
    setResetPwTarget(user);
    setResetPwValue('');
    if (pushNav) pushNav({ adminModal: 'resetPw' });
  };

  const generateRandomPin = () => {
    const pin = String(Math.floor(100000 + Math.random() * 900000));
    setResetPwValue(pin);
  };

  const handleResetPasswordSubmit = async (e) => {
    e.preventDefault();
    if (!resetPwTarget) return;
    setError('');
    setResetPwSaving(true);
    try {
      const res = await apiRequest(`/admin/users/${resetPwTarget.id}/password`, {
        method: 'POST',
        body: { new_password: resetPwValue },
      });
      closeResetPasswordModal();
      showSuccess(res.message);
    } catch (err) {
      setError(err.message);
    } finally {
      setResetPwSaving(false);
    }
  };

  const openReplaceInCircle = (group, memberRow) => {
    setError('');
    setReplaceTarget({ group, memberRow });
    setReplaceNewUserId('');
    if (pushNav) pushNav({ adminModal: 'replaceCircle' });
  };

  const closeReplaceModal = () => {
    setReplaceTarget(null);
    setReplaceNewUserId('');
    if (popNavOrReplace) {
      popNavOrReplace((s) => s.adminModal === 'replaceCircle', { adminModal: null });
    }
  };

  const handleConfirmReplaceInCircle = async (e) => {
    e.preventDefault();
    if (!replaceTarget || !replaceNewUserId) return;
    setError('');
    setReplaceSaving(true);
    try {
      const { group, memberRow } = replaceTarget;
      await apiRequest(`/admin/groups/${group.id}/circle/replace`, {
        method: 'POST',
        body: { oldUserId: memberRow.giver_id, newUserId: Number(replaceNewUserId) },
      });
      closeReplaceModal();
      await loadAll();
      showSuccess('تم استبدال العضو في السيركل وتصفير الشات المرتبط وإرسال الإشعارات بنجاح 🔄🎉');
    } catch (err) {
      setError(err.message);
    } finally {
      setReplaceSaving(false);
    }
  };

  const openRemoveFromCircle = (group, memberRow) => {
    setError('');
    const prevRow = (group.circle || []).find((r) => r.receiver_id === memberRow.giver_id);
    setRemoveCircleTarget({
      group,
      memberRow,
      prevGiverName: prevRow?.giver_name || '—',
    });
    if (pushNav) pushNav({ adminModal: 'removeCircle' });
  };

  const closeRemoveCircleModal = () => {
    setRemoveCircleTarget(null);
    if (popNavOrReplace) {
      popNavOrReplace((s) => s.adminModal === 'removeCircle', { adminModal: null });
    }
  };

  const handleConfirmRemoveFromCircle = async () => {
    if (!removeCircleTarget) return;
    setError('');
    setRemovingFromCircle(true);
    try {
      const { group, memberRow } = removeCircleTarget;
      const res = await apiRequest(`/admin/groups/${group.id}/circle/remove-member`, {
        method: 'POST',
        body: { userId: memberRow.giver_id },
      });
      closeRemoveCircleModal();
      await loadAll();
      showSuccess(
        res.dissolved
          ? `تم إخراج ${memberRow.giver_name} وإلغاء السيركل لعدم كفاية الأعضاء`
          : `تم إخراج ${memberRow.giver_name} من السيركل وترحيل الهدية بنجاح ✅`
      );
    } catch (err) {
      setError(err.message);
    } finally {
      setRemovingFromCircle(false);
    }
  };

  const approvedUsers = users.filter((u) => u.status === 'approved');
  const pendingUsers = users.filter((u) => u.status === 'pending');

  const normalizedPendingSearch = normalizeArabicSearch(pendingSearch);
  const filteredPendingUsers = !normalizedPendingSearch
    ? pendingUsers
    : pendingUsers.filter((u) =>
        normalizeArabicSearch(
          `${u.name} ${u.phone} ${(u.wishlist?.items || []).join(' ')} ${u.wishlist?.notes || ''}`
        ).includes(normalizedPendingSearch)
      );

  const normalizedUserSearch = normalizeArabicSearch(userSearch);
  const filteredUsers = !normalizedUserSearch
    ? users
    : users.filter((u) =>
        normalizeArabicSearch(`${u.name} ${u.phone}`).includes(normalizedUserSearch)
      );

  const normalizedGroupMemberSearch = normalizeArabicSearch(groupMemberSearch);
  const filteredApprovedForGroup = !normalizedGroupMemberSearch
    ? approvedUsers
    : approvedUsers.filter((u) =>
        normalizeArabicSearch(`${u.name} ${u.phone}`).includes(normalizedGroupMemberSearch)
      );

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
    const circleIds = (g.circle || []).map((c) => c.giver_id);
    const circleSet = new Set(circleIds);
    const remainingIds = g.members.map((m) => m.id).filter((id) => !circleSet.has(id));
    setNewGroup({
      name: g.name,
      description: g.description || '',
      budget: g.budget || '',
      event_date: g.event_date || '',
      memberIds: [...circleIds, ...remainingIds],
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
      setConfirmRegenGroupId(null);
      setSwapSelection((prev) => ({ ...prev, [gid]: [] }));
      await loadAll();
      showSuccess('تم توليد السيركل بنجاح! تقدر تبدّل بين أي شخصين أو تضغط نشر.');
    } catch (err) {
      setError(err.message);
    }
  };

  const handleCreateBackup = async (g) => {
    setError('');
    setBusyGroupId(g.id);
    try {
      await apiRequest(`/admin/groups/${g.id}/circle/backups`, {
        method: 'POST',
        body: { label: `نسخة محفوظة (${g.circle.length} عضو)` },
      });
      setOpenBackupsGroupId(g.id);
      await loadAll();
      showSuccess(`تم حفظ نسخة احتياطية لسيركل "${g.name}" بنجاح 💾`);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusyGroupId(null);
    }
  };

  const handleRestoreBackup = async (g, backupId) => {
    setError('');
    setBusyGroupId(g.id);
    try {
      const res = await apiRequest(`/admin/groups/${g.id}/circle/backups/${backupId}/restore`, {
        method: 'POST',
      });
      setSwapSelection((prev) => ({ ...prev, [g.id]: [] }));
      await loadAll();
      const skippedMsg =
        res.skippedUsers?.length > 0
          ? ` (تم تخطي أعضاء محذوفين: ${res.skippedUsers.join('، ')})`
          : '';
      showSuccess(`تم استرجاع النسخة الاحتياطية لسيركل "${g.name}" بنجاح 🔄${skippedMsg}`);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusyGroupId(null);
    }
  };

  const handleDeleteBackup = async (gid, backupId) => {
    setError('');
    try {
      await apiRequest(`/admin/groups/${gid}/circle/backups/${backupId}`, {
        method: 'DELETE',
      });
      await loadAll();
    } catch (err) {
      setError(err.message);
    }
  };

  const handleExportCircleExcel = async (g) => {
    setError('');
    setBusyGroupId(g.id);
    try {
      const res = await fetch(`/api/admin/groups/${g.id}/circle/export`, {
        headers: { Authorization: `Bearer ${getToken()}` },
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || 'تعذر تصدير ملف الإكسل');
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      const safeName = String(g.name || `group-${g.id}`).replace(/[\\/:*?"<>|]/g, '-');
      a.download = `سيركل-${safeName}.xlsx`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      showSuccess('تم تحميل شيت الإكسل بنجاح (كل صف يجيب للي بعده، والأخير للأول) 📥');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusyGroupId(null);
    }
  };

  const handleImportCircleExcel = async (g, file) => {
    if (!file) return;
    setError('');
    setBusyGroupId(g.id);
    try {
      const fileBase64 = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('تعذر قراءة الملف المختار'));
        reader.readAsDataURL(file);
      });
      const res = await apiRequest(`/admin/groups/${g.id}/circle/import`, {
        method: 'POST',
        body: { fileBase64, fileName: file.name },
      });
      setSwapSelection((prev) => ({ ...prev, [g.id]: [] }));
      await loadAll();
      showSuccess(`تم استيراد السيركل من شيت الإكسل بنجاح (${res.importedCount} عضو) 📊`);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusyGroupId(null);
      if (excelInputRefs.current[g.id]) {
        excelInputRefs.current[g.id].value = '';
      }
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

  const handleDeleteAnnouncement = async (announcementId) => {
    setError('');
    setDeletingAnnId(announcementId);
    try {
      await apiRequest(`/admin/announcements/${announcementId}`, { method: 'DELETE' });
      await loadAll();
      showSuccess('تم حذف الإشعار الجماعي بنجاح');
    } catch (err) {
      setError(err.message);
    } finally {
      setDeletingAnnId(null);
    }
  };

  const handleClearAllAnnouncements = async () => {
    setError('');
    setDeletingAnnId('all');
    try {
      await apiRequest('/admin/announcements', { method: 'DELETE' });
      setConfirmClearAllAnn(false);
      await loadAll();
      showSuccess('تم مسح جميع الإشعارات القديمة بنجاح 🗑️');
    } catch (err) {
      setError(err.message);
    } finally {
      setDeletingAnnId(null);
    }
  };

  const toggleRevealThreadUnused = () => {};

  return (
    <div>
      {/* Invite Link Banner & Registration Toggle */}
      <div
        className="card"
        style={{
          marginBottom: 18,
          background: registrationOpen
            ? 'linear-gradient(135deg, #fffdf9 0%, #fff4dc 100%)'
            : 'linear-gradient(135deg, #fff5f6 0%, #fdecee 100%)',
          borderColor: registrationOpen ? '#ebd298' : '#f1b5bd',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
          <div>
            <h3 style={{ margin: '0 0 4px', display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <Share2 size={20} color="#c81e32" />
              رابط تسجيل شباب شبين الكوم
              <span className={`badge ${registrationOpen ? 'badge-approved' : 'badge-rejected'}`}>
                {registrationOpen ? '🔓 التسجيل مفتوح' : '🔒 التسجيل مغلق'}
              </span>
            </h3>
            <p style={{ margin: 0, fontSize: '0.88rem', color: 'var(--text-muted)' }}>
              {registrationOpen
                ? 'ابعت الرابط ده لأي حد يحب يشارك — هيسجل بياناته وقائمة أمنياته ويفضل في الانتظار لحد موافقتك.'
                : 'التسجيل للأعضاء الجدد مغلق حالياً — لن يتمكن أي عضو جديد من إنشاء حساب، بينما يظل تسجيل الدخول متاحاً للأعضاء الحاليين.'}
            </p>
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            <button
              type="button"
              className={`btn btn-sm ${registrationOpen ? 'btn-danger-outline' : 'btn-emerald'}`}
              disabled={togglingReg}
              onClick={handleToggleRegistration}
            >
              {registrationOpen ? <Lock size={15} /> : <Unlock size={15} />}
              {togglingReg
                ? 'جاري التحديث...'
                : registrationOpen
                ? 'قفل التسجيل للأعضاء الجدد'
                : 'فتح التسجيل للأعضاء الجدد'}
            </button>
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
        {(() => {
          const unreadDmTotal = users.reduce((sum, u) => sum + Number(u.unread_from_user || 0), 0);
          return (
            <button
              type="button"
              className={`subtab ${subtab === 'users' ? 'active' : ''}`}
              onClick={() => setSubtab('users')}
            >
              <Users size={17} />
              الطلبات والأعضاء ({pendingUsers.length} انتظار / {approvedUsers.length} معتمد)
              {unreadDmTotal > 0 && <span className="unread-badge">{unreadDmTotal} رسالة جديدة</span>}
            </button>
          );
        })()}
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
          غرفة Santa Claus للشات ({chatThreadCount})
          {unreadChatCount > 0 && <span className="unread-badge">{unreadChatCount} جديد</span>}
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
              {pendingUsers.length > 0 && (
                <SearchInput
                  value={pendingSearch}
                  onChange={setPendingSearch}
                  placeholder="ابحث في الطلبات بالاسم أو الموبايل..."
                />
              )}
            </div>

            {pendingUsers.length === 0 ? (
              <p style={{ color: 'var(--text-muted)', margin: 0 }}>لا توجد طلبات جديدة في الانتظار حالياً ✨</p>
            ) : filteredPendingUsers.length === 0 ? (
              <p style={{ color: 'var(--text-muted)', margin: 0 }}>لا توجد طلبات مطابقة لبحثك 🔍</p>
            ) : (
              <div className="grid-2">
                {filteredPendingUsers.map((u) => {
                  const hasUnreadFromUser = Number(u.unread_from_user || 0) > 0;
                  const hasUnreadByUser = Number(u.unread_by_user || 0) > 0;
                  return (
                  <div
                    key={u.id}
                    className="card-soft"
                    style={{
                      borderColor: hasUnreadFromUser ? '#df6b77' : '#ecd494',
                      background: hasUnreadFromUser ? '#fff4f5' : '#fffcf3',
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                      <div>
                        <h3 style={{ margin: '0 0 4px', fontWeight: hasUnreadFromUser ? 900 : 700 }}>{u.name}</h3>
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

                    {u.admin_sent_count > 0 && (
                      <div style={{ marginTop: 8, fontSize: '0.78rem' }}>
                        {hasUnreadByUser ? (
                          <span style={{ color: '#9f1223', fontWeight: 800 }}>
                            ⏳ {u.unread_by_user} رسالة من الإدارة لم يفتحها بعد
                          </span>
                        ) : (
                          <span style={{ color: 'var(--emerald)', fontWeight: 700 }}>
                            ✓✓ قرأ رسائل الإدارة
                          </span>
                        )}
                      </div>
                    )}

                    <div style={{ display: 'flex', gap: 8, marginTop: 12, flexWrap: 'wrap' }}>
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
                        className={`btn btn-sm ${hasUnreadFromUser ? 'btn-primary' : 'btn-gold'}`}
                        style={{ flex: 1, fontWeight: hasUnreadFromUser ? 800 : 700 }}
                        onClick={() => openPreApprovalChat(u)}
                      >
                        <MessageCircle size={15} />
                        مراسلة
                        {hasUnreadFromUser ? (
                          <span className="unread-badge" style={{ background: '#fff', color: 'var(--crimson)' }}>
                            {u.unread_from_user} جديد
                          </span>
                        ) : u.pre_message_count > 0 ? (
                          ` (${u.pre_message_count})`
                        ) : (
                          ''
                        )}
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
                  );
                })}
              </div>
            )}
          </div>

          <div className="card">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10, marginBottom: 10 }}>
              <h2 style={{ margin: 0 }}>كل الأعضاء وإدارة الأدمن ({users.length})</h2>
              <SearchInput
                value={userSearch}
                onChange={setUserSearch}
                placeholder="ابحث بالاسم أو رقم الموبايل..."
                style={{ minWidth: 230 }}
              />
            </div>
            <p style={{ color: 'var(--text-muted)', fontSize: '0.88rem', marginTop: 0 }}>
              يمكنك ترقية أي عضو معتمد إلى <strong>مسؤول شات (Santa Claus)</strong> للرد وفتح الحوار في الشات فقط، أو إلى{' '}
              <strong>أدمن كامل</strong> لإدارة المجموعات والطلبات. جميع مسؤولي الشات والأدمن يظهرون في الشات بنفس اسم{' '}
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
                  {filteredUsers.length === 0 ? (
                    <tr>
                      <td colSpan={7} style={{ textAlign: 'center', color: 'var(--text-muted)', padding: 18 }}>
                        لا يوجد أعضاء مطابقون لبحثك 🔍
                      </td>
                    </tr>
                  ) : (
                  filteredUsers.map((u) => {
                    const ug = userGroupMap.get(u.id);
                    const hasUnreadFromUser = Number(u.unread_from_user || 0) > 0;
                    const hasUnreadByUser = Number(u.unread_by_user || 0) > 0;
                    return (
                    <tr
                      key={u.id}
                      style={hasUnreadFromUser ? { background: '#fff5f6' } : undefined}
                    >
                      <td>
                        <strong style={{ fontWeight: hasUnreadFromUser ? 900 : 700 }}>{u.name}</strong>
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
                          <span className="badge badge-admin">⭐ أدمن كامل</span>
                        ) : u.role === 'chat_mod' ? (
                          <span className="badge badge-santa">🎅 مسؤول شات (Santa Claus)</span>
                        ) : (
                          <span>مشارك</span>
                        )}
                      </td>
                      <td>
                        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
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
                            <select
                              className="form-control"
                              aria-label={`صلاحية ${u.name}`}
                              style={{ width: 'auto', padding: '5px 10px', fontSize: '0.82rem' }}
                              value={u.role}
                              onChange={(e) =>
                                handleUserAction(u.id, 'role', { role: e.target.value })
                              }
                            >
                              <option value="member">مشارك عادي</option>
                              <option value="chat_mod">مسؤول شات (Santa Claus)</option>
                              <option value="admin">أدمن كامل</option>
                            </select>
                          )}
                          {u.id !== currentUser.id && (
                            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                              <button
                                type="button"
                                className={`btn btn-sm ${hasUnreadFromUser ? 'btn-primary' : 'btn-outline'}`}
                                style={hasUnreadFromUser ? { fontWeight: 800 } : undefined}
                                onClick={() => openPreApprovalChat(u)}
                                title="مراسلة قبل/بعد الموافقة"
                              >
                                <MessageCircle size={14} />
                                رسالة
                                {hasUnreadFromUser ? (
                                  <span className="unread-badge" style={{ background: '#fff', color: 'var(--crimson)' }}>
                                    {u.unread_from_user} جديد
                                  </span>
                                ) : u.pre_message_count > 0 ? (
                                  ` (${u.pre_message_count})`
                                ) : (
                                  ''
                                )}
                              </button>
                              {u.admin_sent_count > 0 && (
                                hasUnreadByUser ? (
                                  <span
                                    style={{ fontSize: '0.72rem', color: '#9f1223', fontWeight: 800 }}
                                    title="رسائل أرسلتها الإدارة ولم يفتحها العضو بعد"
                                  >
                                    ⏳ {u.unread_by_user} غير مقروءة
                                  </span>
                                ) : (
                                  <span
                                    style={{ fontSize: '0.72rem', color: 'var(--emerald)', fontWeight: 700 }}
                                    title="قرأ العضو كل رسائل الإدارة"
                                  >
                                    ✓✓ مقروءة
                                  </span>
                                )
                              )}
                            </div>
                          )}
                          {(!u.is_super_admin || currentUser.is_super_admin) && (
                            <button
                              type="button"
                              className="btn btn-outline btn-sm"
                              onClick={() => openResetPassword(u)}
                              title="تغيير كلمة المرور"
                            >
                              <KeyRound size={14} />
                              الباسورد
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
                  })
                  )}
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
            {editingGroupId && groups.find((gr) => gr.id === editingGroupId)?.circle?.length > 0 && (
              <div className="alert alert-info" style={{ marginBottom: 14 }}>
                ℹ️ تعديل الأعضاء هنا <strong>يحفظ ترتيب السيركل الحالي</strong> كما هو، وأي أسماء جديدة تُضاف في نهاية السيركل تلقائياً بدون إعادة توزيع عشوائي.
              </div>
            )}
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
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginBottom: 8 }}>
                  <label className="form-label" style={{ margin: 0 }}>
                    اختر المشاركين في المجموعة ({newGroup.memberIds.length} محدد)
                  </label>
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                    {approvedUsers.length > 0 && (
                      <SearchInput
                        value={groupMemberSearch}
                        onChange={setGroupMemberSearch}
                        placeholder="ابحث عن عضو لإضافته..."
                        style={{ minWidth: 190 }}
                      />
                    )}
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
                </div>

                {approvedUsers.length === 0 ? (
                  <p style={{ color: 'var(--text-muted)' }}>لا يوجد أعضاء معتمدين بعد.</p>
                ) : filteredApprovedForGroup.length === 0 ? (
                  <p style={{ color: 'var(--text-muted)' }}>لا يوجد أعضاء معتمدون مطابقون لبحثك 🔍</p>
                ) : (
                  <div className="chip-list">
                    {filteredApprovedForGroup.map((u) => {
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

                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                    {g.status === 'draft' && (
                      <>
                        <button type="button" className="btn btn-outline btn-sm" onClick={() => startEditGroup(g)}>
                          تعديل الأعضاء
                        </button>
                        {g.circle.length > 0 ? (
                          confirmRegenGroupId === g.id ? (
                            <div style={{ display: 'inline-flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                              <span style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--crimson-dark)' }}>
                                توزيع عشوائي جديد؟
                              </span>
                              <button
                                type="button"
                                className="btn btn-gold btn-sm"
                                onClick={() => handleGenerateCircle(g.id)}
                              >
                                تأكيد
                              </button>
                              <button
                                type="button"
                                className="btn btn-outline btn-sm"
                                onClick={() => setConfirmRegenGroupId(null)}
                              >
                                إلغاء
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              className="btn btn-gold btn-sm"
                              onClick={() => setConfirmRegenGroupId(g.id)}
                            >
                              <Shuffle size={15} />
                              إعادة توزيع عشوائي
                            </button>
                          )
                        ) : (
                          <button
                            type="button"
                            className="btn btn-gold btn-sm"
                            onClick={() => handleGenerateCircle(g.id)}
                          >
                            <Shuffle size={15} />
                            عمل السيركل
                          </button>
                        )}
                      </>
                    )}

                    {g.circle.length > 0 && (
                      <>
                        <button
                          type="button"
                          className="btn btn-outline btn-sm"
                          disabled={busyGroupId === g.id}
                          onClick={() => handleCreateBackup(g)}
                          title="حفظ نسخة احتياطية من ترتيب السيركل الحالي"
                        >
                          <Save size={15} />
                          حفظ نسخة
                        </button>
                        <button
                          type="button"
                          className="btn btn-outline btn-sm"
                          disabled={busyGroupId === g.id}
                          onClick={() => handleExportCircleExcel(g)}
                          title="تصدير السيركل كشيت إكسل (كل واحد يجيب للي بعده)"
                        >
                          <Download size={15} />
                          تصدير إكسل
                        </button>
                      </>
                    )}

                    {g.status === 'draft' && (
                      <>
                        <input
                          ref={(el) => {
                            excelInputRefs.current[g.id] = el;
                          }}
                          type="file"
                          accept=".xlsx,.xls,.csv"
                          style={{ display: 'none' }}
                          onChange={(e) => handleImportCircleExcel(g, e.target.files?.[0])}
                        />
                        <button
                          type="button"
                          className="btn btn-outline btn-sm"
                          disabled={busyGroupId === g.id}
                          onClick={() => excelInputRefs.current[g.id]?.click()}
                          title="استيراد ترتيب السيركل من شيت إكسل"
                        >
                          <Upload size={15} />
                          استيراد إكسل
                        </button>
                      </>
                    )}

                    {(g.backups?.length || 0) > 0 && (
                      <button
                        type="button"
                        className={`btn btn-sm ${openBackupsGroupId === g.id ? 'btn-gold' : 'btn-outline'}`}
                        onClick={() =>
                          setOpenBackupsGroupId((prev) => (prev === g.id ? null : g.id))
                        }
                      >
                        <History size={15} />
                        النسخ الاحتياطية ({g.backups.length})
                      </button>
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
                            <bdi>{c.giver_name}</bdi>
                          </button>
                          <span style={{ color: 'var(--crimson)', fontWeight: 900, fontSize: '1.1rem' }}>←</span>
                          {idx === g.circle.length - 1 && (
                            <span className="circle-node" style={{ opacity: 0.75, cursor: 'default' }}>
                              <bdi>{g.circle[0].giver_name}</bdi> (نهاية الدائرة)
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
                            <th>إجراءات السيركل</th>
                          </tr>
                        </thead>
                        <tbody>
                          {g.circle.map((c, idx) => (
                            <tr key={c.id}>
                              <td>{idx + 1}</td>
                              <td><strong><bdi>{c.giver_name}</bdi></strong></td>
                              <td style={{ color: 'var(--crimson-dark)', fontWeight: 700 }}>🎁 <bdi>{c.receiver_name}</bdi></td>
                              <td>
                                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                                  {g.status === 'draft' && (
                                    <button
                                      type="button"
                                      className={`btn btn-sm ${picked.includes(c.giver_id) ? 'btn-gold' : 'btn-outline'}`}
                                      onClick={() => toggleSwapPick(g.id, c.giver_id)}
                                    >
                                      {picked.includes(c.giver_id) ? 'محدد ✓' : 'اختيار للتبديل'}
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    className="btn btn-outline btn-sm"
                                    onClick={() => openReplaceInCircle(g, c)}
                                    title="استبدال هذا العضو بعضو آخر غير منضم لمجموعة"
                                  >
                                    <RefreshCw size={13} />
                                    استبدال بآخر
                                  </button>
                                  <button
                                    type="button"
                                    className="btn btn-danger-outline btn-sm"
                                    onClick={() => openRemoveFromCircle(g, c)}
                                    title="إخراج من السيركل بدون حذف حسابه"
                                  >
                                    <UserMinus size={13} />
                                    إخراج
                                  </button>
                                </div>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}

                {openBackupsGroupId === g.id && (g.backups?.length || 0) > 0 && (
                  <div className="card-soft" style={{ marginTop: 14, background: '#fdfbf5' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10, flexWrap: 'wrap', gap: 8 }}>
                      <strong style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                        <History size={16} color="#c81e32" />
                        النسخ الاحتياطية المحفوظة ({g.backups.length})
                      </strong>
                      {g.status === 'published' && (
                        <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                          لاسترجاع نسخة قديمة، اضغط "إلغاء النشر" أولاً.
                        </span>
                      )}
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                      {g.backups.map((b) => (
                        <div
                          key={b.id}
                          style={{
                            background: '#fff',
                            border: '1px solid var(--border)',
                            borderRadius: 12,
                            padding: '10px 12px',
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            flexWrap: 'wrap',
                            gap: 10,
                          }}
                        >
                          <div style={{ minWidth: 200, flex: 1 }}>
                            <div style={{ fontWeight: 700, fontSize: '0.88rem' }}>
                              {b.label || 'نسخة محفوظة'} •{' '}
                              <span style={{ color: 'var(--emerald)' }}>{b.memberCount} أعضاء</span>
                            </div>
                            <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)', marginTop: 2 }}>
                              {formatTime(b.created_at)}
                              {b.created_by_name ? ` • بواسطة ${b.created_by_name}` : ''}
                            </div>
                            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 4, fontSize: '0.8rem', color: '#444', marginTop: 4, lineHeight: 1.5 }}>
                              {b.ring.map((r, rIdx) => (
                                <React.Fragment key={r.id || rIdx}>
                                  <bdi>{r.name}</bdi>
                                  <span style={{ color: 'var(--crimson)', fontWeight: 800 }}>←</span>
                                  {rIdx === b.ring.length - 1 && <bdi>{b.ring[0]?.name}</bdi>}
                                </React.Fragment>
                              ))}
                            </div>
                          </div>
                          <div style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
                            {g.status === 'draft' && (
                              <button
                                type="button"
                                className="btn btn-emerald btn-sm"
                                disabled={busyGroupId === g.id}
                                onClick={() => handleRestoreBackup(g, b.id)}
                              >
                                <RotateCcw size={14} />
                                استرجاع
                              </button>
                            )}
                            <button
                              type="button"
                              className="btn btn-danger-outline btn-sm"
                              onClick={() => handleDeleteBackup(g.id, b.id)}
                              title="حذف النسخة"
                            >
                              <Trash2 size={14} />
                            </button>
                          </div>
                        </div>
                      ))}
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
        <SantaChatModerator
          navIntent={navIntent}
          navState={navState}
          pushNav={pushNav}
          replaceNav={replaceNav}
          popNavOrReplace={popNavOrReplace}
        />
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
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10, marginBottom: 14 }}>
              <h3 style={{ margin: 0 }}>سجل الإشعارات الجماعية المرسلة ({announcements.length})</h3>
              {announcements.length > 0 && (
                confirmClearAllAnn ? (
                  <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                    <span style={{ fontSize: '0.85rem', color: 'var(--crimson-dark)', fontWeight: 700 }}>
                      متأكد من مسح كل الإشعارات؟
                    </span>
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      disabled={deletingAnnId === 'all'}
                      onClick={handleClearAllAnnouncements}
                    >
                      <Trash2 size={14} />
                      {deletingAnnId === 'all' ? 'جاري المسح...' : 'تأكيد مسح الكل'}
                    </button>
                    <button
                      type="button"
                      className="btn btn-outline btn-sm"
                      disabled={deletingAnnId === 'all'}
                      onClick={() => setConfirmClearAllAnn(false)}
                    >
                      إلغاء
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    className="btn btn-danger-outline btn-sm"
                    onClick={() => setConfirmClearAllAnn(true)}
                  >
                    <Trash2 size={14} />
                    مسح كل الإشعارات القديمة
                  </button>
                )
              )}
            </div>

            {announcements.length === 0 ? (
              <p style={{ color: 'var(--text-muted)', margin: 0 }}>لم يتم إرسال إشعارات جماعية بعد.</p>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {announcements.map((a) => (
                  <div key={a.id} className="card-soft">
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginBottom: 4 }}>
                      <strong>{a.title}</strong>
                      <div style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: '0.8rem', color: 'var(--text-muted)', flexWrap: 'wrap' }}>
                        <span className="badge badge-approved">
                          {a.target_type === 'all' ? 'الجميع' : a.group_name || 'مجموعة'}
                        </span>
                        <span>{a.sender_name || 'إدارة Secret Santa 🎅'}</span>
                        <span>{formatTime(a.created_at)}</span>
                        <button
                          type="button"
                          className="btn btn-danger-outline btn-sm"
                          style={{ padding: '3px 8px', fontSize: '0.76rem' }}
                          disabled={deletingAnnId === a.id || deletingAnnId === 'all'}
                          onClick={() => handleDeleteAnnouncement(a.id)}
                          title="حذف هذا الإشعار"
                        >
                          <Trash2 size={13} />
                          مسح
                        </button>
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
        <div className="modal-backdrop" onClick={() => !deleteLoading && closeDeleteModal()}>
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
                onClick={closeDeleteModal}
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

      {/* Admin Reset Password Modal */}
      {resetPwTarget && (
        <div className="modal-backdrop" onClick={() => !resetPwSaving && closeResetPasswordModal()}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <h3 style={{ marginTop: 0, display: 'flex', alignItems: 'center', gap: 8 }}>
              <KeyRound size={20} color="#c81e32" />
              تغيير كلمة المرور
            </h3>
            <p style={{ margin: '0 0 14px', fontSize: '0.92rem', color: 'var(--text-muted)' }}>
              تعيين كلمة مرور جديدة للمستخدم <strong>{resetPwTarget.name}</strong> ({resetPwTarget.phone}) حتى يتمكن من تسجيل الدخول.
            </p>
            <form onSubmit={handleResetPasswordSubmit}>
              <div className="form-group">
                <label className="form-label">كلمة المرور الجديدة (4 أحرف أو أرقام على الأقل)</label>
                <div style={{ display: 'flex', gap: 8 }}>
                  <input
                    type="text"
                    className="form-control"
                    placeholder="اكتب الباسورد الجديد أو اضغط توليد عشوائي"
                    value={resetPwValue}
                    onChange={(e) => setResetPwValue(e.target.value)}
                    minLength={4}
                    required
                    autoFocus
                  />
                  <button
                    type="button"
                    className="btn btn-outline btn-sm"
                    onClick={generateRandomPin}
                    title="توليد باسورد عشوائي"
                  >
                    <Dices size={16} />
                    عشوائي
                  </button>
                </div>
              </div>
              <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
                <button
                  type="button"
                  className="btn btn-outline"
                  disabled={resetPwSaving}
                  onClick={closeResetPasswordModal}
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  className="btn btn-primary"
                  disabled={resetPwSaving || resetPwValue.length < 4}
                >
                  <KeyRound size={16} />
                  {resetPwSaving ? 'جاري الحفظ...' : 'حفظ الباسورد الجديد'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Admin Direct Message / Pre-Approval Chat Modal */}
      {dmTargetUser && (
        <div className="modal-backdrop" onClick={() => !dmSending && !dmClearing && closeDmModal()}>
          <div className="modal-card" style={{ maxWidth: 560 }} onClick={(e) => e.stopPropagation()}>
            <h3 style={{ marginTop: 0, display: 'flex', alignItems: 'center', gap: 8 }}>
              <MessageCircle size={20} color="#c81e32" />
              مراسلة {dmTargetUser.name}
            </h3>
            <p style={{ margin: '0 0 10px', fontSize: '0.86rem', color: 'var(--text-muted)' }}>
              📱 {dmTargetUser.phone} • الحالة:{' '}
              <strong>
                {dmTargetUser.status === 'pending'
                  ? 'في انتظار الموافقة ⏳'
                  : dmTargetUser.status === 'approved'
                  ? 'معتمد ✅'
                  : 'مرفوض ❌'}
              </strong>{' '}
              — رسالتك هتوصله فوراً في شاشة الانتظار وإشعار الموبايل باسم إدارة Secret Santa.
            </p>

            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 10 }}>
              {[
                'أهلاً بك! من فضلك اكتب اسمك بالكامل عشان نقدر نوافق على حسابك 🎄',
                'ممكن تضيف أفكار أكتر في قائمة أمنياتك عشان تساعد السيكرت سانتا يختارلك هدية حلوة؟ 🎁',
                'تم استلام طلبك وجاري مراجعته من إدارة شباب شبين الكوم ⏳',
              ].map((tpl, idx) => (
                <button
                  key={idx}
                  type="button"
                  className="chip"
                  style={{ fontSize: '0.75rem', padding: '4px 10px' }}
                  onClick={() => setDmText(tpl)}
                >
                  قالب سريع {idx + 1}
                </button>
              ))}
            </div>

            <div
              ref={dmListRef}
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
                marginBottom: 12,
              }}
            >
              {dmMessages.length === 0 ? (
                <div style={{ textAlign: 'center', color: 'var(--text-muted)', fontSize: '0.86rem', padding: '16px 0' }}>
                  لا توجد رسائل بعد مع {dmTargetUser.name}. اكتب أول رسالة بالأسفل!
                </div>
              ) : (
                (() => {
                  const mineMsgs = dmMessages.filter((msg) => msg.is_mine);
                  const lastMineId = mineMsgs.length > 0 ? mineMsgs[mineMsgs.length - 1].id : null;
                  return dmMessages.map((m) => {
                    const showReceipt = m.is_mine && m.id === lastMineId;
                    const isReadByUser = Number(m.id) <= Number(dmMemberLastReadId || 0);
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
                              color: isReadByUser ? 'var(--emerald)' : 'var(--text-muted)',
                              fontWeight: isReadByUser ? 700 : 500,
                              textAlign: 'left',
                            }}
                          >
                            {isReadByUser ? '✓✓ قرأها العضو' : '✓ أُرسلت — لم يفتحها العضو بعد'}
                          </div>
                        )}
                      </div>
                    );
                  });
                })()
              )}
            </div>

            <form onSubmit={handleSendPreApprovalMessage} style={{ display: 'flex', gap: 8, marginBottom: 10 }}>
              <input
                type="text"
                className="form-control"
                placeholder={`اكتب رسالة لـ ${dmTargetUser.name}...`}
                value={dmText}
                onChange={(e) => setDmText(e.target.value)}
                autoFocus
              />
              <button type="submit" className="btn btn-primary" disabled={dmSending || !dmText.trim()}>
                <Send size={16} />
                {dmSending ? 'جاري الإرسال...' : 'إرسال'}
              </button>
            </form>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
              <div>
                {dmMessages.length > 0 && (
                  confirmClearDm ? (
                    <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                      <span style={{ fontSize: '0.82rem', color: 'var(--crimson-dark)', fontWeight: 700 }}>
                        متأكد من مسح الشات؟
                      </span>
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        disabled={dmClearing}
                        onClick={handleClearPreApprovalChat}
                      >
                        <Trash2 size={14} />
                        {dmClearing ? 'جاري المسح...' : 'تأكيد المسح'}
                      </button>
                      <button
                        type="button"
                        className="btn btn-outline btn-sm"
                        disabled={dmClearing}
                        onClick={() => setConfirmClearDm(false)}
                      >
                        إلغاء
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      className="btn btn-danger-outline btn-sm"
                      onClick={() => setConfirmClearDm(true)}
                    >
                      <Trash2 size={14} />
                      مسح الشات
                    </button>
                  )
                )}
              </div>
              <button
                type="button"
                className="btn btn-outline btn-sm"
                disabled={dmSending || dmClearing}
                onClick={closeDmModal}
              >
                إغلاق
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Replace Circle Member Modal */}
      {replaceTarget && (() => {
        const unassignedUsers = approvedUsers.filter((u) => !userGroupMap.has(u.id));
        const { group, memberRow } = replaceTarget;
        const prevRow = (group.circle || []).find((r) => r.receiver_id === memberRow.giver_id);
        return (
          <div className="modal-backdrop" onClick={() => !replaceSaving && closeReplaceModal()}>
            <div className="modal-card" onClick={(e) => e.stopPropagation()}>
              <h3 style={{ marginTop: 0, display: 'flex', alignItems: 'center', gap: 8 }}>
                <RefreshCw size={20} color="#c81e32" />
                استبدال عضو في سيركل {group.name}
              </h3>
              <p style={{ margin: '0 0 10px', fontSize: '0.92rem' }}>
                العضو المنسحب: <strong>{memberRow.giver_name}</strong>
              </p>
              <div className="alert alert-info" style={{ fontSize: '0.86rem', lineHeight: 1.7 }}>
                <div>• كان يستلم هدية من: <strong>{prevRow?.giver_name || '—'}</strong></div>
                <div>• وكان هيجيب هدية لـ: <strong>{memberRow.receiver_name}</strong></div>
                <div style={{ marginTop: 6 }}>
                  🔄 العضو البديل هيدخل <strong>نفس المكان</strong>، وهيتم <strong>مسح الشات القديم لهذين الطرفين فقط</strong> وإرسال إشعارات جديدة للمعنيين (دون تغيير باقي السيركل ودون حذف حساب المنسحب).
                </div>
              </div>

              {unassignedUsers.length === 0 ? (
                <div>
                  <div className="alert alert-error">
                    لا يوجد حالياً أي أعضاء معتمدين غير منضمين لمجموعات! وافق على عضو جديد أولاً أو استخدم زر «إخراج».
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                    <button type="button" className="btn btn-outline" onClick={closeReplaceModal}>
                      إغلاق
                    </button>
                  </div>
                </div>
              ) : (
                <form onSubmit={handleConfirmReplaceInCircle}>
                  <div className="form-group">
                    <label className="form-label">اختر العضو البديل (غير منضم لأي سيركل حالياً)</label>
                    <select
                      className="form-control"
                      value={replaceNewUserId}
                      onChange={(e) => setReplaceNewUserId(e.target.value)}
                      required
                    >
                      <option value="">-- اختر العضو البديل --</option>
                      {unassignedUsers.map((u) => (
                        <option key={u.id} value={u.id}>
                          {u.name} ({formatGender(u.gender)} • {u.phone})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
                    <button
                      type="button"
                      className="btn btn-outline"
                      disabled={replaceSaving}
                      onClick={closeReplaceModal}
                    >
                      إلغاء
                    </button>
                    <button
                      type="submit"
                      className="btn btn-emerald"
                      disabled={replaceSaving || !replaceNewUserId}
                    >
                      <RefreshCw size={15} />
                      {replaceSaving ? 'جاري الاستبدال...' : 'تأكيد الاستبدال وإرسال الإشعارات'}
                    </button>
                  </div>
                </form>
              )}
            </div>
          </div>
        );
      })()}

      {/* Remove / Withdraw Member from Circle Modal */}
      {removeCircleTarget && (() => {
        const { group, memberRow, prevGiverName } = removeCircleTarget;
        const willDissolve = (group.circle?.length || 0) <= 2;
        return (
          <div className="modal-backdrop" onClick={() => !removingFromCircle && closeRemoveCircleModal()}>
            <div className="modal-card" onClick={(e) => e.stopPropagation()}>
              <h3 style={{ marginTop: 0, color: 'var(--crimson-dark)', display: 'flex', alignItems: 'center', gap: 8 }}>
                <UserMinus size={20} />
                إخراج عضو من سيركل {group.name}
              </h3>
              <p style={{ margin: '0 0 12px', fontSize: '0.94rem' }}>
                هل تريد إخراج <strong>{memberRow.giver_name}</strong> من هذا السيركل؟{' '}
                <span style={{ color: 'var(--text-muted)', fontSize: '0.86rem' }}>(سيظل حسابه مسجلاً في الموقع)</span>
              </p>

              {willDissolve ? (
                <div className="alert alert-info" style={{ fontSize: '0.88rem', lineHeight: 1.7 }}>
                  لأن السيركل لن يتبقى فيه سوى شخص واحد، سيتم <strong>إلغاء السيركل الحالي</strong> وإرجاع المجموعة إلى مسودة.
                </div>
              ) : (
                <div className="alert alert-info" style={{ fontSize: '0.88rem', lineHeight: 1.75 }}>
                  <div>• كان يستلم هدية من: <strong>{prevGiverName}</strong></div>
                  <div>• وكان هيجيب هدية لـ: <strong>{memberRow.receiver_name}</strong></div>
                  <div style={{ marginTop: 6, padding: '8px 10px', background: '#fff', borderRadius: 10, border: '1px solid #ebc978' }}>
                    🔄 <strong>ترحيل الهدية عند الإخراج:</strong> <strong>{prevGiverName}</strong> هيجيب هدية لـ{' '}
                    <strong>{memberRow.receiver_name}</strong>، وهيتفتح بينهم شات جديد نظيف مع إرسال إشعار لهما فقط.
                  </div>
                </div>
              )}

              <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
                <button
                  type="button"
                  className="btn btn-outline"
                  disabled={removingFromCircle}
                  onClick={closeRemoveCircleModal}
                >
                  إلغاء
                </button>
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={removingFromCircle}
                  onClick={handleConfirmRemoveFromCircle}
                >
                  <UserMinus size={15} />
                  {removingFromCircle ? 'جاري الإخراج...' : 'تأكيد الإخراج من السيركل'}
                </button>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
}
