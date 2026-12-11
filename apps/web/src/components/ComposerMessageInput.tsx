import {
  forwardRef,
  type ClipboardEvent,
  type FormEvent,
  type KeyboardEvent,
  type FocusEvent,
  type MouseEvent,
} from 'react';
import { getEditableSelection } from '../lib/editableText';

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
  onBlur?: (event: FocusEvent<HTMLInputElement>) => void;
  onFocus?: (event: FocusEvent<HTMLInputElement>) => void;
  onKeyDown?: (event: KeyboardEvent<HTMLInputElement>) => void;
  onPointerDown?: (event: MouseEvent<HTMLInputElement>) => void;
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
  HTMLInputElement,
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
  function receiveFiles(
    event: FormEvent<HTMLInputElement> | ClipboardEvent<HTMLInputElement>,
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

  function handleInput(event: FormEvent<HTMLInputElement>) {
    const element = event.currentTarget;
    const text = element.value.slice(0, maxLength);
    const cursor = Math.min(getEditableSelection(element).start, text.length);
    if (element.value !== text) element.value = text;
    onChange(text, cursor);
    onSelectionChange();
  }

  return (
    <input
      ref={ref}
      className={className}
      value={value}
      placeholder={placeholder}
      aria-label={ariaLabel ?? placeholder}
      aria-placeholder={placeholder}
      type="text"
      maxLength={maxLength}
      disabled={disabled}
      spellCheck
      onBeforeInput={receiveFiles}
      onPaste={receiveFiles}
      onChange={handleInput}
      onSelect={onSelectionChange}
      onKeyUp={onSelectionChange}
      onMouseUp={(_event: MouseEvent<HTMLInputElement>) => onSelectionChange()}
      onBlur={onBlur}
      onFocus={onFocus}
      onKeyDown={onKeyDown}
      onPointerDown={onPointerDown}
    />
  );
});
