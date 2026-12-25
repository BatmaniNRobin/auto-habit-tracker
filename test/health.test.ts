import { describe, expect, it } from 'vitest';
import app from '../src/index.js';

describe('health endpoint', () => {
  it('returns ok', async () => {
    const response = await app.request('/healthz');
    expect(response.status).toBe(200);
    const body = (await response.json()) as { ok?: boolean };
    expect(body.ok).toBe(true);
  });
});
