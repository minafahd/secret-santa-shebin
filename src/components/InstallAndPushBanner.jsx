import React, { useState } from 'react';
import {
  Smartphone,
  Bell,
  BellOff,
  Download,
  Share,
  X,
  CheckCircle2,
  Sparkles,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  apiRequest,
  disablePushNotifications,
  enablePushNotifications,
  isIosDevice,
  isSoundMuted,
  isStandalonePwa,
  playChristmasChime,
  setSoundMuted,
} from '../api';

export default function InstallAndPushBanner({
  user,
  deferredPrompt,
  onClearPrompt,
  pushSubscribed,
  pushSupported,
  onPushStatusChange,
  compact = false,
  onClose,
}) {
  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');
  const [errMsg, setErrMsg] = useState('');
  const [muted, setMuted] = useState(() => isSoundMuted());

  const ios = isIosDevice();
  const standalone = isStandalonePwa();

  const handleInstallClick = async () => {
    if (!deferredPrompt) return;
    deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    if (outcome === 'accepted') {
      setStatusMsg('تم تثبيت التطبيق على جهازك بنجاح 🎉');
      onClearPrompt?.();
    }
  };

  const handleEnablePush = async () => {
    setBusy(true);
    setErrMsg('');
    setStatusMsg('');
    try {
      await enablePushNotifications();
      onPushStatusChange?.(true);
      setStatusMsg('تم تفعيل إشعارات الموبايل بنجاح 🔔 ستصلك الرسائل والإشعارات الجماعية فوراً!');
    } catch (err) {
      setErrMsg(err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleDisablePush = async () => {
    setBusy(true);
    setErrMsg('');
    setStatusMsg('');
    try {
      await disablePushNotifications();
      onPushStatusChange?.(false);
      setStatusMsg('تم إيقاف الإشعارات على هذا الجهاز.');
    } catch (err) {
      setErrMsg(err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleTestPush = async () => {
    setBusy(true);
    setErrMsg('');
    setStatusMsg('');
    try {
      playChristmasChime();
      const res = await apiRequest('/push/test', { method: 'POST' });
      if (res.sent > 0) {
        setStatusMsg(
          `تم إرسال إشعار تجريبي بنجاح إلى ${res.sent} جهاز! تفقد شريط الإشعارات 🔔`
        );
      } else if (res.failed > 0) {
        const detail = res.errors?.[0]?.message || `كود ${res.errors?.[0]?.statusCode || ''}`;
        setErrMsg(`فشل إرسال الإشعار (${detail}) — جرب إيقاف الإشعارات ثم تفعيلها من جديد.`);
      } else {
        setErrMsg('لا يوجد اشتراك نشط حالياً — اضغط تفعيل الإشعارات أولاً.');
      }
    } catch (err) {
      setErrMsg(err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleToggleSound = () => {
    const next = !muted;
    setSoundMuted(next);
    setMuted(next);
    if (!next) {
      playChristmasChime();
    }
  };

  return (
    <div
      className="card"
      style={{
        marginBottom: compact ? 16 : 20,
        background: 'linear-gradient(135deg, #fffdf9 0%, #eef8f3 100%)',
        borderColor: '#b7dec9',
        position: 'relative',
      }}
    >
      {onClose && (
        <button
          type="button"
          onClick={onClose}
          aria-label="إغلاق"
          style={{
            position: 'absolute',
            top: 12,
            left: 12,
            background: '#fff',
            border: '1px solid var(--border)',
            borderRadius: 999,
            width: 30,
            height: 30,
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            cursor: 'pointer',
          }}
        >
          <X size={16} />
        </button>
      )}

      <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12, flexWrap: 'wrap' }}>
        <div
          style={{
            width: 44,
            height: 44,
            borderRadius: 12,
            background: 'var(--emerald)',
            color: '#fff',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            flexShrink: 0,
          }}
        >
          <Smartphone size={22} />
        </div>

        <div style={{ flex: 1, minWidth: 230 }}>
          <h3 style={{ margin: '0 0 6px', fontSize: '1.05rem' }}>
            📱 تثبيت التطبيق على الموبايل (آيفون وأندرويد) + الإشعارات
          </h3>

          {standalone ? (
            <div className="badge badge-approved" style={{ marginBottom: 8 }}>
              <CheckCircle2 size={14} /> التطبيق مثبّت ويعمل من الشاشة الرئيسية!
            </div>
          ) : (
            <div style={{ fontSize: '0.88rem', color: 'var(--text-dark)', lineHeight: 1.7 }}>
              {deferredPrompt ? (
                <div style={{ marginBottom: 10 }}>
                  <p style={{ margin: '0 0 8px', color: 'var(--text-muted)' }}>
                    يمكنك تثبيت <strong>Secret Santa — شباب شبين الكوم</strong> على موبايلك كتطبيق مستقل لسهولة الفتح واستقبال الإشعارات:
                  </p>
                  <button type="button" className="btn btn-emerald btn-sm" onClick={handleInstallClick}>
                    <Download size={16} />
                    تثبيت التطبيق على الموبايل الآن
                  </button>
                </div>
              ) : ios ? (
                <div className="card-soft" style={{ background: '#fff', marginBottom: 10, padding: 12 }}>
                  <strong>🍏 لمستخدمي الآيفون (iPhone / iPad):</strong>
                  <ol style={{ margin: '6px 0 0', paddingRight: 18, color: 'var(--text-muted)' }}>
                    <li>افتح الرابط في متصفح <strong>Safari</strong>.</li>
                    <li>
                      اضغط على زر المشاركة <Share size={14} style={{ verticalAlign: 'middle' }} /> بالأسفل.
                    </li>
                    <li>
                      اختر <strong>"إضافة إلى الشاشة الرئيسية" (Add to Home Screen)</strong>، ثم افتح التطبيق من الأيقونة على شاشتك لتفعيل الإشعارات!
                    </li>
                  </ol>
                </div>
              ) : (
                <div className="card-soft" style={{ background: '#fff', marginBottom: 10, padding: 12 }}>
                  <strong>🤖 للأندرويد والآيفون:</strong>
                  <div style={{ color: 'var(--text-muted)', marginTop: 4 }}>
                    • <strong>أندرويد (Chrome):</strong> اضغط قائمة <strong>⋮</strong> بالأعلى ←{' '}
                    <strong>تثبيت التطبيق / إضافة إلى الشاشة الرئيسية</strong>.
                    <br />• <strong>آيفون (Safari):</strong> اضغط زر المشاركة <strong>⬆️</strong> بالأسفل ←{' '}
                    <strong>إضافة إلى الشاشة الرئيسية (Add to Home Screen)</strong>.
                  </div>
                </div>
              )}
            </div>
          )}

          {user && (
            <div style={{ marginTop: 8, paddingTop: 10, borderTop: '1px dashed #c8dfd1' }}>
              {ios && !standalone ? (
                <div style={{ fontSize: '0.84rem', color: '#7c5100', fontWeight: 700 }}>
                  🔔 لتفعيل إشعارات الآيفون: أضف التطبيق إلى الشاشة الرئيسية أولاً ثم افتحه من الأيقونة واضغط تفعيل الإشعارات.
                </div>
              ) : !pushSupported ? (
                <div style={{ fontSize: '0.84rem', color: 'var(--text-muted)' }}>
                  المتصفح الحالي لا يدعم إشعارات Push — جرب Chrome على أندرويد أو Safari بعد إضافة التطبيق للشاشة الرئيسية على آيفون.
                </div>
              ) : (
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                  {pushSubscribed ? (
                    <>
                      <span className="badge badge-approved">
                        <Bell size={13} /> إشعارات الموبايل مفعّلة
                      </span>
                      <button
                        type="button"
                        className="btn btn-outline btn-sm"
                        onClick={handleTestPush}
                        disabled={busy}
                      >
                        <Sparkles size={14} />
                        إرسال إشعار تجريبي + رنة الكريسماس
                      </button>
                      <button
                        type="button"
                        className="btn btn-danger-outline btn-sm"
                        onClick={handleDisablePush}
                        disabled={busy}
                      >
                        <BellOff size={14} />
                        إيقاف
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      onClick={handleEnablePush}
                      disabled={busy}
                    >
                      <Bell size={15} />
                      {busy ? 'جاري التفعيل...' : 'تفعيل إشعارات الرسائل والتنبيهات على الموبايل'}
                    </button>
                  )}

                  <button
                    type="button"
                    className="btn btn-outline btn-sm"
                    onClick={handleToggleSound}
                    title="نغمة الكريسماس داخل التطبيق"
                  >
                    {muted ? <VolumeX size={14} /> : <Volume2 size={14} />}
                    {muted ? 'الصوت: صامت' : 'صوت الكريسماس 🎄'}
                  </button>
                </div>
              )}
            </div>
          )}

          {statusMsg && <div className="alert alert-success" style={{ marginTop: 10, marginBottom: 0 }}>{statusMsg}</div>}
          {errMsg && <div className="alert alert-error" style={{ marginTop: 10, marginBottom: 0 }}>{errMsg}</div>}
        </div>
      </div>
    </div>
  );
}
