export function getEditableText(element: HTMLElement): string {
  if (typeof HTMLInputElement !== 'undefined' && element instanceof HTMLInputElement) {
    return element.value;
  }
  return (element.innerText || element.textContent || '').replace(
    /[\r\n]+/g,
    ' ',
  );
}

export function getEditableSelection(element: HTMLElement): {
  start: number;
  end: number;
} {
  if (typeof HTMLInputElement !== 'undefined' && element instanceof HTMLInputElement) {
    const start = element.selectionStart ?? element.value.length;
    const end = element.selectionEnd ?? start;
    return { start, end };
  }
  const selection = window.getSelection();
  if (!selection || selection.rangeCount === 0) {
    const end = getEditableText(element).length;
    return { start: end, end };
  }
  const activeRange = selection.getRangeAt(0);
  if (!element.contains(activeRange.startContainer)) {
    const end = getEditableText(element).length;
    return { start: end, end };
  }
  const before = document.createRange();
  before.selectNodeContents(element);
  before.setEnd(activeRange.startContainer, activeRange.startOffset);
  const start = before.toString().replace(/[\r\n]+/g, ' ').length;
  const selected = activeRange.toString().replace(/[\r\n]+/g, ' ').length;
  return { start, end: start + selected };
}

export function setEditableCursor(element: HTMLElement, offset: number): void {
  if (typeof HTMLInputElement !== 'undefined' && element instanceof HTMLInputElement) {
    element.focus();
    const position = Math.max(0, Math.min(offset, element.value.length));
    element.setSelectionRange(position, position);
    return;
  }
  element.focus();
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
  let remaining = Math.max(0, offset);
  let node = walker.nextNode();
  while (node) {
    const length = node.textContent?.length ?? 0;
    if (remaining <= length) {
      const range = document.createRange();
      range.setStart(node, remaining);
      range.collapse(true);
      const selection = window.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range);
      return;
    }
    remaining -= length;
    node = walker.nextNode();
  }
  const range = document.createRange();
  range.selectNodeContents(element);
  range.collapse(false);
  const selection = window.getSelection();
  selection?.removeAllRanges();
  selection?.addRange(range);
}
