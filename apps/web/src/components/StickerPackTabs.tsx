import { useLayoutEffect, useRef } from 'react';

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
          onClick={() => onSelect(pack)}
        >
          {pack}
        </button>
      ))}
    </div>
  );
}
