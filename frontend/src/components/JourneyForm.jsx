import { useEffect, useState } from 'react';
import { fetchSuggestions } from '../api.js';

function formatLocalInput(date = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function readBrowserLocation() {
  return new Promise((resolve, reject) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      reject(new Error('Browser location is unavailable on this device.'));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        resolve({
          lat: Number(pos.coords.latitude.toFixed(6)),
          lon: Number(pos.coords.longitude.toFixed(6)),
        });
      },
      (err) => {
        if (err?.code === 1) {
          reject(new Error('Location permission denied. Allow access or type a place.'));
        } else if (err?.code === 3) {
          reject(new Error('Location request timed out. Try again or type a place.'));
        } else {
          reject(new Error('Could not read current location. Type a place instead.'));
        }
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 },
    );
  });
}

function CrosshairIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <circle cx="8" cy="8" r="4.2" stroke="currentColor" strokeWidth="1.5" />
      <circle cx="8" cy="8" r="1.4" fill="currentColor" />
      <path d="M8 1.5v2M8 12.5v2M1.5 8h2M12.5 8h2" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}

function PlaceInput({
  id,
  label,
  placeholder,
  selected,
  onSelect,
  dotKind,
  allowCurrentLocation = false,
}) {
  const [text, setText] = useState(selected?.label ?? '');
  const [items, setItems] = useState([]);
  const [open, setOpen] = useState(false);
  const [highlightedIdx, setHighlightedIdx] = useState(-1);
  const [searchErr, setSearchErr] = useState('');
  const [locating, setLocating] = useState(false);
  const [locateErr, setLocateErr] = useState('');

  useEffect(() => {
    setText(selected?.label ?? '');
    if (selected) setLocateErr('');
  }, [selected]);

  useEffect(() => {
    const trimmed = text.trim();
    if (selected && trimmed === selected.label) {
      setItems([]);
      return;
    }
    if (trimmed.length < 3) {
      setItems([]);
      setSearchErr('');
      return;
    }

    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        setSearchErr('');
        const res = await fetchSuggestions(trimmed, controller.signal);
        setItems(res.suggestions ?? []);
        setOpen(true);
      } catch (err) {
        if (err.name !== 'AbortError') {
          setSearchErr(err.message);
          setItems([]);
        }
      }
    }, 320);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [text, selected]);

  function handleTextChange(val) {
    setText(val);
    setLocateErr('');
    setHighlightedIdx(-1);
    if (selected) onSelect(null);
  }

  function handleClear() {
    setText('');
    setItems([]);
    setOpen(false);
    setHighlightedIdx(-1);
    setLocateErr('');
    setSearchErr('');
    if (selected) onSelect(null);
  }

  function handlePick(item) {
    setText(item.label);
    setItems([]);
    setOpen(false);
    setHighlightedIdx(-1);
    setLocateErr('');
    onSelect(item);
  }

  async function handleUseCurrentLocation() {
    if (locating) return;
    setLocating(true);
    setLocateErr('');
    setSearchErr('');
    setOpen(false);
    try {
      const coords = await readBrowserLocation();
      const point = {
        label: 'My current location',
        address: `${coords.lat.toFixed(4)}, ${coords.lon.toFixed(4)}`,
        eLoc: null,
        lat: coords.lat,
        lon: coords.lon,
        isCurrentLocation: true,
      };
      setItems([]);
      setText(point.label);
      onSelect(point);
    } catch (err) {
      setLocateErr(err.message);
    } finally {
      setLocating(false);
    }
  }

  const showMenu = open && (items.length > 0 || (allowCurrentLocation && !locating));
  const listboxId = `${id}-listbox`;

  function handleInputKeyDown(e) {
    if (e.key === 'Escape') {
      setOpen(false);
      setHighlightedIdx(-1);
      return;
    }
    if (!showMenu || items.length === 0) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setHighlightedIdx((prev) => (prev + 1) % items.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHighlightedIdx((prev) => (prev <= 0 ? items.length - 1 : prev - 1));
    } else if (e.key === 'Enter' && highlightedIdx >= 0 && items[highlightedIdx]) {
      e.preventDefault();
      handlePick(items[highlightedIdx]);
    }
  }

  return (
    <div
      className="field-group"
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) {
          setOpen(false);
        }
      }}
    >
      <label className="sr-only" htmlFor={id}>
        {label}
      </label>
      <div className={`input-row ${selected ? 'is-selected' : ''}`}>
        <span className="input-icon" aria-hidden="true">
          {dotKind === 'origin' ? (
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
              <circle cx="8" cy="8" r="4.5" stroke="currentColor" strokeWidth="1.5" />
            </svg>
          ) : (
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
              <path
                d="M8 14s4.5-4.1 4.5-7.5a4.5 4.5 0 1 0-9 0C3.5 9.9 8 14 8 14Z"
                stroke="currentColor"
                strokeWidth="1.5"
              />
              <circle cx="8" cy="6.5" r="1.5" fill="currentColor" />
            </svg>
          )}
        </span>
        <input
          id={id}
          type="text"
          role="combobox"
          value={locating ? 'Locating...' : text}
          placeholder={placeholder}
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="words"
          enterKeyHint="search"
          aria-expanded={showMenu}
          aria-controls={showMenu ? listboxId : undefined}
          aria-autocomplete="list"
          onChange={(e) => handleTextChange(e.target.value)}
          onFocus={() => (allowCurrentLocation || items.length > 0) && setOpen(true)}
          onKeyDown={handleInputKeyDown}
        />
        {selected && (
          <span className="selected-tick" title={selected.address || 'Selected location'}>
            {selected.isCurrentLocation ? 'GPS' : 'Selected'}
          </span>
        )}
        {!locating && text && (
          <button
            type="button"
            className="clear-input-btn"
            onClick={handleClear}
            title={`Clear ${label.toLowerCase()}`}
            aria-label={`Clear ${label.toLowerCase()}`}
          >
            <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
              <path d="M4.5 4.5l7 7M11.5 4.5l-7 7" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
            </svg>
          </button>
        )}
        {allowCurrentLocation && (
          <button
            type="button"
            className="locate-btn"
            onClick={handleUseCurrentLocation}
            disabled={locating}
            title="Use my current location"
            aria-label="Use my current location"
          >
            <CrosshairIcon />
          </button>
        )}
      </div>
      {(locateErr || searchErr) && <span className="field-error">{locateErr || searchErr}</span>}
      {showMenu && (
        <ul id={listboxId} className="suggestions" role="listbox">
          {allowCurrentLocation && (
            <li role="option" aria-selected={false} className={items.length > 0 ? 'suggestion-divider' : undefined}>
              <button
                type="button"
                className="locate-suggestion"
                onMouseDown={(e) => e.preventDefault()}
                onClick={handleUseCurrentLocation}
              >
                <span className="locate-suggestion-row">
                  <CrosshairIcon />
                  <strong>My current location</strong>
                </span>
                <span>Use browser GPS coordinates</span>
              </button>
            </li>
          )}
          {items.map((item, idx) => (
            <li key={`${item.eLoc ?? idx}-${item.label}`} role="option" aria-selected={idx === highlightedIdx}>
              <button
                type="button"
                className={idx === highlightedIdx ? 'is-highlighted' : undefined}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => handlePick(item)}
              >
                <strong>{item.label}</strong>
                {item.address && <span>{item.address}</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export default function JourneyForm({
  onAnalyze,
  loading,
  presetJourney,
}) {
  const [origin, setOrigin] = useState(presetJourney?.origin ?? null);
  const [destination, setDestination] = useState(presetJourney?.destination ?? null);
  const [showSchedule, setShowSchedule] = useState(false);
  const [departureLocal, setDepartureLocal] = useState('');

  useEffect(() => {
    if (!presetJourney) return;
    setOrigin(presetJourney.origin ?? null);
    setDestination(presetJourney.destination ?? null);
    if (presetJourney.departureAt) {
      const parsed = new Date(presetJourney.departureAt);
      if (!Number.isNaN(parsed.getTime())) {
        setShowSchedule(true);
        setDepartureLocal(formatLocalInput(parsed));
        return;
      }
    }
    setShowSchedule(false);
    setDepartureLocal('');
  }, [presetJourney]);

  function handleSwap(event) {
    const btn = event.currentTarget;
    const turns = Number(btn.dataset.turns || 0) + 1;
    btn.dataset.turns = String(turns);
    const icon = btn.querySelector('svg');
    if (icon) icon.style.transform = `rotate(${turns * 180}deg)`;
    setOrigin(destination);
    setDestination(origin);
  }

  function handleToggleSchedule() {
    if (showSchedule) {
      setShowSchedule(false);
      setDepartureLocal('');
    } else {
      setShowSchedule(true);
      setDepartureLocal((prev) => prev || formatLocalInput());
    }
  }

  function handleSubmit(e) {
    e.preventDefault();
    if (!origin || !destination) return;
    const departureAt = departureLocal ? new Date(departureLocal).toISOString() : '';
    onAnalyze({ origin, destination, departureAt });
  }

  const canSubmit = Boolean(origin && destination && !loading);

  return (
    <form className="journey-form" onSubmit={handleSubmit}>
      <div className="route-inputs-wrap">
        <div className="route-inputs-col">
          <PlaceInput
            id="origin-input"
            label="Origin"
            placeholder="Starting point"
            dotKind="origin"
            selected={origin}
            onSelect={setOrigin}
            allowCurrentLocation
          />
          <PlaceInput
            id="dest-input"
            label="Destination"
            placeholder="Destination"
            dotKind="dest"
            selected={destination}
            onSelect={setDestination}
          />
        </div>
        <button
          type="button"
          className="swap-btn"
          onClick={handleSwap}
          title="Swap origin and destination"
          aria-label="Swap origin and destination"
        >
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
            <path
              d="M5 3v10M5 3L3 5M5 3l2 2M11 13V3M11 13l-2-2M11 13l2-2"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </button>
      </div>

      <div className="departure-row">
        <div className="departure-label">
          <svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true">
            <circle cx="8" cy="8" r="6" stroke="currentColor" strokeWidth="1.5" />
            <path d="M8 4.8V8l2.2 1.4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
          </svg>
          <span>{departureLocal ? 'Scheduled departure' : 'Leave now (real-time)'}</span>
        </div>
        <button type="button" className="text-link-btn" onClick={handleToggleSchedule}>
          {showSchedule ? 'Use now' : 'Set time'}
        </button>
      </div>

      {showSchedule && (
        <div className="schedule-row">
          <label className="sr-only" htmlFor="departure-input">
            Planned departure (optional)
          </label>
          <input
            id="departure-input"
            type="datetime-local"
            value={departureLocal}
            onChange={(e) => setDepartureLocal(e.target.value)}
          />
        </div>
      )}

      <button className="primary-btn" type="submit" disabled={!canSubmit}>
        {loading ? 'Finding route...' : 'Find route'}
      </button>
    </form>
  );
}
