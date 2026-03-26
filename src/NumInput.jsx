import { useState, useEffect } from 'react';

/**
 * Number input that allows empty intermediate state while typing.
 * Only enforces min/max on blur or Enter.
 */
export default function NumInput({ value, onChange, min = 0, max = Infinity, step, className, placeholder, ...rest }) {
  const [raw, setRaw] = useState(String(value));

  useEffect(() => {
    setRaw(String(value));
  }, [value]);

  const commit = () => {
    const n = parseFloat(raw);
    if (isNaN(n) || raw === '') {
      const clamped = Math.max(min, 0);
      onChange(clamped);
      setRaw(String(clamped));
    } else {
      const clamped = Math.min(max, Math.max(min, n));
      onChange(clamped);
      setRaw(String(clamped));
    }
  };

  return (
    <input
      type="number"
      step={step}
      min={min}
      max={max}
      className={className}
      placeholder={placeholder}
      value={raw}
      onChange={e => setRaw(e.target.value)}
      onBlur={commit}
      onKeyDown={e => { if (e.key === 'Enter') commit(); }}
      {...rest}
    />
  );
}
