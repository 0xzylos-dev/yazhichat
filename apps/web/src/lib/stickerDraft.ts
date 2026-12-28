import type { MessageAttachment } from '../types';

export const GIPHY_STICKER_PACK = 'GIPHY Stickers';

const NOCTURNE_STICKER_DATA_PREFIX = 'data:image/svg+xml;utf8,';
const nocturneDarkStickerUrlCache = new Map<string, string>();

export function getNocturneStickerUrl(url: string, isDark: boolean): string {
  if (!isDark || !url.startsWith(NOCTURNE_STICKER_DATA_PREFIX)) return url;

  const cachedUrl = nocturneDarkStickerUrlCache.get(url);
  if (cachedUrl) return cachedUrl;

  const svg = decodeURIComponent(url.slice(NOCTURNE_STICKER_DATA_PREFIX.length));
  if (!svg.includes('fill="#29243a"')) return url;

  const darkUrl = `${NOCTURNE_STICKER_DATA_PREFIX}${encodeURIComponent(
    svg.replace('fill="#29243a"', 'fill="#ffffff"'),
  )}`;
  nocturneDarkStickerUrlCache.set(url, darkUrl);
  return darkUrl;
}

export interface StickerDraft {
  source: 'catalog' | 'giphy';
  id: string;
  title: string;
  code?: string;
  previewUrl?: string;
  attribution?: string;
  attributionUrl?: string;
}

export interface SelectedStickerToken {
  code: string;
  position: number;
  sticker: StickerDraft;
}

export type InlineMessagePart =
  | { kind: 'text'; text: string }
  | { kind: 'sticker'; attachment: MessageAttachment };

export const MAX_STICKERS_PER_MESSAGE = 10;

export function getStickerCode(
  sticker: StickerDraft,
  selected: SelectedStickerToken[],
  text: string,
) {
  if (sticker.source === 'catalog') {
    return (
      sticker.code ?? `:nocturne_${sticker.id.replace(/^stk_yazhi_/, '')}:`
    );
  }

  const usedCodes = new Set(selected.map((item) => item.code));
  let suffix = 1;
  let code = `:yzh${suffix}:`;
  while (usedCodes.has(code) || text.includes(code)) {
    suffix += 1;
    code = `:yzh${suffix}:`;
  }
  return code;
}

export function updateStickerTokenPositions(
  selected: SelectedStickerToken[],
  previousText: string,
  nextText: string,
) {
  let prefix = 0;
  while (
    prefix < previousText.length &&
    prefix < nextText.length &&
    previousText[prefix] === nextText[prefix]
  ) {
    prefix += 1;
  }

  let suffix = 0;
  while (
    suffix < previousText.length - prefix &&
    suffix < nextText.length - prefix &&
    previousText[previousText.length - suffix - 1] ===
      nextText[nextText.length - suffix - 1]
  ) {
    suffix += 1;
  }

  const previousEnd = previousText.length - suffix;
  const delta = nextText.length - previousText.length;

  return selected.flatMap((item) => {
    const tokenEnd = item.position + item.code.length;
    let position: number;

    if (tokenEnd <= prefix) {
      position = item.position;
    } else if (item.position >= previousEnd) {
      position = item.position + delta;
    } else {
      return [];
    }

    if (nextText.slice(position, position + item.code.length) !== item.code) {
      return [];
    }
    return [{ ...item, position }];
  });
}

export function serializeStickerTokens(
  text: string,
  selected: SelectedStickerToken[],
  catalog: StickerDraft[] = [],
) {
  const validSelected = selected
    .filter(
      (item) =>
        text.slice(item.position, item.position + item.code.length) ===
        item.code,
    )
    .map((item) => ({
      code: item.code,
      position: item.position,
      sticker: item.sticker,
    }));
  const stickersByCode = new Map(
    catalog
      .filter((sticker) => sticker.source === 'catalog')
      .map((sticker) => [
        (
          sticker.code ??
          `:nocturne_${sticker.id.replace(/^stk_yazhi_/, '')}:`
        ).toLowerCase(),
        sticker,
      ]),
  );
  const typedCatalogTokens: SelectedStickerToken[] = [];
  const shortcodePattern = /:[a-z0-9_-]+:/gi;

  for (const match of text.matchAll(shortcodePattern)) {
    const code = match[0];
    const sticker = stickersByCode.get(code.toLowerCase());
    const position = match.index;
    if (
      sticker &&
      position !== undefined &&
      !validSelected.some(
        (token) => token.position === position && token.code === code,
      )
    ) {
      typedCatalogTokens.push({ code, position, sticker });
    }
  }

  const validTokens = [...validSelected, ...typedCatalogTokens].sort(
    (left, right) => left.position - right.position,
  );
  let outputText = '';
  let sourcePosition = 0;
  const stickers: Array<{ sticker: StickerDraft; position: number }> = [];

  for (const token of validTokens) {
    if (token.position < sourcePosition) continue;
    outputText += text.slice(sourcePosition, token.position);
    stickers.push({ sticker: token.sticker, position: outputText.length });
    sourcePosition = token.position + token.code.length;
  }
  outputText += text.slice(sourcePosition);

  return { text: outputText, stickers };
}

export function splitTextWithInlineStickers(
  text: string,
  attachments: MessageAttachment[],
): InlineMessagePart[] {
  const stickers = attachments
    .filter(
      (attachment) =>
        attachment.kind === 'sticker' && Number.isInteger(attachment.position),
    )
    .sort((left, right) => (left.position ?? 0) - (right.position ?? 0));
  const parts: InlineMessagePart[] = [];
  let textOffset = 0;

  for (const [index, attachment] of stickers.entries()) {
    const position = Math.max(
      textOffset,
      Math.min(attachment.position ?? textOffset, text.length),
    );
    const before = text.slice(textOffset, position);
    if (before) {
      parts.push({ kind: 'text', text: before });
      if (!/\s$/.test(before)) parts.push({ kind: 'text', text: ' ' });
    } else if (parts[parts.length - 1]?.kind === 'sticker') {
      parts.push({ kind: 'text', text: ' ' });
    }

    parts.push({ kind: 'sticker', attachment });

    const nextPosition =
      index + 1 < stickers.length
        ? Math.max(position, stickers[index + 1]?.position ?? position)
        : text.length;
    const after = text.slice(position, nextPosition);
    if (
      (after.length > 0 || index + 1 < stickers.length) &&
      !/^\s/.test(after)
    ) {
      parts.push({ kind: 'text', text: ' ' });
    }
    textOffset = position;
  }

  const remaining = text.slice(textOffset);
  if (remaining) parts.push({ kind: 'text', text: remaining });
  return parts;
}
