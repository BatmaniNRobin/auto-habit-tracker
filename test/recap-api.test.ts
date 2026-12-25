import { describe, expect, it } from 'vitest';
import { createApp } from '../src/index.js';
import { SQLiteEventStore } from '../src/store.js';

describe('GET /recap/:year', () => {
  it('returns a recap snapshot for stored events', async () => {
    const store = new SQLiteEventStore(':memory:', 'America/New_York');
    store.insertEvent({ source: 'test', type: 'floss', ts: '2025-01-10T13:00:00.000Z', dedupeKey: 'floss-fixture' });
    const app = createApp(store);
    const response = await app.request('/recap/2025');
    expect(response.status).toBe(200);
    const body = (await response.json()) as { year?: number; logic_version?: string; cards?: unknown[] };
    expect(body.year).toBe(2025);
    expect(body.logic_version).toBe('wrapped-v1');
    expect(body.cards).toHaveLength(9);
    store.close();
  });

  it('rejects invalid years', async () => {
    const response = await createApp(new SQLiteEventStore(':memory:')).request('/recap/not-a-year');
    expect(response.status).toBe(400);
  });
});
