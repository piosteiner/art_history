// Admin panel (admin.arthistory.piogino.ch/…): server-rendered pages, forms generated from src/content.js.
// Writes go through arthistory_admin in a transaction tagged with the user, so the audit_log trigger records who.
//
//   /                          dashboard: counts + recent changes
//   /<plural>                  list + search            /<plural>/new        create
//   /<plural>/<slug>           view + relationships     /<plural>/<slug>/edit · /delete · /history
//   /relationships/<id>/edit   edit one relationship    /history             all changes
//   /images/<id>/edit          edit one image           (images are added and reordered on the entry's page)
//   /search-words              groups of equivalent search words (102)
//   /accounts                  accounts: who may use the CMS, the site-only accounts, sign-up (220; admins only)
//   /login · /signup           log in; a site-only account of one's own (220, when the owner has opened sign-up)
//   /password                  set one's own password after an admin's reset — nothing else opens until then (256)
//   (the pages themselves: src/admin/routes/*.js, mounted below in this order; shared helpers: src/admin/core.js)
const express = require('express');
const path = require('path');
const config = require('../config');
const { html, layout } = require('./html');
const { login, logout, loadUser, checkOrigin, passwordGate, MIN_PASSWORD } = require('./auth');
const { send, notFoundPage } = require('./core');
const { asset } = require('./assets');

const router = express.Router();

// Development serves its own bundles first (npm run build:admin:dev → static-dev/): this checkout is also production,
// and a dev build must never replace the bundles the live site serves from static/.
if (config.env !== 'production') router.use('/static', express.static(path.join(__dirname, 'static-dev'), { index: false }));
// a file asked for under its current fingerprint (assets.js) can't change at that address: kept for a year, not even
// revalidated; any other request (no or an old ?v=) for an hour as before
router.use('/static', (req, res, next) => {
  const current = typeof req.query.v === 'string' && asset(req.path.slice(1)) === `/static${req.path}?v=${req.query.v}`;
  res.set('Cache-Control', current ? 'public, max-age=31536000, immutable' : 'public, max-age=3600');
  next();
});
router.use('/static', express.static(path.join(__dirname, 'static'), { index: false, cacheControl: false }));
router.use((req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
// a board's whole doc (268) is one field: up to 2 MB there (the parser marks the body read, the next one skips it)
router.use('/site/boards', express.urlencoded({ extended: false, limit: '2mb' }));
// an exhibition's floor plan image (272) comes as a data: URL — up to 8 MB there; the server shrinks it
router.use('/site/exhibitions', express.urlencoded({ extended: false, limit: '8mb' }));
router.use(express.urlencoded({ extended: false, limit: '1mb' }));
const siteAccount = require('./routes/site-account');
router.use('/site', siteAccount);   // the public site's login: its own origin check (routes/site-account.js)
router.use(checkOrigin);
router.use(loadUser);
// Logged in with a temporary password (256): only /password and /logout (and /login, to log in as someone else) —
// every other page sends the browser to /password, every other post is refused.
router.use(passwordGate(['/password', '/logout', '/login'], (req, res) => {
  if (req.method === 'GET' || req.method === 'HEAD') {
    const next = siteAccount.siteUrl(req.query.next);
    return res.redirect(`/password${next ? `?next=${encodeURIComponent(next)}` : ''}`);
  }
  res.status(403).type('text').send('password_change_required: set your own password first (/password).');
}));

// ---------------------------------------------------------------------------------------------------------------
// Login, sign-up (220)
// ---------------------------------------------------------------------------------------------------------------
// ?next=<an address of the public site>: back there after logging in ("Log in" on the site, routes/site-account.js).
// A site-only account (member, 220) goes to the site afterwards anyway: the CMS isn't theirs.
const accounts = require('./accounts');
// "← Back to the site": where "Log in" was pressed (next), else the site's start page (owner 2026-11-06)
const backLink = (next) => html`<p class="login-back small"><a href="${next || config.corsOrigin}">← Back to the site</a></p>`;
const loginPage = (error, next, signupOpen) => html`<div class="login">${backLink(next)}<h1>${next ? 'Art History — log in' : 'Art history admin'}</h1>
  ${error ? html`<p class="flash error">${error}</p>` : ''}
  <form method="post" action="/login" class="form">
    ${next ? html`<input type="hidden" name="next" value="${next}"><p class="muted small">You'll return to the site afterwards.</p>` : ''}
    <div class="field"><label for="u">Username</label><input id="u" name="username" autocomplete="username" required autofocus></div>
    <div class="field"><label for="p">Password</label><input id="p" name="password" type="password" autocomplete="current-password" required></div>
    <div class="actions"><button>Log in</button></div>
  </form>
  ${signupOpen ? html`<p class="small">No account yet? <a href="/signup${next ? `?next=${encodeURIComponent(next)}` : ''}">Create one</a> — free, for study sets and your quiz results.</p>` : ''}
  <p class="muted small">Forgot your password? Ask the site's owner (the F button on the site) — accounts have no e-mail address to send one to.</p></div>`;

const siteHome = (path = '/sets') => `${config.corsOrigin}${path}${path.includes('?') ? '&' : '?'}login=1`;
const afterLogin = (user, next) => (user.must_change_password ? `/password${next ? `?next=${encodeURIComponent(next)}` : ''}`
  : next || (user.cms ? '/' : siteHome()));

router.get('/login', async (req, res) => {
  const next = siteAccount.siteUrl(req.query.next);
  if (req.user) return res.redirect(afterLogin(req.user, next));
  send(req, res, { title: 'Log in', body: loginPage(null, next, (await accounts.signupSettings()).open) });
});

router.post('/login', async (req, res) => {
  const next = siteAccount.siteUrl(req.body.next);
  const result = await login(req, res, req.body.username, req.body.password);
  if (result.error) return send(req, res, { title: 'Log in', body: loginPage(result.error, next, (await accounts.signupSettings()).open), status: 401 });
  res.redirect(303, afterLogin(result.user, next));
});

router.post('/logout', async (req, res) => {
  const cms = req.user && req.user.cms;
  await logout(req, res);
  res.redirect(303, cms ? '/login' : config.corsOrigin);
});

// Set one's own password (256): after logging in with the temporary password an admin's reset gave. Can't be
// skipped (passwordGate above); logging out stays possible. Without a temporary password: on to where one belongs.
const passwordPage = (user, next, error) => html`<div class="login password-change"><h1>Set your own password</h1>
  <p>Your password was reset by the admin. Set your own password to continue. Your temporary password stops working
    once you have, or on <b>${accounts.day(user.temporary_until)}</b>.</p>
  ${error ? html`<p class="flash error">${error}</p>` : ''}
  <form method="post" action="/password" class="form">
    ${next ? html`<input type="hidden" name="next" value="${next}">` : ''}
    <input type="hidden" name="username" value="${user.username}" autocomplete="username">
    <div class="field"><label for="p">New password <span class="muted small">— at least ${String(MIN_PASSWORD)} characters, not the temporary one</span></label>
      <input id="p" name="password" type="password" autocomplete="new-password" required minlength="${String(MIN_PASSWORD)}" autofocus></div>
    <div class="field"><label for="p2">New password again</label><input id="p2" name="password2" type="password" autocomplete="new-password" required></div>
    <div class="actions"><button>Set my password</button></div>
  </form>
  <form method="post" action="/logout" class="inline"><button class="secondary">Log out</button></form></div>`;
// without the CMS's menu and live connection: nothing else is open yet
const showPasswordPage = (res, body, status = 200) => res.status(status).type('html').send(String(layout({ title: 'Set your own password', user: null, nav: false, body })));
router.get('/password', (req, res) => {
  const next = siteAccount.siteUrl(req.query.next);
  if (!req.user) return res.redirect(`/login${next ? `?next=${encodeURIComponent(next)}` : ''}`);
  if (!req.user.must_change_password) return res.redirect(afterLogin(req.user, next));
  showPasswordPage(res, passwordPage(req.user, next));
});
router.post('/password', async (req, res) => {
  const next = siteAccount.siteUrl(req.body.next);
  if (!req.user) return res.redirect(303, '/login');
  if (!req.user.must_change_password) return res.redirect(303, afterLogin(req.user, next));
  const error = await accounts.setOwnPassword(req, { password: req.body.password, password2: req.body.password2 });
  if (error) return showPasswordPage(res, passwordPage(req.user, next, error), 422);
  res.redirect(303, afterLogin({ ...req.user, must_change_password: false }, next));
});

router.use(require('./routes/signup'));   // /signup: a site-only account of one's own, if the owner has opened it

// Everything below needs a logged-in account with CMS access (editor or admin, 220).
router.use((req, res, next) => {
  if (req.user && req.user.cms) return next();
  if (req.user) {
    if (req.method !== 'GET') return res.status(403).type('text').send('This account has no access to the CMS.');
    return res.status(403).type('html').send(String(layout({ title: 'No access', user: null, nav: false,
      body: html`<div class="login"><h1>No access to the CMS</h1>
        <p>You're logged in as <b>${req.user.username}</b> — an account for the site: study sets and your quiz results.</p>
        <p><a href="${siteHome()}">Go to the site →</a></p>
        <form method="post" action="/logout"><button class="secondary">Log out</button></form></div>` })));
  }
  if (req.method === 'GET') return res.redirect('/login');
  res.status(401).type('text').send('Not logged in.');
});


// The pages, in this order (the more specific addresses first: /artworks/:slug/numbers before /:plural/:slug/…)
router.use(require('./nav-counts').fresh);   // the side menu's numbers fresh after a change
router.use(require('./routes/revert'));
router.use(require('./routes/dashboard'));
router.use(require('./routes/inbox'));          // everything waiting, in one list (2026-12-28)
router.use(require('./routes/queue'));
router.use(require('./routes/featured'));
router.use(require('./routes/pages'));
router.use(require('./routes/changelog'));
router.use(require('./routes/feedback'));
router.use(require('./routes/search-words'));
router.use(require('./routes/relationships'));
router.use(require('./routes/citations'));
router.use(require('./routes/compare'));
router.use(require('./routes/provenance'));
router.use(require('./routes/attributions'));   // who made a work, as someone said, when (278)
router.use(require('./routes/phases'));         // a work's building history (169)
router.use(require('./routes/open-cases'));     // cases to follow up, out of the Quality page (198)
router.use(require('./routes/private-images')); // the owner's reference images from their books (184)
router.use(require('./routes/source-notes'));   // files and reading notes of sources, private until published (253)
router.use(require('./routes/accounts'));       // accounts, roles, sign-up settings — admins only (220)
router.use(require('./routes/emotes'));         // emotes in the chats, from 7TV — admins only (240)
router.use(require('./routes/wikidata'));
router.use(require('./routes/entries'));
router.use(require('./routes/tools'));

router.use((req, res) => notFoundPage(req, res));

// Errors inside the admin panel → an HTML page, not the API's JSON.
router.use((err, req, res, next) => {
  console.error(err);
  res.status(500).type('html').send(String(layout({ title: 'Error', user: req.user,
    body: html`<h1>Something went wrong</h1><p>The error was logged. <a href="/">Back to the dashboard</a></p>` })));
});

module.exports = router;
