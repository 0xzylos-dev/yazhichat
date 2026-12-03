export function scrollInputCaretIntoView(
  input: HTMLInputElement,
  position: number,
) {
  const context = document.createElement('canvas').getContext('2d');
  if (!context) throw new Error('Canvas text measurement is unavailable');

  const style = window.getComputedStyle(input);
  context.font = style.font;
  const caretX = context.measureText(input.value.slice(0, position)).width;
  const paddingLeft = Number.parseFloat(style.paddingLeft) || 0;
  const paddingRight = Number.parseFloat(style.paddingRight) || 0;
  const visibleWidth = input.clientWidth - paddingLeft - paddingRight;
  const maxScrollLeft = Math.max(0, input.scrollWidth - input.clientWidth);

  input.scrollLeft = Math.min(
    maxScrollLeft,
    Math.max(0, caretX + 8 - visibleWidth),
  );
  return caretX;
}

export function getInputCaretOverlayPosition(
  input: HTMLInputElement,
  caretX: number,
) {
  const style = window.getComputedStyle(input);
  const paddingLeft = Number.parseFloat(style.paddingLeft) || 0;

  return {
    left: input.offsetLeft + paddingLeft + caretX - input.scrollLeft,
    top: input.offsetTop + (input.offsetHeight - 16) / 2,
  };
}
