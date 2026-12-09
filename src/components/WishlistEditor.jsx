import React, { useState } from 'react';
import { Plus, X, Sparkles } from 'lucide-react';

const SUGGESTED_WISHES = [
  'قهوة مختصة / مج حراري',
  'كتاب أو رواية',
  'سماعة بلوتوث',
  'شمعة معطرة',
  'برفان',
  'بلوفر / شال شتوي',
  'إكسسوار بسيط',
  'شوكولاتة / حلويات',
  'مفكرة / Planner 2027',
];

export default function WishlistEditor({ value, onChange }) {
  const [draftItem, setDraftItem] = useState('');
  const items = Array.isArray(value?.items) ? value.items : [];
  const notes = value?.notes || '';

  const addItem = (text) => {
    const clean = text.trim();
    if (!clean) return;
    if (items.includes(clean)) {
      setDraftItem('');
      return;
    }
    onChange({ items: [...items, clean], notes });
    setDraftItem('');
  };

  const removeItem = (idx) => {
    onChange({ items: items.filter((_, i) => i !== idx), notes });
  };

  const toggleSuggested = (suggestion) => {
    if (items.includes(suggestion)) {
      onChange({ items: items.filter((it) => it !== suggestion), notes });
    } else {
      onChange({ items: [...items, suggestion], notes });
    }
  };

  return (
    <div>
      <div className="form-group">
        <label className="form-label">أفكار سريعة (اضغط للإضافة أو الإزالة)</label>
        <div className="chip-list">
          {SUGGESTED_WISHES.map((s) => (
            <button
              type="button"
              key={s}
              className={`chip ${items.includes(s) ? 'selected' : ''}`}
              onClick={() => toggleSuggested(s)}
            >
              <Sparkles size={14} />
              {s}
            </button>
          ))}
        </div>
      </div>

      <div className="form-group">
        <label className="form-label">أضف أمنية خاصة بك</label>
        <div style={{ display: 'flex', gap: 8 }}>
          <input
            type="text"
            className="form-control"
            placeholder="مثال: كورة، تيشيرت أبيض مقاس L، جراب موبايل..."
            value={draftItem}
            onChange={(e) => setDraftItem(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                addItem(draftItem);
              }
            }}
          />
          <button
            type="button"
            className="btn btn-emerald"
            onClick={() => addItem(draftItem)}
          >
            <Plus size={18} />
            إضافة
          </button>
        </div>
      </div>

      {items.length > 0 && (
        <div className="form-group">
          <label className="form-label">قائمتك الحالية ({items.length})</label>
          <div className="chip-list">
            {items.map((it, idx) => (
              <span key={idx} className="chip selected" style={{ cursor: 'default' }}>
                {it}
                <button
                  type="button"
                  onClick={() => removeItem(idx)}
                  aria-label="حذف"
                  style={{
                    background: 'none',
                    border: 'none',
                    padding: 0,
                    cursor: 'pointer',
                    color: 'inherit',
                    display: 'inline-flex',
                  }}
                >
                  <X size={14} />
                </button>
              </span>
            ))}
          </div>
        </div>
      )}

      <div className="form-group" style={{ marginBottom: 0 }}>
        <label className="form-label">ملاحظات للسيكرت سانتا (المقاس، الألوان المفضلة، أي تفاصيل)</label>
        <textarea
          rows={3}
          className="form-control"
          placeholder="مثال: بحب اللون الأسود والأخضر، مقاسي L، ومش بحب العطور القوية..."
          value={notes}
          onChange={(e) => onChange({ items, notes: e.target.value })}
        />
      </div>
    </div>
  );
}
