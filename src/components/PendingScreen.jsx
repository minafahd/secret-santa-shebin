import React, { useState } from 'react';
import { Clock, RefreshCw, XCircle, Save } from 'lucide-react';
import { apiRequest } from '../api';
import WishlistEditor from './WishlistEditor';

export default function PendingScreen({ user, onRefreshUser }) {
  const [wishlist, setWishlist] = useState(user.wishlist || { items: [], notes: '' });
  const [saving, setSaving] = useState(false);
  const [checking, setChecking] = useState(false);
  const [notice, setNotice] = useState('');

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

  if (user.status === 'rejected') {
    return (
      <div className="card" style={{ maxWidth: 600, margin: '20px auto', textAlign: 'center' }}>
        <XCircle size={54} color="#c81e32" style={{ marginBottom: 10 }} />
        <h2>تم رفض طلب الانضمام</h2>
        <p style={{ color: 'var(--text-muted)' }}>
          للأسف لم يتم قبول طلبك للمشاركة في لعبة Secret Santa شباب شبين الكوم حالياً. تقدر تتواصل مع أحد الأدمن لو في أي استفسار.
        </p>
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
