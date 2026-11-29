// app.js - starts the server and wires everything together.
process.env.TZ = 'Asia/Manila';                    // all dates are Philippine time, wherever the server runs
require('dotenv').config();
const path = require('path');
const crypto = require('crypto');
const express = require('express');
const session = require('express-session');
const MySQLStore = require('express-mysql-session')(session);
const helmet = require('helmet');

const { db } = require('./db');
const R = require('./models/reservationModel');
const helpers = require('./helpers');

const isProd = process.env.NODE_ENV === 'production';
const PORT = process.env.PORT || 3000;               // on a host, the PLATFORM decides the port
const SESSION_MS = 1000 * 60 * 60 * 2;               // 2 hours

// ---- In production, refuse to start with missing or weak settings ----
function fail(msg) { console.error('STARTUP ERROR: ' + msg); process.exit(1); }
if (isProd) {
  const missing = ['SESSION_SECRET', 'DB_HOST', 'DB_USER', 'DB_PASSWORD', 'DB_NAME', 'BASE_URL'].filter((k) => !process.env[k]);
  if (missing.length) fail('these environment variables are not set: ' + missing.join(', '));
  if (process.env.SESSION_SECRET.length < 32 || /replace-this|change-me/i.test(process.env.SESSION_SECRET)) {
    fail('SESSION_SECRET must be a NEW random text of at least 32 characters (not the one from the example file).');
  }
  if (!/^https:\/\//.test(process.env.BASE_URL)) fail('BASE_URL must start with https:// in production.');
}

const app = express();
app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));

// Behind the host's proxy the app only SEES plain http. "trust proxy" makes Express believe the proxy's
// X-Forwarded-* headers, so secure cookies, req.ip (rate limits) and https detection work correctly.
if (isProd) app.set('trust proxy', 1);

// Health check for the hosting platform (before sessions and redirects, so it stays cheap and always answers)
app.get('/healthz', (req, res) => res.type('text').send('ok'));

// Production: send every plain-http visit to https
if (isProd) {
  app.use((req, res, next) => {
    if (req.secure) return next();
    const host = String(req.headers.host || '');
    if (!/^[a-z0-9.-]+(:\d+)?$/i.test(host)) return res.status(400).send('Bad host');
    res.redirect(308, 'https://' + host + req.originalUrl);
  });
}

// ---- Security headers (Content-Security-Policy etc.) ----
app.use(helmet({
  contentSecurityPolicy: { useDefaults: true, directives: isProd ? {} : { 'upgrade-insecure-requests': null } },
  hsts: isProd ? { maxAge: 15552000, includeSubDomains: true } : false     // browsers must use https for 180 days
}));

app.use(express.static(path.join(__dirname, 'public')));
app.use(express.urlencoded({ extended: false }));

// ---- Sessions: the cookie holds only an id; the data lives in the DATABASE (table "sessions"),
// so a redeploy or restart does not log everybody out ----
const store = new MySQLStore({
  clearExpired: true,
  checkExpirationInterval: 15 * 60 * 1000,
  expiration: SESSION_MS,
  createDatabaseTable: false            // the table is created by schema.sql
}, db);

app.use(session({
  name: 'sid',
  secret: process.env.SESSION_SECRET,
  store,
  resave: false,
  saveUninitialized: false,
  cookie: {
    httpOnly: true,                 // JavaScript in the page cannot read the cookie
    sameSite: 'lax',                // not sent on cross-site POSTs
    secure: isProd,                 // production: the cookie only travels over https
    maxAge: SESSION_MS
  }
}));

// ---- Values every view can use (all synchronous, so the error page always works) ----
app.use((req, res, next) => {
  res.locals.user = req.session.user || null;
  res.locals.currentPath = req.path;
  res.locals.currentUrl = req.originalUrl;
  res.locals.flash = req.session.flash || null;       // show once, then clear
  delete req.session.flash;
  res.locals.pendingCount = 0;
  Object.assign(res.locals, helpers);                 // fmtDateTime, ymd, statusLabel, ...
  if (!req.session.csrf) req.session.csrf = crypto.randomBytes(24).toString('hex');
  res.locals.csrfToken = req.session.csrf;
  next();
});

// ---- CSRF protection: every POST must carry the secret token from its own form ----
app.use((req, res, next) => {
  // File uploads are "multipart" forms: their fields can only be read AFTER the upload is parsed.
  // So the photo-upload route checks the token itself (routes/assets.js). Every other POST is checked here.
  const isPhotoUpload = req.method === 'POST' && req.is('multipart/form-data') && /^\/assets\/\d+\/image$/.test(req.path);
  if (req.method === 'POST' && !isPhotoUpload) {
    const sent = Buffer.from(String((req.body && req.body._csrf) || ''));
    const real = Buffer.from(req.session.csrf);
    if (sent.length !== real.length || !crypto.timingSafeEqual(sent, real)) {
      return res.status(403).render('error', { title: 'Blocked', message: 'Invalid or missing security token. Go back, refresh the page, and try again.' });
    }
  }
  next();
});

// ---- Signed-in extras: automatic check in/out + the admin bell badge ----
app.use(async (req, res, next) => {
  try {
    if (req.session.user) {
      await R.runAutomation();
      if (req.session.user.role === 'admin') res.locals.pendingCount = await R.pendingCount();
    }
    next();
  } catch (e) { next(e); }
});

// ---- Routes ----
app.use(require('./routes/auth'));
app.use(require('./routes/equipment'));
app.use(require('./routes/reservations'));
app.use(require('./routes/booking'));
app.use(require('./routes/assets'));

// ---- 404 and generic error page (no stack traces shown to users) ----
app.use((req, res) => res.status(404).render('error', { title: 'Not found', message: 'Page not found.' }));
app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).render('error', { title: 'Server error', message: 'Something went wrong. Please try again.' });
});

const server = app.listen(PORT, () => console.log(`Equipment Borrowing running on port ${PORT} (${isProd ? 'production' : 'development'})`));

// Hosts stop the old copy with SIGTERM during a redeploy: finish the open requests, then close cleanly
process.on('SIGTERM', () => {
  console.log('SIGTERM received, shutting down...');
  server.close(() => { Promise.resolve(store.close()).then(() => db.end()).finally(() => process.exit(0)); });
  setTimeout(() => process.exit(0), 8000).unref();
});