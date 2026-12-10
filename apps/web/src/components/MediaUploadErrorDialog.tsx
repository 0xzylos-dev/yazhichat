import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';

export function MediaUploadErrorDialog({
  message,
  onChooseAnother,
  onClose,
}: {
  message: string;
  onChooseAnother: () => void;
  onClose: () => void;
}) {
  const chooseButtonRef = useRef<HTMLButtonElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!message) return;
    chooseButtonRef.current?.focus();
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onCloseRef.current();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [message]);

  if (!message) return null;

  return createPortal(
    <div className="media-upload-error-backdrop">
      <section
        className="media-upload-error-dialog"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="media-upload-error-title"
        aria-describedby="media-upload-error-message"
      >
        <h2 id="media-upload-error-title">File can’t be attached</h2>
        <p id="media-upload-error-message">{message}</p>
        <p className="media-upload-error-limit">
          Maximum size: 5 MB per photo, audio, or video file.
        </p>
        <div className="media-upload-error-actions">
          <button
            ref={chooseButtonRef}
            type="button"
            className="btn-primary"
            onClick={onChooseAnother}
          >
            Choose another file
          </button>
          <button type="button" className="btn-secondary" onClick={onClose}>
            Close
          </button>
        </div>
      </section>
    </div>,
    document.body,
  );
}
