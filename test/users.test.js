import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createApp } from '../app.js';

const SEED = [
  {
    id: 1,
    name: 'Ada Lovelace',
    email: 'ada@example.com',
    role: 'Admin',
    createdAt: '2026-01-02T00:00:00.000Z',
  },
  {
    id: 2,
    name: 'Grace Hopper',
    email: 'grace@example.com',
    role: 'Editor',
    createdAt: '2026-01-01T00:00:00.000Z',
  },
];

/** Boot an isolated app on a random port and shut it down after the test. */
async function startServer(t, seedUsers = SEED) {
  const server = createApp({ seedUsers }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const { port } = server.address();
  return `http://127.0.0.1:${port}`;
}

/** Send a request; objects are JSON-encoded, strings are sent raw. */
function send(baseUrl, method, path, body) {
  const init = { method, headers: {} };
  if (body !== undefined) {
    init.headers['Content-Type'] = 'application/json';
    init.body = typeof body === 'string' ? body : JSON.stringify(body);
  }
  return fetch(`${baseUrl}${path}`, init);
}

test('serves the home page and its static assets', async (t) => {
  const base = await startServer(t);

  const page = await fetch(`${base}/`);
  assert.equal(page.status, 200);
  assert.match(page.headers.get('content-type'), /text\/html/);
  assert.match(await page.text(), /UserHub/);

  for (const asset of ['/styles.css', '/app.js']) {
    const res = await fetch(`${base}${asset}`);
    assert.equal(res.status, 200, `${asset} should be served`);
  }
});

test('GET /api/users lists every user', async (t) => {
  const base = await startServer(t);
  const res = await send(base, 'GET', '/api/users');

  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type'), /application\/json/);
  assert.deepEqual(await res.json(), SEED);
});

test('GET /api/users/:id returns one user or 404', async (t) => {
  const base = await startServer(t);

  const found = await send(base, 'GET', '/api/users/2');
  assert.equal(found.status, 200);
  assert.deepEqual(await found.json(), SEED[1]);

  for (const id of ['999', '0', 'abc', '1abc', '1.5', '-1']) {
    const missing = await send(base, 'GET', `/api/users/${id}`);
    assert.equal(missing.status, 404, `id "${id}" should be 404`);
    assert.deepEqual(await missing.json(), { error: 'User not found.' });
  }
});

test('POST /api/users creates a normalized user', async (t) => {
  const base = await startServer(t);
  const before = Date.now();

  const res = await send(base, 'POST', '/api/users', {
    name: '  Lin   Zhao  ',
    email: '  Lin.Zhao@Example.COM ',
    role: 'Editor',
  });

  assert.equal(res.status, 201);
  assert.match(res.headers.get('location') ?? '', /^\/api\/users\/3$/);

  const created = await res.json();
  assert.equal(created.id, 3);
  assert.equal(created.name, 'Lin Zhao');
  assert.equal(created.email, 'lin.zhao@example.com');
  assert.equal(created.role, 'Editor');
  assert.ok(Date.parse(created.createdAt) >= before - 1000, 'createdAt should be a recent ISO timestamp');

  const list = await (await send(base, 'GET', '/api/users')).json();
  assert.equal(list.length, 3);
  assert.deepEqual(list[2], created);
});

test('POST /api/users defaults the role to Viewer when omitted', async (t) => {
  const base = await startServer(t);
  const res = await send(base, 'POST', '/api/users', {
    name: 'New Person',
    email: 'new.person@example.com',
  });

  assert.equal(res.status, 201);
  assert.equal((await res.json()).role, 'Viewer');
});

test('POST /api/users rejects invalid and duplicate input without changing data', async (t) => {
  const base = await startServer(t);

  const missing = await send(base, 'POST', '/api/users', {});
  assert.equal(missing.status, 400);
  const missingBody = await missing.json();
  assert.equal(missingBody.errors.name, 'Name is required.');
  assert.equal(missingBody.errors.email, 'Email is required.');

  const bad = await send(base, 'POST', '/api/users', {
    name: 'A',
    email: 'not-an-email',
    role: 'Owner',
  });
  assert.equal(bad.status, 400);
  const badBody = await bad.json();
  assert.equal(badBody.errors.name, 'Name must be at least 2 characters.');
  assert.equal(badBody.errors.email, 'Enter a valid email address.');
  assert.match(badBody.errors.role, /Admin, Editor, Viewer/);

  const duplicate = await send(base, 'POST', '/api/users', {
    name: 'Second Ada',
    email: 'ADA@EXAMPLE.COM',
    role: 'Viewer',
  });
  assert.equal(duplicate.status, 400);
  assert.equal((await duplicate.json()).errors.email, 'That email is already in use.');

  const notObject = await send(base, 'POST', '/api/users', ['Ada', 'ada2@example.com']);
  assert.equal(notObject.status, 400);
  assert.ok((await notObject.json()).errors.form);

  const tooLong = await send(base, 'POST', '/api/users', {
    name: 'x'.repeat(61),
    email: 'long@example.com',
  });
  assert.equal(tooLong.status, 400);
  assert.match((await tooLong.json()).errors.name, /60 characters or fewer/);

  const list = await (await send(base, 'GET', '/api/users')).json();
  assert.deepEqual(list, SEED, 'failed creates must not modify the array');
});

test('PUT /api/users/:id updates a user and keeps id and createdAt', async (t) => {
  const base = await startServer(t);

  const res = await send(base, 'PUT', '/api/users/2', {
    name: '  Grace   B. Hopper ',
    email: 'GRACE.B@Example.com',
    role: 'Admin',
  });

  assert.equal(res.status, 200);
  const updated = await res.json();
  assert.deepEqual(updated, {
    id: 2,
    name: 'Grace B. Hopper',
    email: 'grace.b@example.com',
    role: 'Admin',
    createdAt: SEED[1].createdAt,
  });

  const fetched = await (await send(base, 'GET', '/api/users/2')).json();
  assert.deepEqual(fetched, updated);
});

test('PUT /api/users/:id validates input, duplicates and missing users', async (t) => {
  const base = await startServer(t);

  const duplicate = await send(base, 'PUT', '/api/users/2', {
    name: 'Grace Hopper',
    email: 'ada@example.com',
    role: 'Editor',
  });
  assert.equal(duplicate.status, 400);
  assert.equal((await duplicate.json()).errors.email, 'That email is already in use.');

  const invalid = await send(base, 'PUT', '/api/users/2', {
    name: '',
    email: 'still-ada@example.com',
    role: 'Editor',
  });
  assert.equal(invalid.status, 400);
  assert.equal((await invalid.json()).errors.name, 'Name is required.');

  const missing = await send(base, 'PUT', '/api/users/999', {
    name: 'Nobody Here',
    email: 'nobody@example.com',
    role: 'Viewer',
  });
  assert.equal(missing.status, 404);
  assert.deepEqual(await missing.json(), { error: 'User not found.' });

  const list = await (await send(base, 'GET', '/api/users')).json();
  assert.deepEqual(list, SEED, 'failed updates must not modify the array');
});

test('PUT allows saving a user with their own unchanged email', async (t) => {
  const base = await startServer(t);

  const res = await send(base, 'PUT', '/api/users/1', {
    name: 'Ada Lovelace',
    email: 'Ada@Example.com',
    role: 'Viewer',
  });
  assert.equal(res.status, 200);
  assert.equal((await res.json()).role, 'Viewer');
});

test('DELETE /api/users/:id removes a user and then reports 404', async (t) => {
  const base = await startServer(t);

  const first = await send(base, 'DELETE', '/api/users/1');
  assert.equal(first.status, 204);
  assert.equal(await first.text(), '');

  const again = await send(base, 'DELETE', '/api/users/1');
  assert.equal(again.status, 404);

  const invalid = await send(base, 'DELETE', '/api/users/not-a-number');
  assert.equal(invalid.status, 404);

  const list = await (await send(base, 'GET', '/api/users')).json();
  assert.deepEqual(list, [SEED[1]]);
});

test('rejects malformed JSON and reports unknown API routes as JSON', async (t) => {
  const base = await startServer(t);

  const malformed = await send(base, 'POST', '/api/users', '{"name": ');
  assert.equal(malformed.status, 400);
  assert.deepEqual(await malformed.json(), { error: 'Request body must be valid JSON.' });

  const unknownRoute = await send(base, 'PATCH', '/api/users/1', { name: 'Nope' });
  assert.equal(unknownRoute.status, 404);
  assert.deepEqual(await unknownRoute.json(), { error: 'API route not found.' });
});

test('each app instance keeps its own array', async (t) => {
  const first = await startServer(t);
  const second = await startServer(t);

  await send(first, 'DELETE', '/api/users/1');

  const list = await (await send(second, 'GET', '/api/users')).json();
  assert.deepEqual(list, SEED);
});
