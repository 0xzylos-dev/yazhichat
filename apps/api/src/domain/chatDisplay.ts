import { z } from 'zod';
import {
  CHAT_TEXT_APPEARANCE_VALUES,
  CHAT_TEXT_FONT_VALUES,
} from './types.js';

export const CHAT_DISPLAY_COLOR_SCHEMA = z
  .string()
  .regex(
    /^(#[0-9a-fA-F]{6}|gradient:(sunset|ocean|aurora|candy|fire|gold|ice|berry|lime|twilight|lagoon|rainbow|citrus|coral|emerald|forest|lavender|peach|plum|sapphire|spring|tropical|obsidian|midnight|crimson|abyss|eclipse|ember|venom|bloodmoon|cyberpunk|ultraviolet|shadow|deepsea)|neon:(red|orange|amber|yellow|lime|green|mint|cyan|sky|blue|indigo|violet|purple|pink|rose|crimson|magenta|cobalt|emerald|gold|electric))$/,
  );

export const CHAT_TEXT_FONT_SCHEMA = z.enum(CHAT_TEXT_FONT_VALUES);

export const CHAT_TEXT_APPEARANCE_SCHEMA = z.enum(
  CHAT_TEXT_APPEARANCE_VALUES,
);
