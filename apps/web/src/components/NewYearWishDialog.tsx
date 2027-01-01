import { useEffect } from 'react';
import { X } from 'lucide-react';

export function isNewYearWishWindow(date: Date = new Date()): boolean {
  const month = date.getMonth(); // 0 = January
  const day = date.getDate();
  return month === 0 && day >= 1 && day <= 3;
}

export function getNewYearWishStorageKey(
  userId: string,
  date: Date = new Date(),
): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `yazhichat_new_year_wish_${userId}_${y}-${m}-${d}`;
}

export function shouldShowNewYearWish(userId: string): boolean {
  if (!userId || !isNewYearWishWindow()) return false;
  try {
    return !window.localStorage.getItem(getNewYearWishStorageKey(userId));
  } catch {
    return false;
  }
}

export function markNewYearWishShown(userId: string): void {
  if (!userId) return;
  try {
    window.localStorage.setItem(getNewYearWishStorageKey(userId), '1');
  } catch {
    // Ignore storage errors
  }
}

export function NewYearWishDialog({ onClose }: { onClose: () => void }) {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Happy New Year"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 10050,
        display: 'grid',
        placeItems: 'center',
        padding: '16px',
        background: 'rgba(0, 0, 0, 0.72)',
      }}
    >
      <div
        style={{
          position: 'relative',
          maxWidth: 'min(92vw, 480px)',
          maxHeight: '88vh',
          borderRadius: '20px',
          overflow: 'hidden',
          background: '#111418',
          boxShadow: '0 24px 64px rgba(0, 0, 0, 0.55)',
        }}
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Close New Year wish"
          style={{
            position: 'absolute',
            top: '10px',
            right: '10px',
            zIndex: 2,
            display: 'grid',
            placeItems: 'center',
            width: '34px',
            height: '34px',
            borderRadius: '999px',
            border: '1px solid rgba(255, 255, 255, 0.2)',
            background: 'rgba(0, 0, 0, 0.55)',
            color: '#fff',
            cursor: 'pointer',
          }}
        >
          <X size={18} />
        </button>
        <img
          src="/illustration/new_year_poster.png"
          alt="Happy New Year"
          style={{
            display: 'block',
            width: '100%',
            height: 'auto',
            maxHeight: '88vh',
            objectFit: 'contain',
          }}
        />
      </div>
    </div>
  );
}
