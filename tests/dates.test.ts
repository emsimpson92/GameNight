import { describe, expect, it } from 'vitest';

import { parseTimestamp } from '../src/utils/dates.js';

describe('parseTimestamp', () => {
  it.each(['<t:1798403400>', '<t:1798403400:F>', ' <t:1798403400:R> '])('reads "%s"', (text) => {
    expect(parseTimestamp(text)).toBe(Date.UTC(2026, 11, 27, 20, 30));
  });

  it.each(['', '20:30', '@time', '1798403400', '<t:soon>', 'at <t:1798403400>'])('refuses "%s"', (text) => {
    expect(parseTimestamp(text)).toBeUndefined();
  });
});
