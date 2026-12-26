import { X } from 'lucide-react';

export function MediaTransferIndicator({
  cancellable = false,
}: {
  cancellable?: boolean;
}) {
  return (
    <span
      className={`media-transfer-indicator${cancellable ? ' is-cancellable' : ''}`}
      aria-hidden="true"
    >
      <span className="media-transfer-spinner">
        <span />
        <span />
        <span />
      </span>
      {cancellable && <X className="media-transfer-cancel-mark" size={9} />}
    </span>
  );
}
