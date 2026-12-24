import { useState, useEffect, useRef } from 'react';
import api from '../api/axios';

const makeSessionToken = () =>
  typeof crypto !== 'undefined' && crypto.randomUUID
    ? crypto.randomUUID()
    : `maps-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;

/**
 * Location input backed by the server-side Geoapify proxy (/api/maps/autocomplete).
 * Falls back gracefully to plain manual text entry when location APIs are unavailable.
 */
export default function LocationAutocomplete({
  id,
  label,
  value = '',
  onChange,
  onSelectPlace,
  placeholder,
  rightAction = null,
}) {
  const [suggestions, setSuggestions] = useState([]);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [mapsNotice, setMapsNotice] = useState('');
  const wrapperRef = useRef(null);
  const sessionTokenRef = useRef(makeSessionToken());
  const skipNextFetchRef = useRef(false);

  // Close dropdown on outside click
  useEffect(() => {
    const onClickOutside = (e) => {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onClickOutside);
    return () => document.removeEventListener('mousedown', onClickOutside);
  }, []);

  useEffect(() => {
    if (skipNextFetchRef.current) {
      skipNextFetchRef.current = false;
      return undefined;
    }
    const q = (value || '').trim();
    if (q.length < 3) {
      setSuggestions([]);
      setOpen(false);
      setMapsNotice('');
      return undefined;
    }

    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setLoading(true);
      try {
        const { data } = await api.get('/maps/autocomplete', {
          params: { input: q, sessionToken: sessionTokenRef.current },
          signal: controller.signal,
        });
        const list = Array.isArray(data?.suggestions) ? data.suggestions : [];
        setSuggestions(list);
        setActiveIndex(-1);
        setMapsNotice('');
        setOpen(list.length > 0);
      } catch (err) {
        if (err.code === 'ERR_CANCELED') return;
        setSuggestions([]);
        setOpen(false);
        if (err.response?.data?.code === 'MAPS_API_DISABLED' || err.response?.data?.code === 'MAPS_NOT_CONFIGURED') {
          setMapsNotice(err.response.data.message);
        }
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }, 300);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [value]);

  const handleSelect = (item) => {
    skipNextFetchRef.current = true;
    onChange(item.label);
    onSelectPlace?.(item);
    setSuggestions([]);
    setOpen(false);
    setActiveIndex(-1);
    sessionTokenRef.current = makeSessionToken();
  };

  const handleKeyDown = (e) => {
    if (!open || suggestions.length === 0) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((i) => Math.min(i + 1, suggestions.length - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((i) => Math.max(i - 1, 0));
    } else if (e.key === 'Enter' && activeIndex >= 0) {
      e.preventDefault();
      handleSelect(suggestions[activeIndex]);
    } else if (e.key === 'Escape') {
      setOpen(false);
    }
  };

  return (
    <div ref={wrapperRef} style={{ position: 'relative' }}>
      <div className="d-flex justify-content-between align-items-center mb-1">
        <label htmlFor={id} className="form-label mb-0">
          {label}
        </label>
        {rightAction}
      </div>

      <div className="position-relative">
        <input
          id={id}
          type="text"
          className="form-control"
          autoComplete="off"
          placeholder={placeholder}
          value={value}
          onChange={(e) => {
            onChange(e.target.value);
            onSelectPlace?.(null);
          }}
          onFocus={() => {
            if (suggestions.length > 0) setOpen(true);
          }}
          onKeyDown={handleKeyDown}
          role="combobox"
          aria-expanded={open}
          aria-autocomplete="list"
          aria-controls={`${id}-listbox`}
        />
        {loading && (
          <span
            className="spinner-border spinner-border-sm text-secondary position-absolute"
            style={{ right: 12, top: '50%', transform: 'translateY(-50%)' }}
            aria-hidden
          />
        )}
      </div>

      {open && suggestions.length > 0 && (
        <ul
          id={`${id}-listbox`}
          role="listbox"
          className="list-group shadow-sm position-absolute w-100"
          style={{ zIndex: 1050, maxHeight: 240, overflowY: 'auto', top: '100%', marginTop: 2 }}
        >
          {suggestions.map((item, idx) => (
            <li key={item.placeId || item.label + idx} role="option" aria-selected={idx === activeIndex}>
              <button
                type="button"
                className={`list-group-item list-group-item-action text-start py-2 px-3 ${idx === activeIndex ? 'active' : ''}`}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => handleSelect(item)}
              >
                <div className="small fw-semibold">{item.mainText}</div>
                {item.secondaryText && (
                  <div className={idx === activeIndex ? 'small opacity-75' : 'small text-muted'}>
                    {item.secondaryText}
                  </div>
                )}
              </button>
            </li>
          ))}
        </ul>
      )}

      {mapsNotice && (
        <div className="form-text text-warning" style={{ fontSize: '.72rem' }}>
          {mapsNotice} (Manual entry still works.)
        </div>
      )}
    </div>
  );
}
