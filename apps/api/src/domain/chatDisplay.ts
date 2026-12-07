import { z } from 'zod';

export const CHAT_DISPLAY_COLOR_SCHEMA = z
  .string()
  .regex(
    /^(#[0-9a-fA-F]{6}|gradient:(sunset|ocean|aurora|candy|fire|gold|ice|berry|lime|twilight|lagoon|rainbow)|neon:(red|orange|amber|yellow|lime|green|mint|cyan|sky|blue|indigo|violet|purple|pink|rose))$/,
  );

export const CHAT_TEXT_FONT_SCHEMA = z.enum([
  'default',
  'sans',
  'rounded',
  'serif',
  'elegant',
  'book',
  'monospace',
  'typewriter',
  'display',
  'condensed',
  'handwritten',
  'bold',
  'humanist',
]);
