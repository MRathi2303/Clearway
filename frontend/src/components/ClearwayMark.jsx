/**
 * Geometric Strata Scan brand mark for Clearway.
 */
export default function ClearwayMark({ size = 24, variant = 'light', className = '' }) {
  const barFill = variant === 'dark' ? '#f7f9f8' : variant === 'mono' ? 'currentColor' : '#06525c';
  const dotFill = variant === 'dark' ? '#84cc16' : variant === 'mono' ? 'currentColor' : '#15803d';

  return (
    <svg
      width={size}
      height={size}
      viewBox="4 4 24 24"
      fill="none"
      aria-hidden="true"
      className={className || undefined}
    >
      <rect x="4" y="4.5" width="13.5" height="5.2" rx="2.6" fill={barFill} />
      <circle cx="24.8" cy="7.1" r="3.2" fill={dotFill} />
      <rect x="9" y="13.4" width="19" height="5.2" rx="2.6" fill={barFill} />
      <rect x="4" y="22.3" width="19" height="5.2" rx="2.6" fill={barFill} />
    </svg>
  );
}
