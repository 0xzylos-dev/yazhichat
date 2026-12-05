import {
  useLayoutEffect,
  useRef,
  type PointerEvent,
  type ReactNode,
} from 'react';
import { Moon, Sparkles, Sticker } from 'lucide-react';
import giphyPoweredBy from '../assets/giphy-powered-by.png';
import { GIPHY_STICKER_PACK } from '../lib/stickerDraft';

export function StickerPackTabs({
  packs,
  selectedPack,
  onSelect,
}: {
  packs: string[];
  selectedPack: string;
  onSelect: (pack: string) => void;
}) {
  const tabsRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const tabs = tabsRef.current;
    const panel = tabs?.closest<HTMLElement>('.giphy-stickers-popover');
    const composer =
      panel?.parentElement?.querySelector<HTMLElement>('.composer-box');
    const header = document.querySelector<HTMLElement>('.workspace-topbar');
    if (!panel || !composer || !header) return;

    const fitBetweenHeaderAndComposer = () => {
      const availableHeight =
        composer.getBoundingClientRect().top -
        header.getBoundingClientRect().bottom -
        14;
      panel.style.setProperty(
        '--sticker-panel-height',
        `${Math.max(120, availableHeight)}px`,
      );
    };

    const resizeObserver = new ResizeObserver(fitBetweenHeaderAndComposer);
    resizeObserver.observe(composer);
    resizeObserver.observe(header);
    window.addEventListener('resize', fitBetweenHeaderAndComposer);
    fitBetweenHeaderAndComposer();

    return () => {
      resizeObserver.disconnect();
      window.removeEventListener('resize', fitBetweenHeaderAndComposer);
      panel.style.removeProperty('--sticker-panel-height');
    };
  }, []);

  if (packs.length === 0) return null;

  return (
    <div
      className="sticker-pack-tabs"
      role="group"
      aria-label="Sticker packs"
      ref={tabsRef}
    >
      {packs.map((pack) => (
        <button
          key={pack}
          type="button"
          className={`sticker-pack-tab ${pack === selectedPack ? 'active' : ''}`}
          aria-pressed={pack === selectedPack}
          aria-label={pack}
          title={pack}
          onClick={() => onSelect(pack)}
        >
          {pack === GIPHY_STICKER_PACK ? (
            <img
              className="sticker-pack-tab-giphy-icon"
              src={giphyPoweredBy}
              alt=""
              aria-hidden="true"
            />
          ) : pack === 'Nocturne' ? (
            <Moon className="sticker-pack-tab-icon" aria-hidden="true" />
          ) : pack === 'Sticker Pack 2' ? (
            <Sparkles className="sticker-pack-tab-icon" aria-hidden="true" />
          ) : (
            <Sticker className="sticker-pack-tab-icon" aria-hidden="true" />
          )}
        </button>
      ))}
    </div>
  );
}

export function StickerPackSwipeArea({
  packs,
  selectedPack,
  onSelect,
  children,
}: {
  packs: string[];
  selectedPack: string;
  onSelect: (pack: string) => void;
  children: ReactNode;
}) {
  const swipeStart = useRef<{ x: number; y: number } | null>(null);
  const suppressTap = useRef(false);

  function handlePointerDown(event: PointerEvent<HTMLDivElement>) {
    if (event.button !== 0) return;
    swipeStart.current = { x: event.clientX, y: event.clientY };
    suppressTap.current = false;
  }

  function handlePointerUp(event: PointerEvent<HTMLDivElement>) {
    const start = swipeStart.current;
    swipeStart.current = null;
    if (!start) return;

    const deltaX = event.clientX - start.x;
    const deltaY = event.clientY - start.y;
    if (Math.abs(deltaX) < 48 || Math.abs(deltaX) <= Math.abs(deltaY) * 1.25) {
      return;
    }

    const selectedIndex = packs.indexOf(selectedPack);
    const nextIndex = Math.max(
      0,
      Math.min(packs.length - 1, selectedIndex + (deltaX < 0 ? 1 : -1)),
    );
    const nextPack = packs[nextIndex];
    if (nextPack) onSelect(nextPack);
    suppressTap.current = true;
  }

  return (
    <div
      className="sticker-pack-swipe-area"
      onPointerDown={handlePointerDown}
      onPointerUp={handlePointerUp}
      onPointerCancel={() => {
        swipeStart.current = null;
      }}
      onClickCapture={(event) => {
        if (!suppressTap.current) return;
        event.preventDefault();
        event.stopPropagation();
        suppressTap.current = false;
      }}
    >
      {children}
    </div>
  );
}
