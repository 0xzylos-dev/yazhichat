import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { createApp } from './app.js';
import { signSessionToken } from './domain/security.js';
import { dataStore } from './store/dataStore.js';

describe('POST /api/users/me/media/resolve-url', () => {
  const app = createApp();
  let token = '';

  beforeAll(async () => {
    await dataStore.init(false);
    const owner = dataStore.getUserByEmail('zylos@gmail.com')!;
    token = signSessionToken({
      sub: owner.id,
      username: owner.username,
      role: owner.role,
      authVersion: owner.authVersion ?? 0,
      isGuest: false,
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('extracts imgurl from Google imgres redirect links directly', async () => {
    const res = await request(app)
      .post('/api/users/me/media/resolve-url')
      .set('Authorization', `Bearer ${token}`)
      .send({
        url: 'https://www.google.com/imgres?imgurl=https%3A%2F%2Fexample.com%2Falien.jpg',
        expectedKind: 'image',
      });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      url: 'https://example.com/alien.jpg',
      kind: 'image',
      transformed: true,
    });
  });

  it('extracts og:image from HTML pages', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        '<html><head><meta property="og:image" content="https://cdn.example.com/pic.png?w=800&amp;q=80"></head></html>',
        { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' } },
      ),
    );
    const res = await request(app)
      .post('/api/users/me/media/resolve-url')
      .set('Authorization', `Bearer ${token}`)
      .send({ url: 'https://example.com/page', expectedKind: 'image' });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      url: 'https://cdn.example.com/pic.png?w=800&q=80',
      kind: 'image',
      transformed: true,
    });
  });

  it('falls back to gstatic thumbnail img when og:image is absent', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        '<html><body><img src="https://encrypted-tbn0.gstatic.com/images?q=tbn:ANd9GcTest123&amp;s" /></body></html>',
        { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' } },
      ),
    );
    const res = await request(app)
      .post('/api/users/me/media/resolve-url')
      .set('Authorization', `Bearer ${token}`)
      .send({
        url: 'https://www.google.com/search?q=alien+images',
        expectedKind: 'image',
      });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      url: 'https://encrypted-tbn0.gstatic.com/images?q=tbn:ANd9GcTest123&s',
      kind: 'image',
      transformed: true,
    });
  });
});
