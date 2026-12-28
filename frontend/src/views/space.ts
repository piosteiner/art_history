// "Your space" (2026-12-28): everything of a logged-in visitor's own on one page — the cards due today, study sets,
// what's new in shared sets and chats, boards, exhibitions and the saved start-map views. Every number comes from the
// account's own routes (admin host /site/…); nothing here is stored anew.
import { getBoards, getExhibitions, getFriends, getMyViews, getSets, getSetStats, type StudySet } from '../api';
import { plural } from '../format';
import { html, render, type Html } from '../html';
import { loggedOutPage } from './account';
import { account } from '../account';
import { showError } from './common';

/** At most this many sets are asked for their plan of the day (one request each). */
const PLAN_SETS = 8;

export function spacePage(main: HTMLElement) {
  let live = true;
  render(main, html`<section class="page space"><h1>Your space</h1><p class="muted">Loading…</p></section>`);
  const load = () => Promise.all([getSets(), getBoards().catch(() => null), getExhibitions().catch(() => null), getMyViews().catch(() => null), getFriends().catch(() => null)]);
  // logged out (or not known to be logged in): the page asks to log in, without asking the admin host
  account().then((name) => (name ? load() : null))
    .then(async (got) => {
      if (!live) return;
      const [sets, boards, exhibitions, views, friends] = got ?? [null, null, null, null, null];
      if (!sets) {
        loggedOutPage(main, 'space', 'Your space', html`<p>Log in to see your study sets, boards, exhibitions and saved views in one place.</p>`);
        return;
      }
      const own = sets.sets;
      // the day's cards: due again + today's new ones, per set (Leitner plan, 220) — the most recently changed sets first
      const planned = [...own].sort((a, b) => b.updated_at.localeCompare(a.updated_at)).slice(0, PLAN_SETS);
      const plans = await Promise.all(planned.map((s) => getSetStats({ own: String(s.id) }).then((st) => ({ s, plan: st?.plan ?? null })).catch(() => ({ s, plan: null }))));
      if (!live) return;
      const due = plans.map(({ s, plan }) => ({
        s,
        n: Object.values(plan?.directions ?? {}).reduce((sum, d) => sum + (d?.due ?? 0) + (d?.new_left_today ?? 0), 0),
        exam: plan?.exam_on ? { on: plan.exam_on, days: plan.days_left } : null,
      })).filter((d) => d.n > 0);
      const total = due.reduce((sum, d) => sum + d.n, 0);
      const exam = due.map((d) => d.exam && { ...d.exam, set: d.s.name }).filter((x) => !!x).sort((a, b) => a.on.localeCompare(b.on))[0];
      const setHref = (s: StudySet) => `/sets/${String(s.id)}`;
      const news: Html[] = [
        ...sets.invitations.map((i) => html`<li><b>${i.creator ?? 'A friend'}</b> invited you to <a href="/sets">${i.name}</a></li>`),
        ...own.filter((s) => s.chat_unread).map((s) => html`<li>${plural(s.chat_unread!, 'unread message')} in <a href="${setHref(s)}">${s.name}</a></li>`),
        ...own.filter((s) => s.to_vote).map((s) => html`<li>${plural(s.to_vote!, 'proposal')} to vote on in <a href="${setHref(s)}">${s.name}</a></li>`),
        ...own.filter((s) => s.to_decide).map((s) => html`<li>${plural(s.to_decide!, 'proposal')} waiting for your decision in <a href="${setHref(s)}">${s.name}</a></li>`),
        ...(friends?.unread ? [html`<li>${plural(friends.unread, 'unread message')} from friends — <a href="/friends">Friends</a></li>`] : []),
      ];
      const list = <T>(items: T[] | null, line: (x: T) => Html, all: string, none: Html | string) => (items?.length
        ? html`<ul class="space-list">${items.slice(0, 5).map((x) => html`<li>${line(x)}</li>`)}</ul>${items.length > 5 ? html`<a href="${all}">All ${String(items.length)} →</a>` : html`<a href="${all}">Open →</a>`}`
        : html`<p class="muted">${none}</p>`);
      render(main, html`<section class="page space">
        <h1>Your space</h1>
        <p class="muted">Everything of yours in one place — only you see this page.</p>
        <div class="space-grid">
          <section class="space-card space-today"><h2>Today</h2>
            ${total ? html`<p class="space-big">${plural(total, 'card')} due</p>
              <p class="muted">in ${plural(due.length, 'set')}${exam ? html` · exam “${exam.set}” ${exam.days === 0 ? 'today' : exam.days === 1 ? 'tomorrow' : `in ${String(exam.days)} days`}` : ''}</p>
              <ul class="space-list">${due.map((d) => html`<li><a href="${setHref(d.s)}/study?cards=today">${d.s.name}</a> <span class="muted">· ${String(d.n)}</span></li>`)}</ul>`
              : html`<p class="space-big">Nothing due</p><p class="muted">${own.length ? 'All cards of your sets are learned for today.' : 'Make a study set to learn with index cards.'}</p>`}
          </section>
          <section class="space-card"><h2>Study sets</h2>
            ${list(own, (s) => html`<a href="${setHref(s)}">${s.name}</a> <span class="muted">· ${plural(s.count, 'entry', 'entries')}${s.role && s.role !== 'owner' ? ` · ${s.role}` : ''}</span>`, '/sets', html`None yet — <a href="/sets">make one</a> or <a href="/sets/shared">copy a shared set</a>.`)}
          </section>
          <section class="space-card space-news"><h2>What’s new</h2>
            ${news.length ? html`<ul class="space-list">${news}</ul>` : html`<p class="muted">Nothing new in your sets and chats.</p>`}
          </section>
          <section class="space-card"><h2>Boards</h2>
            ${list(boards, (b) => html`<a href="/boards/${b.id}">${b.title}</a> <span class="muted">· ${plural(b.node_count, 'card')}</span>`, '/boards', html`None yet — <a href="/boards">start a board</a>.`)}
          </section>
          <section class="space-card"><h2>Exhibitions</h2>
            ${list(exhibitions, (x) => html`<a href="/exhibitions/${x.id}">${x.title}</a> <span class="muted">· ${plural(x.work_count, 'work')}</span>`, '/exhibitions', html`None yet — <a href="/exhibitions">plan one</a>.`)}
          </section>
          <section class="space-card"><h2>Saved map views</h2>
            ${list(views, (v) => html`<a href="/?mine=${v.id}">${v.name}</a>`, '/', 'Save a view of the start map to find it here.')}
          </section>
        </div>
      </section>`);
    })
    .catch((err) => live && showError(main, err));
  return () => { live = false; };
}
