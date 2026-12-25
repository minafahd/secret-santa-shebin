import React, { useState } from 'react';
import { Gift, ArrowLeft, ArrowRight, CheckCircle2, LogIn, UserPlus } from 'lucide-react';
import { apiRequest, setToken, formatGender } from '../api';
import WishlistEditor from './WishlistEditor';

const STEPS = ['البيانات الأساسية', 'البيانات الشخصية', 'قائمة الأمنيات', 'مراجعة وتأكيد'];

export default function RegisterWizard({
  initialMode = 'register',
  appInfo,
  navState,
  pushNav,
  popNavOrReplace,
  onSuccess,
}) {
  const registrationOpen = appInfo?.registrationOpen !== false;
  const [localAuthMode, setLocalAuthMode] = useState(initialMode); // 'register' | 'login'
  const [localStep, setLocalStep] = useState(0);
  const authMode = registrationOpen ? (navState?.authMode ?? localAuthMode) : 'login';
  const step = navState?.registerStep ?? localStep;
  const setAuthMode = (nextMode) => {
    setLocalAuthMode(nextMode);
    if (pushNav) pushNav({ authMode: nextMode, registerStep: 0 });
  };
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  // Login form
  const [loginPhone, setLoginPhone] = useState('');
  const [loginPassword, setLoginPassword] = useState('');

  // Registration wizard state
  const [form, setForm] = useState({
    name: '',
    phone: '',
    password: '',
    gender: 'male',
    birth_date: '',
    wishlist: { items: [], notes: '' },
  });

  const validateStep = (s) => {
    setError('');
    if (s === 0) {
      if (form.name.trim().length < 2) return 'من فضلك اكتب اسمك بالكامل';
      if (form.phone.replace(/\D/g, '').length < 10) return 'من فضلك اكتب رقم تليفون صحيح';
      if (form.password.length < 4) return 'كلمة المرور يجب أن تكون 4 أحرف أو أرقام على الأقل';
    }
    if (s === 1) {
      if (!form.gender) return 'اختر النوع';
      if (!form.birth_date) return 'اختر تاريخ الميلاد';
    }
    if (s === 2) {
      if (form.wishlist.items.length === 0 && !form.wishlist.notes.trim()) {
        return 'أضف على الأقل أمنية واحدة أو ملاحظة تساعد السيكرت سانتا يختارلك هدية حلوة 🎁';
      }
    }
    return '';
  };

  const nextStep = () => {
    const err = validateStep(step);
    if (err) {
      setError(err);
      return;
    }
    const next = Math.min(3, step + 1);
    setLocalStep(next);
    if (pushNav) pushNav({ registerStep: next });
  };

  const prevStep = () => {
    setError('');
    const prev = Math.max(0, step - 1);
    setLocalStep(prev);
    if (popNavOrReplace) {
      popNavOrReplace((s) => s.registerStep === step && step > 0, { registerStep: prev });
    }
  };

  const handleRegister = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const data = await apiRequest('/auth/register', {
        method: 'POST',
        body: form,
      });
      setToken(data.token);
      onSuccess(data.user);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleLogin = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const data = await apiRequest('/auth/login', {
        method: 'POST',
        body: { phone: loginPhone, password: loginPassword },
      });
      setToken(data.token);
      onSuccess(data.user);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div style={{ maxWidth: 680, margin: '0 auto' }}>
      <div className="hero-banner">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 14 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 14, flex: 1, minWidth: 240 }}>
            <img
              src="/logo.jpg"
              alt="اجتماع شباب كنيسة مارمينا"
              style={{
                width: 68,
                height: 68,
                borderRadius: 16,
                background: '#fff',
                padding: 3,
                border: '2px solid #e5a93c',
                objectFit: 'contain',
                flexShrink: 0,
              }}
            />
            <div>
              <h1>🎄 Secret Santa — شباب شبين الكوم</h1>
              <p>
                اجتماع شباب كنيسة مارمينا — سجّل حسابك واكتب قائمة أمنياتك، واستنى موافقة الأدمن عشان تدخل السيركل وتفاجئ صاحبك بأحلى هدية!
              </p>
            </div>
          </div>
        </div>
      </div>

      {!registrationOpen ? (
        <div className="alert alert-info" style={{ marginBottom: 16 }}>
          🔒 <strong>التسجيل للمشاركين الجدد مغلق حالياً.</strong>
          <div style={{ marginTop: 4, fontSize: '0.88rem' }}>
            إذا كان لديك حساب مسجّل بالفعل يمكنك تسجيل الدخول من الأسفل لمتابعة حسابك والشات.
          </div>
        </div>
      ) : (
        <div style={{ display: 'flex', gap: 10, marginBottom: 16 }}>
          <button
            type="button"
            className={`btn ${authMode === 'register' ? 'btn-gold' : 'btn-outline'}`}
            style={{ flex: 1 }}
            onClick={() => {
              setError('');
              setAuthMode('register');
            }}
          >
            <UserPlus size={18} />
            تسجيل مشارك جديد
          </button>
          <button
            type="button"
            className={`btn ${authMode === 'login' ? 'btn-gold' : 'btn-outline'}`}
            style={{ flex: 1 }}
            onClick={() => {
              setError('');
              setAuthMode('login');
            }}
          >
            <LogIn size={18} />
            تسجيل الدخول (عندي حساب)
          </button>
        </div>
      )}

      {authMode === 'login' ? (
        <div className="card">
          <h2 style={{ marginTop: 0, marginBottom: 16 }}>تسجيل الدخول لحسابك</h2>
          {error && <div className="alert alert-error">{error}</div>}
          <form onSubmit={handleLogin}>
            <div className="form-group">
              <label className="form-label">رقم التليفون</label>
              <input
                type="tel"
                className="form-control"
                placeholder="01xxxxxxxxx"
                value={loginPhone}
                onChange={(e) => setLoginPhone(e.target.value)}
                required
              />
            </div>
            <div className="form-group">
              <label className="form-label">كلمة المرور</label>
              <input
                type="password"
                className="form-control"
                placeholder="••••••"
                value={loginPassword}
                onChange={(e) => setLoginPassword(e.target.value)}
                required
              />
            </div>
            <button type="submit" className="btn btn-primary" style={{ width: '100%' }} disabled={loading}>
              {loading ? 'جاري الدخول...' : 'دخول إلى حسابي'}
            </button>
          </form>
        </div>
      ) : (
        <div className="card">
          <div className="stepper">
            {STEPS.map((label, idx) => (
              <div
                key={label}
                className={`step-item ${idx === step ? 'active' : idx < step ? 'done' : ''}`}
              >
                <div className="step-dot">{idx < step ? '✓' : idx + 1}</div>
                <div className="step-label">{label}</div>
              </div>
            ))}
          </div>

          {error && <div className="alert alert-error">{error}</div>}

          <form onSubmit={handleRegister}>
            {step === 0 && (
              <div>
                <div className="form-group">
                  <label className="form-label">الاسم بالكامل</label>
                  <input
                    type="text"
                    className="form-control"
                    placeholder="اكتب اسمك اللي أصحابك يعرفوك بيه"
                    value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                  />
                </div>
                <div className="form-group">
                  <label className="form-label">رقم التليفون (مصر)</label>
                  <input
                    type="tel"
                    className="form-control"
                    placeholder="010xxxxxxxx"
                    value={form.phone}
                    onChange={(e) => setForm({ ...form, phone: e.target.value })}
                  />
                </div>
                <div className="form-group">
                  <label className="form-label">كلمة المرور (علشان تفتح حسابك وتتابع الشات)</label>
                  <input
                    type="password"
                    className="form-control"
                    placeholder="4 أحرف أو أرقام على الأقل"
                    value={form.password}
                    onChange={(e) => setForm({ ...form, password: e.target.value })}
                  />
                </div>
              </div>
            )}

            {step === 1 && (
              <div>
                <div className="form-group">
                  <label className="form-label">النوع</label>
                  <div className="grid-2">
                    {[
                      { val: 'male', label: 'ذكر 👨' },
                      { val: 'female', label: 'أنثى 👩' },
                    ].map((opt) => (
                      <button
                        type="button"
                        key={opt.val}
                        className={`btn ${form.gender === opt.val ? 'btn-emerald' : 'btn-outline'}`}
                        onClick={() => setForm({ ...form, gender: opt.val })}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="form-group">
                  <label className="form-label">تاريخ الميلاد</label>
                  <input
                    type="date"
                    className="form-control"
                    value={form.birth_date}
                    onChange={(e) => setForm({ ...form, birth_date: e.target.value })}
                  />
                </div>
              </div>
            )}

            {step === 2 && (
              <WishlistEditor
                value={form.wishlist}
                onChange={(wishlist) => setForm({ ...form, wishlist })}
              />
            )}

            {step === 3 && (
              <div className="card-soft">
                <h3 style={{ marginTop: 0, display: 'flex', alignItems: 'center', gap: 8 }}>
                  <Gift size={20} color="#c81e32" />
                  مراجعة بيانات التسجيل
                </h3>
                <p><strong>الاسم:</strong> {form.name}</p>
                <p><strong>رقم التليفون:</strong> {form.phone}</p>
                <p><strong>النوع:</strong> {formatGender(form.gender)}</p>
                <p><strong>تاريخ الميلاد:</strong> {form.birth_date}</p>
                <div>
                  <strong>قائمة الأمنيات:</strong>
                  <div className="chip-list" style={{ marginTop: 8 }}>
                    {form.wishlist.items.map((item, i) => (
                      <span key={i} className="chip selected">{item}</span>
                    ))}
                  </div>
                  {form.wishlist.notes && (
                    <p style={{ marginTop: 8, color: 'var(--text-muted)' }}>
                      ملاحظات: {form.wishlist.notes}
                    </p>
                  )}
                </div>
                <div className="alert alert-info" style={{ marginTop: 14, marginBottom: 0 }}>
                  بعد التسجيل هيفضل حسابك في قائمة الانتظار لحد ما الأدمن يوافق عليه ✨
                </div>
              </div>
            )}

            <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 22, gap: 10 }}>
              {step > 0 ? (
                <button type="button" className="btn btn-outline" onClick={prevStep}>
                  <ArrowRight size={18} />
                  السابق
                </button>
              ) : (
                <div />
              )}

              {step < 3 ? (
                <button type="button" className="btn btn-primary" onClick={nextStep}>
                  التالي
                  <ArrowLeft size={18} />
                </button>
              ) : (
                <button type="submit" className="btn btn-emerald" disabled={loading}>
                  <CheckCircle2 size={18} />
                  {loading ? 'جاري التسجيل...' : 'تأكيد التسجيل'}
                </button>
              )}
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
