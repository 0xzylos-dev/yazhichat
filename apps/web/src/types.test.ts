import { describe, expect, it } from 'vitest';
import {
  DEFAULT_CHAT_DISPLAY_PREFERENCES,
  getChatTextColorStyle,
  getChatWallTextColor,
} from './types';

describe('chat display styles', () => {
  it('uses the theme-aware color for default wall text but preserves custom colors', () => {
    expect(
      getChatWallTextColor(
        DEFAULT_CHAT_DISPLAY_PREFERENCES.messageColor,
        DEFAULT_CHAT_DISPLAY_PREFERENCES.messageColor,
      ),
    ).toBe('var(--chat-wall-default-text-color)');
    expect(
      getChatWallTextColor(
        DEFAULT_CHAT_DISPLAY_PREFERENCES.usernameColor,
        DEFAULT_CHAT_DISPLAY_PREFERENCES.usernameColor,
      ),
    ).toBe('var(--chat-wall-default-text-color)');
    expect(
      getChatWallTextColor('#ff4081', DEFAULT_CHAT_DISPLAY_PREFERENCES.usernameColor),
    ).toBe('#ff4081');
  });

  it('applies gradient rotation as an angle at the default color spacing', () => {
    const original = getChatTextColorStyle('gradient:sunset', 100, 100);
    const rotated = getChatTextColorStyle('gradient:sunset', 125, 100);

    expect(original.backgroundImage).toMatch(/^linear-gradient\(90deg,/);
    expect(rotated.backgroundImage).toMatch(/^linear-gradient\(180deg,/);
    expect(rotated.backgroundPosition).toBeUndefined();
  });

  it('changes gradient color spacing independently of rotation', () => {
    const normal = getChatTextColorStyle('gradient:sunset', 100, 100);
    const narrow = getChatTextColorStyle('gradient:sunset', 100, 200);

    expect(normal.backgroundSize).toBe('100% 100%');
    expect(narrow.backgroundSize).toBe('50% 100%');
    expect(narrow.backgroundImage).toBe(normal.backgroundImage);
  });
});
