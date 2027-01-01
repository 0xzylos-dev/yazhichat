import { useCallback, useEffect, useRef, useState } from 'react';
import { Check, ChevronDown } from 'lucide-react';
import { createPortal } from 'react-dom';

export type ModerationDropdownOption<T extends string> = {
  value: T;
  label: string;
};

export function ModerationDropdown<T extends string>({
  id,
  label,
  value,
  options,
  placeholder,
  disabled,
  onChange,
}: {
  id: string;
  label: string;
  value: T | '';
  options: Array<ModerationDropdownOption<T>>;
  placeholder: string;
  disabled: boolean;
  onChange: (value: T) => void;
}) {
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const [menuPosition, setMenuPosition] = useState<{
    top: number;
    left: number;
    width: number;
    maxHeight: number;
  } | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const optionRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const selectedIndex = options.findIndex((option) => option.value === value);
  const listboxId = `${id}-options`;
  const selectedLabel =
    options.find((option) => option.value === value)?.label ?? placeholder;

  const positionMenu = useCallback(() => {
    const bounds = triggerRef.current?.getBoundingClientRect();
    if (!bounds) return;

    const viewportHeight = window.innerHeight;
    const viewportWidth = window.innerWidth;
    const desiredHeight = Math.min(
      options.length * 42 + 10,
      260,
      viewportHeight - 16,
    );
    const spaceAbove = Math.max(0, bounds.top - 16);
    const spaceBelow = Math.max(0, viewportHeight - bounds.bottom - 16);
    const openAbove = spaceBelow < desiredHeight && spaceAbove > spaceBelow;
    const availableHeight = openAbove ? spaceAbove : spaceBelow;
    const maxHeight = Math.min(desiredHeight, availableHeight);
    const width = Math.max(
      0,
      Math.min(Math.max(bounds.width, 150), viewportWidth - 24),
    );
    const left = Math.min(
      Math.max(bounds.left, 12),
      Math.max(12, viewportWidth - width - 12),
    );
    const preferredTop = openAbove
      ? bounds.top - maxHeight - 6
      : bounds.bottom + 6;

    setMenuPosition({
      top: Math.min(
        Math.max(preferredTop, 8),
        Math.max(8, viewportHeight - maxHeight - 8),
      ),
      left,
      width,
      maxHeight,
    });
  }, [options.length]);

  useEffect(() => {
    if (!open) return;
    optionRefs.current[activeIndex]?.focus();
  }, [activeIndex, open]);

  useEffect(() => {
    if (!open) return;
    const closeOnOutsideClick = (event: PointerEvent) => {
      if (
        event.target instanceof Node &&
        !containerRef.current?.contains(event.target) &&
        !menuRef.current?.contains(event.target)
      ) {
        setOpen(false);
      }
    };
    const reposition = () => positionMenu();
    document.addEventListener('pointerdown', closeOnOutsideClick);
    window.addEventListener('resize', reposition);
    window.addEventListener('scroll', reposition, true);
    return () => {
      document.removeEventListener('pointerdown', closeOnOutsideClick);
      window.removeEventListener('resize', reposition);
      window.removeEventListener('scroll', reposition, true);
    };
  }, [open, positionMenu]);

  function showOptions(index = selectedIndex >= 0 ? selectedIndex : 0) {
    positionMenu();
    setActiveIndex(Math.max(0, Math.min(options.length - 1, index)));
    setOpen(true);
  }

  function chooseOption(index: number) {
    const option = options[index];
    if (!option) return;
    onChange(option.value);
    setOpen(false);
    triggerRef.current?.focus();
  }

  function moveActiveOption(direction: -1 | 1) {
    setActiveIndex((current) =>
      Math.max(0, Math.min(options.length - 1, current + direction)),
    );
  }

  return (
    <div
      className={`reports-dropdown-wrap ${open ? 'open' : ''}`}
      ref={containerRef}
    >
      <button
        ref={triggerRef}
        type="button"
        role="combobox"
        className="reports-select-trigger"
        aria-label={label}
        aria-haspopup="listbox"
        aria-controls={listboxId}
        aria-expanded={open}
        disabled={disabled}
        onClick={() => (open ? setOpen(false) : showOptions())}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault();
            if (!open) showOptions();
            else moveActiveOption(event.key === 'ArrowDown' ? 1 : -1);
          } else if (event.key === 'Home' || event.key === 'End') {
            event.preventDefault();
            if (!open)
              showOptions(event.key === 'Home' ? 0 : options.length - 1);
            else setActiveIndex(event.key === 'Home' ? 0 : options.length - 1);
          } else if (!open && (event.key === 'Enter' || event.key === ' ')) {
            event.preventDefault();
            showOptions();
          } else if (event.key === 'Escape' && open) {
            event.preventDefault();
            setOpen(false);
          } else if (event.key === 'Tab' && open) {
            setOpen(false);
          }
        }}
      >
        <span>{selectedLabel}</span>
        <ChevronDown size={15} aria-hidden="true" />
      </button>
      {open &&
        createPortal(
          <div
            ref={menuRef}
            id={listboxId}
            className="reports-select-options reports-dropdown-menu"
            role="listbox"
            aria-label={label}
            style={menuPosition ?? undefined}
            onPointerDown={(event) => event.stopPropagation()}
            onKeyDown={(event) => {
              if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                event.preventDefault();
                moveActiveOption(event.key === 'ArrowDown' ? 1 : -1);
              } else if (event.key === 'Home') {
                event.preventDefault();
                setActiveIndex(0);
              } else if (event.key === 'End') {
                event.preventDefault();
                setActiveIndex(options.length - 1);
              } else if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                chooseOption(activeIndex);
              } else if (event.key === 'Escape') {
                event.preventDefault();
                setOpen(false);
                triggerRef.current?.focus();
              } else if (event.key === 'Tab') {
                setOpen(false);
              }
            }}
          >
            {options.map((option, index) => (
              <button
                ref={(element) => {
                  optionRefs.current[index] = element;
                }}
                id={`${listboxId}-${index}`}
                key={option.value}
                type="button"
                role="option"
                className={`reports-select-option ${value === option.value ? 'selected' : ''}`}
                aria-selected={value === option.value}
                onMouseEnter={() => setActiveIndex(index)}
                onClick={() => chooseOption(index)}
              >
                <span>{option.label}</span>
                {value === option.value && (
                  <Check size={14} aria-hidden="true" />
                )}
              </button>
            ))}
          </div>,
          document.body,
        )}
    </div>
  );
}
