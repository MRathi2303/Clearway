export function formatDuration(mins) {
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return h > 0 ? `${h} hr ${m} min` : `${m} min`;
}

export function formatIst(iso) {
  if (!iso) return '—';
  return (
    new Intl.DateTimeFormat('en-IN', {
      timeZone: 'Asia/Kolkata',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(new Date(iso)) + ' IST'
  );
}

export function formatVisibility(meters) {
  if (typeof meters !== 'number' || !Number.isFinite(meters)) return 'Unavailable';
  return meters >= 1000 ? `${(meters / 1000).toFixed(1)} km` : `${meters} m`;
}

export function formatRange(values, fmt, suffix = '') {
  const valid = values.filter((v) => typeof v === 'number' && Number.isFinite(v));
  if (valid.length === 0) return '—';
  const min = Math.min(...valid);
  const max = Math.max(...valid);
  if (min === max) return `${fmt(min)}${suffix}`;
  return suffix ? `${fmt(min)}–${fmt(max)}${suffix}` : `${fmt(min)} – ${fmt(max)}`;
}
