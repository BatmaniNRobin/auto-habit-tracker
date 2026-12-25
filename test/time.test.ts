import { describe, expect, it } from 'vitest';
import { brushingWindow, logicalDay } from '../src/time.js';

describe('logical day and brushing windows', () => {
  it('rolls over at exactly 04:00 America/New_York', () => {
    expect(logicalDay('2025-01-15T08:59:59.000Z')).toBe('2025-01-14');
    expect(logicalDay('2025-01-15T09:00:00.000Z')).toBe('2025-01-15');
  });

  it('uses 04:00-13:59 as morning and all other times as evening', () => {
    expect(brushingWindow('2025-01-15T18:59:00.000Z')).toBe('morning'); // 13:59 EST
    expect(brushingWindow('2025-01-15T19:00:00.000Z')).toBe('evening'); // 14:00 EST
    expect(brushingWindow('2025-01-15T08:00:00.000Z')).toBe('evening'); // 03:00 EST
  });

  it('uses local 04:00 across the spring-forward DST transition', () => {
    expect(logicalDay('2025-03-09T07:59:59.000Z')).toBe('2025-03-08'); // 03:59 EDT
    expect(logicalDay('2025-03-09T08:00:00.000Z')).toBe('2025-03-09'); // 04:00 EDT
  });

  it('uses local 04:00 across the fall-back DST transition', () => {
    expect(logicalDay('2025-11-02T08:59:59.000Z')).toBe('2025-11-01'); // 03:59 EST
    expect(logicalDay('2025-11-02T09:00:00.000Z')).toBe('2025-11-02'); // 04:00 EST
  });
});
