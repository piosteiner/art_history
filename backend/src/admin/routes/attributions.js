// Admin panel — attributions of an artwork (migration 278, src/admin/attributions.js): added on the artwork's page,
// edited / removed / made current here. A change of the current attribution changes the artwork's Creator and
// Attribution fields (triggers) — an open working copy takes them in (collab.changedElsewhere).
const express = require('express');
const { adminPool } = require('../../db');
const { BY_TYPE } = require('../../content');
const { html } = require('../html');
const attributions = require('../attributions');
const collab = require('../collab');
const { send, withTx, friendly, notFoundPage, findEntity } = require('../core');

const router = express.Router();
const touched = (artworkId) => collab.changedElsewhere(BY_TYPE.artwork, artworkId);

router.post('/artworks/:slug/attributions', async (req, res) => {
  const e = await findEntity(BY_TYPE.artwork, req.params.slug);
  if (!e) return notFoundPage(req, res);
  try {
    await withTx(req.user, async (db) => attributions.add(db, e.id, await attributions.fromForm(db, req.body)));
  } catch (err) {
    const text = attributions.errorText(err) || friendly(err);
    return send(req, res, { title: 'Add an attribution', status: 422, flash: { kind: 'error', text },
      body: html`<p><a href="/artworks/${e.slug}#attributions">← ${e.name}</a></p>
        ${attributions.listSection({ e, list: await attributions.list(adminPool, e.id), qs: await attributions.qualifiers(adminPool) })}` });
  }
  await touched(e.id);
  res.redirect(303, `/artworks/${e.slug}?done=attribution-added#attributions`);
});

router.get('/attributions/:id/edit', async (req, res) => {
  const x = await attributions.byId(adminPool, req.params.id);
  if (!x) return notFoundPage(req, res);
  send(req, res, { title: `Edit attribution — ${x.artwork_title}`, body: attributions.editPage({ x, qs: await attributions.qualifiers(adminPool) }) });
});

router.post('/attributions/:id', async (req, res) => {
  const x = await attributions.byId(adminPool, req.params.id);
  if (!x) return notFoundPage(req, res);
  try {
    await withTx(req.user, async (db) => attributions.update(db, x, await attributions.fromForm(db, req.body)));
  } catch (err) {
    return send(req, res, { title: 'Edit attribution', status: 422, flash: { kind: 'error', text: attributions.errorText(err) || friendly(err) },
      body: attributions.editPage({ x, qs: await attributions.qualifiers(adminPool), vals: req.body }) });
  }
  await touched(x.artwork_id);
  res.redirect(303, `/artworks/${x.artwork_slug}?done=attribution-saved#attributions`);
});

router.post('/attributions/:id/current', async (req, res) => {
  const x = await attributions.byId(adminPool, req.params.id);
  if (!x) return notFoundPage(req, res);
  await withTx(req.user, (db) => attributions.makeCurrent(db, x));
  await touched(x.artwork_id);
  res.redirect(303, `/artworks/${x.artwork_slug}?done=attribution-current#attributions`);
});

router.post('/attributions/:id/delete', async (req, res) => {
  const x = await attributions.byId(adminPool, req.params.id);
  if (!x) return notFoundPage(req, res);
  await withTx(req.user, (db) => attributions.remove(db, x.id));
  await touched(x.artwork_id);
  res.redirect(303, `/artworks/${x.artwork_slug}?done=attribution-removed#attributions`);
});

module.exports = router;
