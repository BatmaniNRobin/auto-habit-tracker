import { serve } from '@hono/node-server';
import { Hono } from 'hono';
import { recap } from './recap.js';
import { SQLiteEventStore } from './store.js';

export function createApp(store = new SQLiteEventStore()) {
  const app = new Hono();

  app.get('/healthz', (c) => c.json({ ok: true, service: 'habit-hub' }));
  app.get('/recap/:year', (c) => {
    const year = Number(c.req.param('year'));
    if (!Number.isInteger(year) || year < 1900 || year > 2200) return c.json({ error: 'year must be an integer between 1900 and 2200' }, 400);
    return c.json(recap(store.listEvents(), year));
  });

  return app;
}

const app = createApp();

if (process.env.NODE_ENV !== 'test') {
  serve({ fetch: app.fetch, port: Number(process.env.PORT ?? 3000) });
}

export default app;
