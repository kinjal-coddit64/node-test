import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const ROLES = ['Admin', 'Editor', 'Viewer'];
const NAME_MAX = 60;
const EMAIL_MAX = 120;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const DAY_MS = 24 * 60 * 60 * 1000;

/** Seed data so the directory is not empty on first load. */
function defaultSeed() {
  const now = Date.now();
  const people = [
    { name: 'Sofia Ramirez', email: 'sofia.ramirez@example.com', role: 'Admin', daysAgo: 1 },
    { name: 'Marcus Chen', email: 'marcus.chen@example.com', role: 'Editor', daysAgo: 3 },
    { name: 'Priya Nair', email: 'priya.nair@example.com', role: 'Viewer', daysAgo: 6 },
    { name: 'Jordan Lee', email: 'jordan.lee@example.com', role: 'Editor', daysAgo: 11 },
    { name: 'Avery Morgan', email: 'avery.morgan@example.com', role: 'Admin', daysAgo: 18 },
  ];

  return people.map(({ name, email, role, daysAgo }, index) => ({
    id: index + 1,
    name,
    email,
    role,
    createdAt: new Date(now - daysAgo * DAY_MS).toISOString(),
  }));
}

/** Accept only positive, safe integers written as plain digits. */
function parseId(raw) {
  if (typeof raw !== 'string' || !/^[1-9]\d*$/.test(raw)) return null;
  const id = Number(raw);
  return Number.isSafeInteger(id) ? id : null;
}

/**
 * Validate and normalize a create/update payload.
 * Returns { errors, value }; `value` is safe to store only when `errors` is empty.
 */
function validateUser(body, users, currentId = null) {
  if (body === null || typeof body !== 'object' || Array.isArray(body)) {
    return { errors: { form: 'Request body must be a JSON object.' }, value: null };
  }

  const errors = {};
  const name = typeof body.name === 'string' ? body.name.trim().replace(/\s+/g, ' ') : '';
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  const role = body.role === undefined ? 'Viewer' : body.role;

  if (!name) {
    errors.name = 'Name is required.';
  } else if (name.length < 2) {
    errors.name = 'Name must be at least 2 characters.';
  } else if (name.length > NAME_MAX) {
    errors.name = `Name must be ${NAME_MAX} characters or fewer.`;
  }

  if (!email) {
    errors.email = 'Email is required.';
  } else if (email.length > EMAIL_MAX) {
    errors.email = `Email must be ${EMAIL_MAX} characters or fewer.`;
  } else if (!EMAIL_PATTERN.test(email)) {
    errors.email = 'Enter a valid email address.';
  } else if (users.some((user) => user.email.toLowerCase() === email && user.id !== currentId)) {
    errors.email = 'That email is already in use.';
  }

  if (typeof role !== 'string' || !ROLES.includes(role)) {
    errors.role = `Role must be one of: ${ROLES.join(', ')}.`;
  }

  return { errors, value: { name, email, role } };
}

/**
 * Build an Express app with its own private in-memory user array.
 * Pass `seedUsers` to start from a custom list (used by tests).
 */
export function createApp({ seedUsers = defaultSeed() } = {}) {
  const users = structuredClone(seedUsers);
  let nextId = users.reduce((max, user) => Math.max(max, user.id), 0) + 1;

  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '16kb' }));

  const findUser = (id) => (id === null ? null : users.find((user) => user.id === id));
  const notFound = (res) => res.status(404).json({ error: 'User not found.' });
  const invalid = (res, errors) =>
    res.status(400).json({ error: 'Please fix the highlighted fields.', errors });

  // READ — list every user
  app.get('/api/users', (req, res) => {
    res.json(users);
  });

  // READ — a single user
  app.get('/api/users/:id', (req, res) => {
    const user = findUser(parseId(req.params.id));
    if (!user) return notFound(res);
    res.json(user);
  });

  // CREATE
  app.post('/api/users', (req, res) => {
    const { errors, value } = validateUser(req.body, users);
    if (Object.keys(errors).length > 0) return invalid(res, errors);

    const user = {
      id: nextId++,
      ...value,
      createdAt: new Date().toISOString(),
    };
    users.push(user);
    res.status(201).location(`/api/users/${user.id}`).json(user);
  });

  // UPDATE
  app.put('/api/users/:id', (req, res) => {
    const user = findUser(parseId(req.params.id));
    if (!user) return notFound(res);

    const { errors, value } = validateUser(req.body, users, user.id);
    if (Object.keys(errors).length > 0) return invalid(res, errors);

    user.name = value.name;
    user.email = value.email;
    user.role = value.role;
    res.json(user);
  });

  // DELETE
  app.delete('/api/users/:id', (req, res) => {
    const id = parseId(req.params.id);
    const index = id === null ? -1 : users.findIndex((user) => user.id === id);
    if (index === -1) return notFound(res);

    users.splice(index, 1);
    res.status(204).end();
  });

  // Unknown API routes should return JSON, not the HTML 404 page.
  app.use('/api', (req, res) => {
    res.status(404).json({ error: 'API route not found.' });
  });

  // Serve the single home page and its assets.
  app.use(express.static(path.join(__dirname, 'public')));

  // Central error handler (malformed JSON, oversized bodies, unexpected errors).
  app.use((err, req, res, next) => {
    if (res.headersSent) return next(err);

    if (err.type === 'entity.parse.failed') {
      return res.status(400).json({ error: 'Request body must be valid JSON.' });
    }
    if (err.type === 'entity.too.large') {
      return res.status(413).json({ error: 'Request body is too large.' });
    }

    console.error(err);
    return res.status(500).json({ error: 'Something went wrong on the server.' });
  });

  return app;
}
