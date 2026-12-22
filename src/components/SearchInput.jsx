import React from 'react';
import { Search, X } from 'lucide-react';

/** Reusable RTL search input with a clear button. */
export default function SearchInput({ value, onChange, placeholder, style }) {
  return (
    <div style={{ position: 'relative', minWidth: 220, ...style }}>
      <Search
        size={16}
        style={{
          position: 'absolute',
          right: 12,
          top: '50%',
          transform: 'translateY(-50%)',
          color: 'var(--text-muted)',
          pointerEvents: 'none',
        }}
      />
      <input
        type="text"
        className="form-control"
        style={{ paddingRight: 36, paddingLeft: value ? 32 : 12 }}
        placeholder={placeholder}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
      {value && (
        <button
          type="button"
          onClick={() => onChange('')}
          aria-label="مسح البحث"
          style={{
            position: 'absolute',
            left: 8,
            top: '50%',
            transform: 'translateY(-50%)',
            background: 'none',
            border: 'none',
            cursor: 'pointer',
            color: 'var(--text-muted)',
            display: 'inline-flex',
            padding: 2,
          }}
        >
          <X size={15} />
        </button>
      )}
    </div>
  );
}
