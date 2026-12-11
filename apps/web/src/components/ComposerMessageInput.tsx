import {
  forwardRef,
  useLayoutEffect,
  type ClipboardEvent,
  type FormEvent,
  type KeyboardEvent,
  type FocusEvent,
  type MouseEvent,
} from 'react';
import {
  getEditableSelection,
  getEditableText,
  setEditableCursor,
} from '../lib/editableText';

interface ComposerMessageInputProps {
  value: string;
  disabled?: boolean;
  maxLength: number;
  placeholder: string;
  ariaLabel?: string;
  className?: string;
  onChange: (value: string, cursor: number) => void;
  onReceiveFiles: (files: File[]) => void;
  onSelectionChange: () => void;
  onBlur?: (event: FocusEvent<HTMLDivElement>) => void;
  onFocus?: (event: FocusEvent<HTMLDivElement>) => void;
  onKeyDown?: (event: KeyboardEvent<HTMLDivElement>) => void;
  onPointerDown?: (event: MouseEvent<HTMLDivElement>) => void;
}

function getTransferredFiles(
  dataTransfer: DataTransfer | null | undefined,
): File[] {
  if (!dataTransfer) return [];
  const files = Array.from(dataTransfer.files);
  if (files.length > 0) return files;
  return Array.from(dataTransfer.items)
    .filter((item) => item.kind === 'file')
    .map((item) => item.getAsFile())
    .filter((file): file is File => file !== null);
}

export const ComposerMessageInput = forwardRef<
  HTMLDivElement,
  ComposerMessageInputProps
>(function ComposerMessageInput(
  {
    value,
    disabled = false,
    maxLength,
    placeholder,
    ariaLabel,
    className,
    onChange,
    onReceiveFiles,
    onSelectionChange,
    onBlur,
    onFocus,
    onKeyDown,
    onPointerDown,
  },
  ref,
) {
  useLayoutEffect(() => {
    if (!ref || typeof ref === 'function') return;
    const element = ref.current;
    if (!element) return;
    if (
      getEditableText(element) !== value ||
      (!value && element.childNodes.length > 0)
    ) {
      element.textContent = value;
    }
  }, [ref, value]);

  function receiveFiles(
    event: FormEvent<HTMLDivElement> | ClipboardEvent<HTMLDivElement>,
  ) {
    const inputEvent = event.nativeEvent as InputEvent & {
      dataTransfer?: DataTransfer | null;
    };
    const files = getTransferredFiles(
      'clipboardData' in event ? event.clipboardData : inputEvent.dataTransfer,
    );
    if (files.length === 0) return;
    event.preventDefault();
    onReceiveFiles(files);
    onSelectionChange();
  }

  function handleInput(event: FormEvent<HTMLDivElement>) {
    const element = event.currentTarget;
    const text = getEditableText(element).slice(0, maxLength);
    const cursor = Math.min(getEditableSelection(element).start, text.length);
    if (
      element.textContent !== text ||
      (!text && element.childNodes.length > 0)
    ) {
      element.textContent = text;
      setEditableCursor(element, cursor);
    }
    onChange(text, cursor);
    onSelectionChange();
  }

  return (
    <div
      ref={ref}
      className={className}
      contentEditable={!disabled}
      suppressContentEditableWarning
      role="textbox"
      aria-label={ariaLabel ?? placeholder}
      aria-placeholder={placeholder}
      aria-multiline="false"
      aria-disabled={disabled}
      data-placeholder={placeholder}
      spellCheck
      onBeforeInput={receiveFiles}
      onPaste={receiveFiles}
      onInput={handleInput}
      onSelect={onSelectionChange}
      onKeyUp={onSelectionChange}
      onMouseUp={(_event: MouseEvent<HTMLDivElement>) => onSelectionChange()}
      onBlur={onBlur}
      onFocus={onFocus}
      onKeyDown={onKeyDown}
      onPointerDown={onPointerDown}
    />
  );
});
