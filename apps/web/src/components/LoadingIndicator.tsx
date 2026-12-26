import { MediaTransferIndicator } from './MediaTransferIndicator';

export function LoadingIndicator({
  label,
  className = '',
}: {
  label?: string;
  className?: string;
}) {
  return (
    <div className={`loading-indicator ${className}`.trim()} role="status">
      <MediaTransferIndicator />
      {label && <span>{label}</span>}
    </div>
  );
}
