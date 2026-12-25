import React, { useCallback, useEffect, useRef, useState } from 'react';
import { LogOut, Shield, Gift, Smartphone, MessageSquareHeart, Bell, BellRing } from 'lucide-react';
import {
  apiRequest,
  enablePushNotifications,
  getCurrentPushSubscription,
  getToken,
  isIosDevice,
  isStandalonePwa,
  setToken,
} from './api';
import RegisterWizard from './components/RegisterWizard';
import PendingScreen from './components/PendingScreen';
import ParticipantView from './components/ParticipantView';
import AdminPanel from './components/AdminPanel';
import SantaChatModerator from './components/SantaChatModerator';
import InstallAndPushBanner from './components/InstallAndPushBanner';

function parseNavIntentFromUrl(urlStr) {
  try {
    const u = new URL(urlStr, window.location.origin);
    const open = u.searchParams.get('open');
    if (!open) return null;
    return {
      seq: Date.now() + Math.random(),
      open,
      threadId: u.searchParams.get('thread') ? Number(u.searchParams.get('thread')) : null,
      userId: u.searchParams.get('userId') ? Number(u.searchParams.get('userId')) : null,
    };
  } catch {
    return null;
  }
}

export default function App() {
  const urlParams = new URLSearchParams(window.location.search);
  const initialAuthMode = urlParams.get('login') === '1' ? 'login' : 'register';
  const initialShowGuide = localStorage.getItem('ss_hide_mobile_guide') !== '1';

  const makeDefaultNavState = (overrides = {}) => ({
    __ss: true,
    __depth: 0,
    appView: 'participant',
    showMobileGuide: initialShowGuide,
    authMode: initialAuthMode,
    registerStep: 0,
    participantTab: 'matches',
    participantThreadId: null,
    adminSubtab: 'users',
    adminModal: null,
    adminDmUserId: null,
    santaThreadId: null,
    ...overrides,
  });

  const restoredFromHistoryRef = useRef(Boolean(window.history.state?.__ss));
  const initialNavState = window.history.state?.__ss
    ? window.history.state
    : makeDefaultNavState();

  const [user, setUser] = useState(null);
  const [appInfo, setAppInfo] = useState(null);
  const [booting, setBooting] = useState(true);
  const [navState, setNavState] = useState(initialNavState);
  const navStateRef = useRef(initialNavState);
  const [navIntent, setNavIntent] = useState(() => parseNavIntentFromUrl(window.location.href));
  const [deferredPrompt, setDeferredPrompt] = useState(null);
  const [pushSubscribed, setPushSubscribed] = useState(false);
  const [pushSupported, setPushSupported] = useState(true);
  const [enablingPush, setEnablingPush] = useState(false);
  const [pushBannerErr, setPushBannerErr] = useState('');

  const ios = isIosDevice();
  const standalone = isStandalonePwa();
  const view = navState.appView;
  const showMobileGuide = navState.showMobileGuide;

  const pushNav = useCallback((patch) => {
    const curr = navStateRef.current;
    const changed = Object.keys(patch).some((k) => curr[k] !== patch[k]);
    if (!changed) return;
    const next = {
      ...curr,
      ...patch,
      __ss: true,
      __depth: (curr.__depth || 0) + 1,
    };
    navStateRef.current = next;
    setNavState(next);
    window.history.pushState(next, '', window.location.pathname + window.location.search);
  }, []);

  const replaceNav = useCallback((patch) => {
    const curr = navStateRef.current;
    const next = { ...curr, ...patch, __ss: true };
    navStateRef.current = next;
    setNavState(next);
    window.history.replaceState(next, '', window.location.pathname + window.location.search);
  }, []);

  const popNavOrReplace = useCallback((predicate, fallbackPatch) => {
    const curr = navStateRef.current;
    if ((curr.__depth || 0) > 0 && predicate(curr)) {
      window.history.back();
    } else {
      replaceNav(fallbackPatch);
    }
  }, [replaceNav]);

  const setView = useCallback(
    (nextView) => {
      pushNav({ appView: nextView, adminModal: null, adminDmUserId: null });
    },
    [pushNav]
  );

  useEffect(() => {
    if (!window.history.state?.__ss) {
      window.history.replaceState(navStateRef.current, '', window.location.pathname + window.location.search);
    }
    const onPopState = (e) => {
      if (e.state && e.state.__ss) {
        navStateRef.current = e.state;
        setNavState(e.state);
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const prevScreenKeyRef = useRef(null);
  const screenKey = `${Boolean(user)}:${user?.status || ''}:${navState.appView}:${navState.participantTab}:${navState.adminSubtab}:${navState.authMode}:${navState.registerStep}`;
  useEffect(() => {
    if (prevScreenKeyRef.current && prevScreenKeyRef.current !== screenKey) {
      window.scrollTo({ top: 0, behavior: 'instant' });
    }
    prevScreenKeyRef.current = screenKey;
  }, [screenKey]);

  useEffect(() => {
    const onBeforeInstall = (e) => {
      e.preventDefault();
      setDeferredPrompt(e);
    };
    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    return () => window.removeEventListener('beforeinstallprompt', onBeforeInstall);
  }, []);

  useEffect(() => {
    if (!('serviceWorker' in navigator)) return;
    const onSwMessage = (event) => {
      if (event.data?.type === 'OPEN_NOTIFICATION' && event.data.url) {
        const parsed = parseNavIntentFromUrl(event.data.url);
        if (parsed) setNavIntent(parsed);
      }
    };
    navigator.serviceWorker.addEventListener('message', onSwMessage);
    return () => navigator.serviceWorker.removeEventListener('message', onSwMessage);
  }, []);

  useEffect(() => {
    if (!user || !navIntent) return;
    const hadOpenParam = window.location.search.includes('open=');
    const homeView =
      user.role === 'admin' ? 'admin' : user.role === 'chat_mod' ? 'santa_chat' : 'participant';

    if (hadOpenParam) {
      const baseState = makeDefaultNavState({
        appView: homeView,
        showMobileGuide: navStateRef.current.showMobileGuide,
      });
      navStateRef.current = baseState;
      setNavState(baseState);
      window.history.replaceState(baseState, '', '/');
    }

    if (navIntent.open === 'chat') {
      pushNav({
        appView: 'participant',
        participantTab: 'chat',
        participantThreadId: navIntent.threadId || navStateRef.current.participantThreadId,
        adminModal: null,
        adminDmUserId: null,
      });
    } else if (navIntent.open === 'pending_chat' && user.status === 'approved') {
      pushNav({
        appView: 'participant',
        participantTab: 'chat',
        participantThreadId: 'admin_dm',
        adminModal: null,
        adminDmUserId: null,
      });
    } else if (navIntent.open === 'matches') {
      if (hadOpenParam) {
        replaceNav({ appView: 'participant', participantTab: 'matches' });
      } else {
        pushNav({ appView: 'participant', participantTab: 'matches', adminModal: null, adminDmUserId: null });
      }
    } else if (navIntent.open === 'admin_dm' && user.role === 'admin') {
      pushNav({
        appView: 'admin',
        adminSubtab: 'users',
        adminModal: 'dm',
        adminDmUserId: navIntent.userId || null,
      });
    } else if (navIntent.open === 'santa_chat') {
      if (user.role === 'admin') {
        pushNav({
          appView: 'admin',
          adminSubtab: 'chats',
          adminModal: null,
          adminDmUserId: null,
          santaThreadId: navIntent.threadId || navStateRef.current.santaThreadId,
        });
      } else if (user.role === 'chat_mod') {
        pushNav({
          appView: 'santa_chat',
          santaThreadId: navIntent.threadId || navStateRef.current.santaThreadId,
        });
      }
    }
  }, [user?.id, navIntent?.seq]);

  useEffect(() => {
    const init = async () => {
      try {
        const info = await apiRequest('/info');
        setAppInfo(info);
      } catch {
        // ignore
      }

      if (getToken()) {
        try {
          const me = await apiRequest('/auth/me');
          setUser(me.user);
          if (!navIntent) {
            const defaultView =
              me.user.role === 'admin'
                ? 'admin'
                : me.user.role === 'chat_mod'
                ? 'santa_chat'
                : 'participant';
            if (!restoredFromHistoryRef.current) {
              replaceNav({ appView: defaultView });
            } else if (
              (navStateRef.current.appView === 'admin' && me.user.role !== 'admin') ||
              (navStateRef.current.appView === 'santa_chat' && me.user.role !== 'chat_mod')
            ) {
              replaceNav({ appView: defaultView });
            }
          }
        } catch {
          setToken('');
        }
      }
      setBooting(false);
    };
    init();
  }, []);

  useEffect(() => {
    const supported = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
    setPushSupported(supported);
    if (supported && user) {
      getCurrentPushSubscription()
        .then((sub) => setPushSubscribed(Boolean(sub)))
        .catch(() => {});
    } else {
      setPushSubscribed(false);
    }
  }, [user?.id]);

  const handleAuthSuccess = (loggedUser) => {
    setUser(loggedUser);
    const defaultView =
      loggedUser.role === 'admin'
        ? 'admin'
        : loggedUser.role === 'chat_mod'
        ? 'santa_chat'
        : 'participant';
    const nextBase = makeDefaultNavState({
      appView: defaultView,
      showMobileGuide: navStateRef.current.showMobileGuide,
    });
    navStateRef.current = nextBase;
    setNavState(nextBase);
    window.history.replaceState(nextBase, '', '/');
  };

  const handleLogout = async () => {
    try {
      await apiRequest('/auth/logout', { method: 'POST' });
    } catch {
      // ignore
    }
    setToken('');
    setUser(null);
    apiRequest('/info').then(setAppInfo).catch(() => {});
    const resetBase = makeDefaultNavState({
      appView: 'participant',
      authMode: 'login',
      showMobileGuide: navStateRef.current.showMobileGuide,
    });
    navStateRef.current = resetBase;
    setNavState(resetBase);
    window.history.replaceState(resetBase, '', '/');
  };

  const handleDismissGuide = () => {
    localStorage.setItem('ss_hide_mobile_guide', '1');
    popNavOrReplace((s) => Boolean(s.showMobileGuide), { showMobileGuide: false });
  };

  const handleToggleGuide = () => {
    if (navStateRef.current.showMobileGuide) {
      localStorage.setItem('ss_hide_mobile_guide', '1');
      popNavOrReplace((s) => Boolean(s.showMobileGuide), { showMobileGuide: false });
    } else {
      localStorage.removeItem('ss_hide_mobile_guide');
      pushNav({ showMobileGuide: true });
    }
  };

  const handleQuickEnablePush = async () => {
    if (ios && !standalone) {
      localStorage.removeItem('ss_hide_mobile_guide');
      pushNav({ showMobileGuide: true });
      return;
    }
    setEnablingPush(true);
    setPushBannerErr('');
    try {
      await enablePushNotifications();
      setPushSubscribed(true);
    } catch (err) {
      setPushBannerErr(err.message);
      localStorage.removeItem('ss_hide_mobile_guide');
      pushNav({ showMobileGuide: true });
    } finally {
      setEnablingPush(false);
    }
  };

  return (
    <>
      <div className="snow-backdrop" />
      <div className="app-shell">
        <header className="topbar">
          <div className="topbar-inner">
            <div className="brand">
              <div className="brand-logo">
                <img src="/logo.jpg" alt="اجتماع شباب كنيسة مارمينا" />
              </div>
              <div>
                <div className="brand-title">Secret Santa — شباب شبين الكوم</div>
                <div className="brand-sub">اجتماع شباب كنيسة مارمينا 🎄</div>
              </div>
            </div>

            <div className="nav-actions">
              {user && pushSupported && (
                pushSubscribed ? (
                  <button
                    type="button"
                    className="nav-pill"
                    style={{ background: 'rgba(25, 122, 84, 0.35)', borderColor: '#3cb982', color: '#dff8ec' }}
                    onClick={handleToggleGuide}
                    title="إعدادات الإشعارات والصوت"
                  >
                    <BellRing size={16} />
                    الإشعارات شغالة
                  </button>
                ) : (
                  <button
                    type="button"
                    className="nav-pill active"
                    onClick={handleQuickEnablePush}
                    disabled={enablingPush}
                  >
                    <Bell size={16} />
                    {enablingPush ? 'جاري التفعيل...' : 'فعّل الإشعارات 🔔'}
                  </button>
                )
              )}

              <button
                type="button"
                className={`nav-pill ${showMobileGuide ? 'active' : ''}`}
                onClick={handleToggleGuide}
              >
                <Smartphone size={16} />
                تثبيت الموبايل
              </button>

              {user && (
                <>
                  <span style={{ color: '#e9efe9', fontSize: '0.88rem', fontWeight: 700, marginLeft: 6 }}>
                    أهلاً، {user.name}
                  </span>

                  {user.status === 'approved' && user.role === 'chat_mod' && (
                    <>
                      <button
                        type="button"
                        className={`nav-pill ${view === 'santa_chat' ? 'active' : ''}`}
                        onClick={() => setView('santa_chat')}
                      >
                        <MessageSquareHeart size={16} />
                        غرفة Santa Claus
                      </button>
                      <button
                        type="button"
                        className={`nav-pill ${view === 'participant' ? 'active' : ''}`}
                        onClick={() => setView('participant')}
                      >
                        <Gift size={16} />
                        لعبتي والشات
                      </button>
                    </>
                  )}

                  {user.status === 'approved' && user.role === 'admin' && (
                    <>
                      <button
                        type="button"
                        className={`nav-pill ${view === 'admin' ? 'active' : ''}`}
                        onClick={() => setView('admin')}
                      >
                        <Shield size={16} />
                        لوحة الأدمن
                      </button>
                      <button
                        type="button"
                        className={`nav-pill ${view === 'participant' ? 'active' : ''}`}
                        onClick={() => setView('participant')}
                      >
                        <Gift size={16} />
                        لعبتي والشات
                      </button>
                    </>
                  )}

                  <button type="button" className="nav-pill danger" onClick={handleLogout}>
                    <LogOut size={16} />
                    خروج
                  </button>
                </>
              )}
            </div>
          </div>
        </header>

        <main className="main-container">
          {!booting && user && pushSupported && !pushSubscribed && !showMobileGuide && (
            <div
              className="card"
              style={{
                marginBottom: 16,
                padding: '12px 16px',
                background: 'linear-gradient(135deg, #fff5df 0%, #fffdf9 100%)',
                borderColor: '#e5a93c',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 12,
                flexWrap: 'wrap',
              }}
            >
              <div style={{ fontSize: '0.92rem', fontWeight: 700 }}>
                {ios && !standalone
                  ? '🍏 لتفعيل إشعارات الآيفون: اضغط مشاركة ⬆️ ثم «إضافة للشاشة الرئيسية» وافتح التطبيق من الأيقونة'
                  : '🔔 فعّل إشعارات الموبايل بضغطة واحدة عشان يوصلك كل رسالة وإشعار جماعي فوراً!'}
              </div>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={handleQuickEnablePush}
                disabled={enablingPush}
              >
                <Bell size={15} />
                {ios && !standalone
                  ? 'عرض الخطوات'
                  : enablingPush
                  ? 'جاري التفعيل...'
                  : 'تفعيل الإشعارات الآن'}
              </button>
            </div>
          )}

          {pushBannerErr && <div className="alert alert-error">{pushBannerErr}</div>}

          {!booting && showMobileGuide && (
            <div style={!user ? { maxWidth: 680, margin: '0 auto' } : undefined}>
              <InstallAndPushBanner
                user={user}
                deferredPrompt={deferredPrompt}
                onClearPrompt={() => setDeferredPrompt(null)}
                pushSubscribed={pushSubscribed}
                pushSupported={pushSupported}
                onPushStatusChange={setPushSubscribed}
                compact
                onClose={handleDismissGuide}
              />
            </div>
          )}

          {booting ? (
            <div className="card" style={{ maxWidth: 460, margin: '40px auto', textAlign: 'center' }}>
              جاري التحميل... 🎄
            </div>
          ) : !user ? (
            <RegisterWizard
              initialMode={initialAuthMode}
              appInfo={appInfo}
              navState={navState}
              pushNav={pushNav}
              popNavOrReplace={popNavOrReplace}
              onSuccess={handleAuthSuccess}
            />
          ) : user.status !== 'approved' ? (
            <PendingScreen user={user} onRefreshUser={setUser} navIntent={navIntent} />
          ) : user.role === 'admin' && view === 'admin' ? (
            <AdminPanel
              currentUser={user}
              navIntent={navIntent}
              navState={navState}
              pushNav={pushNav}
              replaceNav={replaceNav}
              popNavOrReplace={popNavOrReplace}
              onRegistrationChange={(open) =>
                setAppInfo((prev) => ({ ...(prev || {}), registrationOpen: open }))
              }
            />
          ) : user.role === 'chat_mod' && view === 'santa_chat' ? (
            <SantaChatModerator
              navIntent={navIntent}
              navState={navState}
              pushNav={pushNav}
              replaceNav={replaceNav}
              popNavOrReplace={popNavOrReplace}
            />
          ) : (
            <ParticipantView
              user={user}
              onRefreshUser={setUser}
              navIntent={navIntent}
              navState={navState}
              pushNav={pushNav}
              replaceNav={replaceNav}
              popNavOrReplace={popNavOrReplace}
            />
          )}
        </main>
      </div>
    </>
  );
}
