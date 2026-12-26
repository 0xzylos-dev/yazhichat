import { MediaTransferIndicator } from './MediaTransferIndicator';

export function LoadingIndicator({
  label,
  ariaLabel,
  className = '',
}: {
  label?: string;
  ariaLabel?: string;
  className?: string;
}) {
  return (
    <div
      className={`loading-indicator ${className}`.trim()}
      role="status"
      aria-label={label ? undefined : ariaLabel || 'Loading'}
    >
      <MediaTransferIndicator />
      {label && <span>{label}</span>}
    </div>
  );
}
