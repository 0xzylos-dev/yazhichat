import { describe, expect, it } from 'vitest';
import { shouldUseMemoryFallback } from './config.js';

describe('storage fallback policy', () => {
  it('only allows auto-mode memory fallback outside production', () => {
    expect(shouldUseMemoryFallback('development', 'auto')).toBe(true);
    expect(shouldUseMemoryFallback('test', 'auto')).toBe(true);
    expect(shouldUseMemoryFallback('production', 'auto')).toBe(false);
    expect(shouldUseMemoryFallback('development', 'mongodb')).toBe(false);
    expect(shouldUseMemoryFallback('development', 'memory')).toBe(false);
  });
});
