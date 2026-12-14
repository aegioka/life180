import { books, reference } from './books.js';
import { planFor } from './plan.js?v=testament-order';
import { nivEnabled, setupScripture } from './scripture.js?v=chapter-follow';
import { cloudConfigured, connectCloud } from './cloud.js';
import {
  currentDayPatch, formatDate, localToday, makeSchedule, normalizeProgress, progressFor, reschedule,
  TOTAL_DAYS, validDate,
} from './schedule.js?v=testament-order';

const app = document.querySelector('#app');
const dialog = document.querySelector('#dialog');
const accountButton = document.querySelector('#account-button');
const announcement = document.querySelector('#announcement');
const keyPrefix = 'life180-v1:';
let user = null;
let cloud;
let syncSession;
let cloudMessage = cloudConfigured ? 'Connecting to Google sign-in…' : 'Google sign-in requires site setup. Guest progress is saved in this browser.';
let storageMessage = '';
let filter = 'all';
let today = localToday();
let progress = readLocal('guest');

function readStored(key) {
  try {
    return JSON.parse(localStorage.getItem(keyPrefix + key));
  } catch {
    return null;
  }
}

function readLocal(owner) {
  return normalizeProgress(readStored(owner));
}

function writeStored(key, data) {
  try {
    localStorage.setItem(keyPrefix + key, JSON.stringify(data));
    return true;
  } catch {
    return false;
  }
}

function cacheLocal() {
  const saved = writeStored(user?.uid ?? 'guest', progress);
  storageMessage = saved ? '' : 'This browser could not save a local copy of your progress.';
}

function mergeProgress(base, patch) {
  const merged = { ...base, ...patch };
  if (base.checks || patch.checks) merged.checks = { ...base.checks, ...patch.checks };
  return merged;
}

function save(patch) {
  if (syncSession) {
    syncSession.pending = mergeProgress(syncSession.pending, patch);
    writeStored('pending:' + syncSession.uid, syncSession.pending);
    cloudMessage = 'Changes saved here. Waiting to sync…';
  }
  progress = mergeProgress(progress, patch);
  cacheLocal();
  render({ preserveReader: true });
  if (syncSession) void flushProgress(syncSession);
}

async function flushProgress(session) {
  if (!cloud || session !== syncSession || session.writing || !Object.keys(session.pending).length) return;
  session.writing = true;
  cloudMessage = 'Changes saved here. Waiting to sync…';
  refreshAccount();
  const sent = session.pending;
  try {
    await cloud.save(session.uid, sent);
  } catch (error) {
    session.writing = false;
    if (session === syncSession) syncError(error);
    return;
  }

  if (session !== syncSession) return;
  session.writing = false;
  const remaining = {};
  if (session.pending.schedule && session.pending.schedule !== sent.schedule) remaining.schedule = session.pending.schedule;
  const checks = Object.entries(session.pending.checks ?? {}).filter(([day, checked]) => sent.checks?.[day] !== checked);
  if (checks.length) remaining.checks = Object.fromEntries(checks);
  session.pending = remaining;
  writeStored('pending:' + session.uid, remaining);
  cloudMessage = Object.keys(remaining).length ? 'Changes saved here. Waiting to sync…' : 'Progress synced.';
  refreshAccount();
  void flushProgress(session);
}

function syncError(error) {
  console.error('Life180 sync:', error.code ?? error.message);
  cloudMessage = 'Cloud sync is unavailable. Progress is saved in this browser when local storage is available.';
  refreshAccount();
}

function refreshAccount() {
  const status = dialog.querySelector('#cloud-status');
  if (status) status.textContent = cloudMessage;
  const visibleStatus = app.querySelector('#visible-sync-status');
  if (visibleStatus) visibleStatus.textContent = user ? cloudMessage : '';
}

if (cloudConfigured) {
  connectCloud(nextUser => {
    user = nextUser;
    syncSession = user ? { uid: user.uid, pending: readStored('pending:' + user.uid) ?? {}, ready: false, writing: false } : null;
    progress = readLocal(user?.uid ?? 'guest');
    if (syncSession) progress = mergeProgress(progress, syncSession.pending);
    cloudMessage = user ? 'Using this browser’s progress while cloud sync connects.' : 'Guest progress is saved in this browser.';
    if (dialog.open && ['account', 'restart'].includes(dialog.dataset.kind)) dialog.close();
    render({ preserveReader: true });
    if (syncSession) void flushProgress(syncSession);
  }, (uid, data, metadata) => {
    const session = syncSession;
    if (session?.uid !== uid) return;
    session.ready = true;
    const previous = progress;
    const remote = normalizeProgress(data);
    const base = metadata.fromCache
      ? mergeProgress(progress, { ...(remote.schedule ? { schedule: remote.schedule } : {}), checks: remote.checks })
      : remote;
    progress = mergeProgress(base, session.pending);
    cacheLocal();
    cloudMessage = metadata.hasPendingWrites || Object.keys(session.pending).length ? 'Changes saved here. Waiting to sync…'
      : metadata.fromCache ? 'Showing this browser’s progress while cloud sync connects.' : 'Progress synced.';
    if (JSON.stringify(previous) !== JSON.stringify(progress)) render({ preserveReader: true });
    else refreshAccount();
  }, syncError).then(connection => {
    cloud = connection;
    const signIn = dialog.querySelector('[data-action="sign-in"]');
    if (signIn) signIn.disabled = false;
    if (syncSession) void flushProgress(syncSession);
  }).catch(syncError);

  window.addEventListener('online', () => {
    if (syncSession) void flushProgress(syncSession);
  });
}

function route() {
  const hash = location.hash;
  if (hash === '#progress') return { view: 'progress' };
  const day = Number(/^#day\/(\d+)$/.exec(hash)?.[1]);
  if (day >= 1 && day <= TOTAL_DAYS) return { view: 'day', day };
  return { view: 'today' };
}

function hero(title, description = '') {
  return `<section class="hero"><div class="container hero-inner">
    <span class="eyebrow">The Bible in 180 days</span><h1>${title}</h1>${description}
  </div></section>`;
}

function introduction() {
  return `<p class="intro-copy">Dr. Charlie Weir, a lead pastor at Gateway Franklin, developed Life180 to help people immerse themselves in Scripture. By reading the whole Bible in 180 days, the plan invites you to let God turn your life around through his Word. <a href="https://www.gatewayfranklin.com/">Explore Gateway Franklin’s ministries</a>.</p>`;
}

function render({ preserveReader = false } = {}) {
  const currentRoute = route();
  const stats = progressFor(progress, today);
  const plan = planFor(progress.schedule?.order);
  const day = plan[(currentRoute.day ?? stats.scheduledDay) - 1];
  const activeId = document.activeElement?.id;
  const listDay = document.activeElement?.dataset.check;
  const previousReader = preserveReader && app.querySelector('[data-reader-day="' + day.id + '"]');
  const previousOverview = preserveReader && app.querySelector('[data-overview-day="' + day.id + '"]');
  const scrollTop = previousReader ? previousReader.querySelector('.reader-scroll').scrollTop : 0;
  for (const [link, selected] of [
    ['today-link', currentRoute.view !== 'progress'], ['progress-link', currentRoute.view === 'progress'],
  ]) {
    const anchor = document.getElementById(link);
    if (selected) anchor.setAttribute('aria-current', 'page');
    else anchor.removeAttribute('aria-current');
  }
  accountButton.textContent = user ? 'Account ✓' : 'Account';
  if (!previousReader) app.querySelector('audio')?.pause();
  app.innerHTML = currentRoute.view === 'progress' ? progressPage(plan, stats) : readingPage(plan, day, currentRoute.view, stats);
  if (currentRoute.view !== 'progress') {
    if (previousReader) {
      app.querySelector('[data-reader-day]').replaceWith(previousReader);
      previousReader.querySelector('.reader-scroll').scrollTop = scrollTop;
    } else {
      setupScripture(app.querySelector('[data-reader-day]'), day);
    }
    if (previousOverview) app.querySelector('[data-overview-day]')?.replaceWith(previousOverview);
  }
  if (preserveReader && activeId && app.contains(document.getElementById(activeId))) {
    document.getElementById(activeId).focus({ preventScroll: true });
  } else if (listDay) {
    app.querySelector('[data-check="' + listDay + '"]')?.focus({ preventScroll: true });
  }
  refreshAccount();
}

function readingPage(plan, day, view, stats) {
  const { number, id } = day;
  const checked = progress.checks[id];
  const scheduledDate = progress.schedule?.dates[number - 1];
  const dateText = scheduledDate ? formatDate(scheduledDate, {
    weekday: 'long', month: 'long', day: 'numeric',
  }) : view === 'today' ? 'Preview the first reading' : 'Plan preview';
  const started = progress.schedule && progress.schedule.start <= today;
  const dayLabel = view === 'today' ? 'Today’s reading' : 'Day ' + number;
  return `<div class="container content reading-dashboard">
    <div class="dashboard-top">
      <section class="daily" aria-label="${dayLabel}">
        <div class="reading-heading">
          <span class="eyebrow">${dayLabel}</span><span class="testament-label">${day.section} · Day ${day.sectionDay}</span>
        </div>
        <div class="reading-title">
          <h1 class="reference">${day.passages.map(reference).join(' · ')}</h1>
          <p class="reading-meta">${dateText} <span aria-hidden="true">/</span> Day ${number} of ${TOTAL_DAYS}</p>
        </div>
        <div class="reading-actions">
          <button id="complete-button" class="button ${checked ? 'secondary' : 'gold-button'}" data-action="${progress.schedule ? 'complete' : 'start'}" data-day="${id}">
            ${checked ? '✓ Completed · Undo' : progress.schedule ? 'Mark Complete' : 'Start plan'}
          </button>
          ${view === 'day' ? `<button class="button quiet" data-action="set-current" data-day="${id}">Set as current day</button>` : ''}
          <button class="button quiet jump-reading" data-action="jump-reading">Read passage <span aria-hidden="true">↓</span></button>
        </div>
        ${progress.schedule && !started ? '<p class="notice small">Your plan starts ' + formatDate(progress.schedule.start) + '. You can preview the readings or get a head start.</p>' : ''}
        ${stats.completed === TOTAL_DAYS ? '<p class="notice">You finished all 180 readings.</p>' : ''}
      </section>
      ${progressCard(plan, stats)}
    </div>
    <div class="dashboard-study">
      <div class="stack">
        <section class="card reader" data-reader-day="${id}" aria-labelledby="reader-title">
          <div class="reader-heading">
            <div><span class="eyebrow">${nivEnabled ? 'New International Version (NIV11)' : 'World English Bible'}</span><h2 id="reader-title">Scripture</h2></div>
            <div class="chapter-navigation" aria-label="Reading chapter controls">
              <button class="button secondary" type="button" data-chapter-nav="previous" aria-label="Previous chapter" disabled>←</button>
              <select aria-label="Chapter" id="chapter-select"></select>
              <button class="button secondary" type="button" data-chapter-nav="next" aria-label="Next chapter" disabled>→</button>
              <span class="chapter-position" aria-live="polite"></span>
            </div>
          </div>
          ${nivEnabled ? `<section class="audio-panel" aria-labelledby="audio-title">
            <div><h3 id="audio-title">Listen to Scripture</h3><p>Anglicised NIV (NIVUK) · David Suchet</p></div>
            <div class="audio-options">
              <button class="button" type="button" data-play-chapter>Play chapter</button>
              <label class="follow-audio"><input type="checkbox" checked disabled> Auto-scroll with audio</label>
            </div>
            <audio controls controlslist="nodownload" preload="none" crossorigin="anonymous" hidden></audio>
            <p class="audio-status" role="status"></p>
            <p class="audio-copyright"></p>
            <a href="./scripture-copyright.html">Audio copyright</a>
          </section>` : ''}
          <div class="reader-scroll" id="reader-scroll" role="region" aria-label="Scripture reading" tabindex="0"><p>Loading Scripture…</p></div>
          ${nivEnabled ? '<p class="niv-copyright"></p>' : ''}
          <div class="reader-footer">
            ${nivEnabled ? '<a href="./scripture-copyright.html">Copyright</a><a href="https://api.bible/">Powered by API.Bible</a>' : '<span>Other translations</span>'}
            <a data-translation="esv" target="_blank" rel="noopener">ESV<span class="sr-only"> (new tab)</span></a>
            ${nivEnabled ? '' : '<a data-translation="niv" target="_blank" rel="noopener">NIV<span class="sr-only"> (new tab)</span></a>'}
          </div>
        </section>
        <nav class="day-links" aria-label="Reading days">
          ${number > 1 ? `<a href="#day/${number - 1}">← Previous day</a>` : '<span></span>'}
          ${number < TOTAL_DAYS ? `<a href="#day/${number + 1}">Next day →</a>` : ''}
        </nav>
      </div>
      <aside class="stack" aria-label="Study resources">
        ${overviewCard(day)}
        ${view === 'today' ? `<section class="about-plan"><h2>About Life180</h2>${introduction()}</section>` : ''}
      </aside>
    </div>
  </div>`;
}

function progressCard(plan, { completed, overdue, scheduledDay }) {
  const lastPending = plan.findLastIndex(day => !progress.checks[day.id]);
  const finish = progress.schedule?.dates[lastPending < 0 ? TOTAL_DAYS - 1 : lastPending];
  return `<section class="card card-inner side-card progress-card" aria-labelledby="progress-title">
    <h2 id="progress-title" class="side-title">Your progress</h2>
    <div class="small progress-label"><strong>${completed}</strong><span>of ${TOTAL_DAYS} readings complete</span></div>
    <progress max="${TOTAL_DAYS}" value="${completed}" aria-label="${completed} of ${TOTAL_DAYS} readings completed"></progress>
    <dl class="stats">
      <div><dt>Plan day</dt><dd>${scheduledDay} of ${TOTAL_DAYS}</dd></div>
      <div><dt>Plan finish</dt><dd>${finish ? formatDate(finish) : '—'}</dd></div>
    </dl>
    ${overdue.length ? `<p class="small missed">${overdue.length} missed ${overdue.length === 1 ? 'day' : 'days'}</p>` : ''}
    ${overdue.length ? `<button class="button secondary" data-action="reschedule">Reschedule missed days</button>
    <a class="button secondary" href="#day/${overdue[0]}">Read oldest missed day</a>` : ''}
    <a class="button" href="#progress">See Full Progress</a>
    ${progress.schedule ? '<button class="button secondary" data-action="restart">Restart plan</button>' : ''}
    ${storageMessage ? `<p class="small notice">${storageMessage}</p>` : ''}
    <p id="visible-sync-status" class="small muted" role="status"></p>
  </section>`;
}

function overviewCard(day) {
  const starts = day.passages.filter(passage => passage.first === 1);
  if (!starts.length) return '';
  const used = new Set();
  return `<section class="card card-inner side-card" data-overview-day="${day.id}" aria-labelledby="overview-title">
    <span class="eyebrow">BibleProject</span><h2 id="overview-title" class="side-title">Book overviews</h2>
    ${starts.map(({ book }) => {
      const { name, summary, videos } = books[book];
      return `<article class="overview"><h3>${name}</h3><p class="small muted">${summary}</p>
        ${videos.map((id, index) => {
          if (used.has(id)) return '<p class="small muted">Covered in the shared video above.</p>';
          used.add(id);
          const label = name + (videos.length > 1 ? ' · Part ' + (index + 1) : ' overview');
          return `<div class="video"><div class="video-player">
            <img src="https://i.ytimg.com/vi/${id}/mqdefault.jpg" loading="lazy" alt="">
            <button class="video-play" type="button" data-action="play" data-video="${id}" aria-label="Play ${label}">
              <span class="play-symbol" aria-hidden="true">▶</span>${label}
            </button></div>
            <a class="video-link" href="https://www.youtube.com/watch?v=${id}" target="_blank" rel="noopener">Watch ${label} on YouTube<span class="sr-only"> (new tab)</span></a></div>`;
        }).join('')}</article>`;
    }).join('')}
  </section>`;
}

function progressPage(plan, { completed, overdue, scheduledDay }) {
  const testaments = [...new Set(plan.map(day => day.section))];
  const missed = new Set(overdue);
  const filtered = plan.filter(({ number, id }) => filter === 'all'
    || (filter === 'missed' && missed.has(number))
    || (filter === 'complete' && progress.checks[id])
    || (filter === 'remaining' && !progress.checks[id]));
  return hero('Full reading plan', '<p>' + completed + ' of 180 readings completed · ' + overdue.length + ' missed</p>')
    + `<div class="container content progress-content">
      <div class="list-toolbar">
        <label for="progress-filter">Show
          <select class="filter" id="progress-filter">${[
            ['all', 'All 180 days'], ['remaining', 'Incomplete'], ['complete', 'Completed'], ['missed', 'Missed days'],
          ].map(([value, label]) => `<option value="${value}" ${filter === value ? 'selected' : ''}>${label}</option>`).join('')}</select>
        </label>
        ${progress.schedule
          ? '<button class="button secondary" data-action="restart">Restart plan</button>'
          : '<button class="button" data-action="start">Start plan</button>'}
        ${overdue.length ? '<button class="button secondary" data-action="reschedule">Reschedule missed days</button>' : ''}
        <a class="button" href="#today">Back to Today</a>
      </div>
      ${testaments.map(name => testamentCard(plan, filtered, name, scheduledDay, missed)).join('')}
      ${filtered.length ? '' : '<p>No readings match this filter.</p>'}
    </div>`;
}

function testamentCard(plan, filtered, name, scheduledDay, missed) {
  const days = filtered.filter(day => day.section === name);
  if (!days.length) return '';
  const testament = name === 'Old Testament' ? 'old' : 'new';
  const rowsPerColumn = testament === 'old' ? 35 : 20;
  const offset = plan.findIndex(day => day.section === name);
  const count = plan.filter(day => day.section === name).length;
  const start = progress.schedule?.dates[offset];
  const end = progress.schedule?.dates[offset + count - 1];
  const columns = Array.from({ length: count / rowsPerColumn }, (_, index) => {
    const first = index * rowsPerColumn + 1;
    const last = first + rowsPerColumn - 1;
    const rows = days.filter(day => day.sectionDay >= first && day.sectionDay <= last);
    if (!rows.length) return '';
    return `<table class="checklist">
      <caption class="sr-only">${name}, days ${first} through ${last}</caption>
      <thead><tr><th scope="col"><span class="sr-only">Complete</span></th><th scope="col">Day</th>
        <th scope="col">Book</th><th scope="col">Chapters</th></tr></thead>
      <tbody>${rows.map(day => checklistRow(day, scheduledDay, missed)).join('')}</tbody>
    </table>`;
  });
  return `<section class="plan-section ${testament}" aria-labelledby="${testament}-testament-title">
    <div class="plan-paper">
      <header class="plan-card-header">
        <h2 class="testament-title" id="${testament}-testament-title"><span class="sr-only">${name}, ${count} days</span>
          <span aria-hidden="true">${testament === 'old' ? 'OT' : 'NT'}<b>${count}</b></span>
        </h2>
        <dl class="card-dates">
          <div><dt>Start date</dt><dd>${start ? formatDate(start) : '—'}</dd></div>
          <div><dt>End date</dt><dd>${end ? formatDate(end) : '—'}</dd></div>
        </dl>
        <img class="card-logo" src="./assets/life180-logo.png" width="373" height="97" alt="Life180 Gateway Church">
      </header>
      <div class="checklist-columns">${columns.join('')}</div>
    </div>
  </section>`;
}

function checklistRow(day, scheduledDay, missed) {
  const date = progress.schedule?.dates[day.number - 1];
  const current = date === today && day.number === scheduledDay;
  const missedDay = missed.has(day.number);
  const title = day.passages.map(reference).join(' · ');
  const displayBook = day.passages.map(({ book }) => books[book].name).join(' / ');
  const chapters = day.passages.map(({ first, last }) => first === last ? first : first + '–' + last).join(', ');
  const classes = ['plan-row', current && 'current', missedDay && 'overdue',
    day.passages[0].first > 1 && 'continued'].filter(Boolean).join(' ');
  const dateLabel = date ? formatDate(date) + (missedDay ? ' · Missed' : '') : '';
  return `<tr class="${classes}"${date ? ` title="${dateLabel}"` : ''}>
    <td class="check-cell"><label class="check-target">
      <input type="checkbox" data-check="${day.id}" aria-label="Mark day ${day.number}, ${title}, complete" ${progress.checks[day.id] ? 'checked' : ''}>
      <span class="check-mark" aria-hidden="true"></span>
    </label></td>
    <td class="card-day">${day.sectionDay}</td>
    <td><a href="#day/${day.number}"${current ? ' aria-current="date"' : ''}>${displayBook}<span class="sr-only"> ${chapters}${dateLabel ? ', ' + dateLabel : ''}</span></a></td>
    <td class="card-chapters">${chapters}</td>
  </tr>`;
}

function showDialog(kind, markup) {
  dialog.dataset.kind = kind;
  dialog.innerHTML = markup;
  if (!dialog.open) dialog.showModal();
}

const closeButton = '<button type="button" data-action="close" class="button secondary">Close</button>';

function showStart({ readingId = 0, mode = 'start' } = {}) {
  const setCurrent = mode === 'current';
  const restart = mode === 'restart';
  const order = restart ? progress.schedule?.order : 'old-first';
  const title = restart ? 'Restart your Life180 plan' : setCurrent ? 'Set as current day' : 'Start your Life180 plan';
  const submit = restart ? 'Restart plan' : setCurrent ? 'Set as current day' : readingId ? 'Start and mark complete' : 'Start plan';
  showDialog(mode, `<h2 id="dialog-title">${title}</h2>
    <p>${setCurrent ? 'Earlier readings in the order you choose will be marked complete.' : 'Choose which testament to read first and when to begin.'}</p>
    ${restart ? `<p class="notice">Restarting clears all completed readings for ${user ? 'your signed-in account across devices' : 'your guest plan in this browser'}.</p>` : ''}
    <form id="start-form" data-reading-id="${readingId}">
      <label for="plan-order">Reading order</label>
      <select id="plan-order" class="filter" autofocus>
        <option value="old-first">Start with Old Testament</option>
        <option value="new-first" ${order === 'new-first' ? 'selected' : ''}>Start with New Testament</option>
      </select>
      ${setCurrent ? '' : `<label for="start-date">Start date</label>
        <input type="date" id="start-date" min="1900-01-01" max="9899-12-31" value="${localToday()}" required>`}
      <p id="date-error" class="small" role="alert"></p>
      <div class="dialog-actions">${restart ? '<button type="button" data-action="close" class="button secondary">Cancel</button>' : closeButton}<button class="button" type="submit">${submit}</button></div>
    </form>`);
}

function showCurrentDay(id) {
  if (!progress.schedule) return showStart({ readingId: id, mode: 'current' });
  const plan = planFor(progress.schedule.order);
  const day = plan.find(reading => reading.id === id);
  const { number } = day;
  const reading = day.passages.map(reference).join(' · ');
  const completedEarly = plan.slice(0, number - 1).filter(day => !progress.checks[day.id]).length;
  const completionText = completedEarly
    ? `This will check off ${completedEarly} earlier ${completedEarly === 1 ? 'reading' : 'readings'}.`
    : '';
  showDialog('current-day', `<h2 id="dialog-title">Set day ${number} as current?</h2>
    <p><strong>${reading}</strong> will be today’s reading. ${completionText} The rest of the plan will follow from today.</p>
    <div class="dialog-actions">${closeButton}<button class="button" data-action="confirm-current" data-day="${id}">Set as current day</button></div>`);
}

function showReschedule() {
  const plan = planFor(progress.schedule?.order);
  const { overdue } = progressFor(progress, today);
  if (!overdue.length) return;
  const updated = reschedule(progress, today);
  const lastPending = plan.findLastIndex(day => !progress.checks[day.id]);
  showDialog('reschedule', `<h2 id="dialog-title">Reschedule missed days</h2>
    <p>Your oldest unread assignment, <strong>${plan[overdue[0] - 1].passages.map(reference).join(' · ')}</strong>, will become today’s reading. Your checkmarks will carry over.</p>
    <p>New finish date <strong>${formatDate(updated.dates[lastPending])}</strong></p>
    <div class="dialog-actions">${closeButton}<button class="button" data-action="confirm-reschedule">Reschedule</button></div>`);
}

function showAccount() {
  const guest = readLocal('guest');
  const canImport = syncSession?.ready && (guest.schedule || Object.values(guest.checks).some(Boolean));
  showDialog('account', `<h2 id="dialog-title">Your account</h2>
    <p>${user ? 'You’re signed in with Google. Your Life180 progress can sync across devices.' : 'Sign in with Google on each device to sync your reading progress. You can also keep reading as a guest.'}</p>
    <p id="cloud-status" class="small muted" role="status"></p>
    ${syncSession && Object.keys(syncSession.pending).length ? '<p><button type="button" class="button secondary" data-action="retry-sync">Retry sync</button></p>' : ''}
    ${canImport ? '<p><button type="button" class="button secondary" data-action="import-guest">Bring in guest progress</button></p>' : ''}
    <div class="dialog-actions">${closeButton}
      ${user ? '<button type="button" class="button" data-action="sign-out">Sign out</button>'
        : cloudConfigured ? '<button type="button" class="button" data-action="sign-in"' + (cloud ? '' : ' disabled') + '>Sign in with Google</button>' : ''}
    </div>`);
  refreshAccount();
}

function updateCheck(id, checked) {
  const day = planFor(progress.schedule?.order).find(reading => reading.id === id).number;
  save({ checks: { [id]: checked } });
  announcement.textContent = 'Day ' + day + (checked ? ' marked complete.' : ' marked incomplete.');
}

document.addEventListener('click', async event => {
  const button = event.target.closest('button[data-action]');
  if (!button) return;
  const { action, day, video } = button.dataset;
  if (action === 'close') dialog.close();
  if (action === 'retry-sync' && syncSession) void flushProgress(syncSession);
  if (action === 'start') showStart();
  if (action === 'restart') showStart({ mode: 'restart' });
  if (action === 'jump-reading') {
    const reader = document.getElementById('reader-scroll');
    reader.closest('section').scrollIntoView({ block: 'start' });
    reader.focus({ preventScroll: true });
  }
  if (action === 'set-current') showCurrentDay(Number(day));
  if (action === 'confirm-current') {
    today = localToday();
    const order = progress.schedule?.order;
    const number = planFor(order).find(reading => reading.id === Number(day)).number;
    save(currentDayPatch(number, today, progress.checks, order));
    dialog.close();
    location.hash = '#today';
    announcement.textContent = 'Day ' + number + ' is now your current reading.';
  }
  if (action === 'reschedule') showReschedule();
  if (action === 'confirm-reschedule') {
    const schedule = reschedule(progress, today);
    if (schedule !== progress.schedule) save({ schedule });
    dialog.close();
    location.hash = '#today';
    announcement.textContent = 'Your reading schedule was updated.';
  }
  if (action === 'complete') updateCheck(Number(day), !progress.checks[day]);
  if (action === 'play') {
    const player = document.createElement('iframe');
    player.src = 'https://www.youtube-nocookie.com/embed/' + video + '?autoplay=1&playsinline=1';
    player.title = button.getAttribute('aria-label').replace(/^Play /, 'BibleProject: ');
    player.allow = 'autoplay; encrypted-media; picture-in-picture; fullscreen';
    player.allowFullscreen = true;
    player.referrerPolicy = 'strict-origin-when-cross-origin';
    button.parentElement.replaceChildren(player);
    player.focus();
  }
  if (action === 'import-guest') {
    const guest = readLocal('guest');
    const checks = Object.fromEntries(Object.entries(guest.checks).filter(([, checked]) => checked));
    const patch = {};
    if (Object.keys(checks).length) patch.checks = checks;
    if (!progress.schedule && guest.schedule) patch.schedule = guest.schedule;
    if (Object.keys(patch).length) save(patch);
    dialog.close();
    announcement.textContent = 'Guest progress added to your account.';
  }
  if (action === 'sign-in' || action === 'sign-out') {
    button.disabled = true;
    try {
      if (action === 'sign-in') await cloud.signIn();
      else await cloud.signOut();
    } catch (error) {
      const messages = {
        'auth/popup-closed-by-user': 'The Google sign-in window was closed. You can try again.',
        'auth/popup-blocked': 'Allow pop-ups for this site and try again.',
        'auth/unauthorized-domain': 'This site’s address must be authorized in Firebase before sign-in can work.',
      };
      cloudMessage = messages[error.code] ?? (action === 'sign-in' ? 'Google sign-in could not finish. Please try again.' : 'Sign-out could not finish. Please try again.');
      button.disabled = false;
      refreshAccount();
    }
  }
});

document.addEventListener('change', event => {
  const target = event.target;
  if (target.id === 'progress-filter') {
    filter = target.value;
    render({ preserveReader: true });
  }
  if (target.dataset.check) {
    const day = Number(target.dataset.check);
    if (progress.schedule) updateCheck(day, target.checked);
    else {
      target.checked = false;
      showStart({ readingId: day });
    }
  }
});

dialog.addEventListener('submit', event => {
  if (event.target.id !== 'start-form') return;
  event.preventDefault();
  today = localToday();
  const date = document.getElementById('start-date')?.value ?? today;
  const order = document.getElementById('plan-order').value;
  if (!validDate(date) || date > '9899-12-31') {
    document.getElementById('date-error').textContent = 'Choose a valid start date.';
    return;
  }
  const readingId = Number(event.target.dataset.readingId);
  const mode = dialog.dataset.kind;
  if (mode === 'restart') {
    // Send every unchecked value so the sync merge clears checkmarks from other devices too.
    const checks = Object.fromEntries(planFor(order).map(({ id }) => [id, false]));
    filter = 'all';
    save({ schedule: makeSchedule(date, order), checks });
    announcement.textContent = 'Your plan was restarted. All readings are unchecked.';
  } else if (mode === 'current') {
    const number = planFor(order).find(reading => reading.id === readingId).number;
    save(currentDayPatch(number, today, progress.checks, order));
    announcement.textContent = 'Day ' + number + ' is now your current reading.';
  } else {
    save({ schedule: makeSchedule(date, order), ...(readingId ? { checks: { [readingId]: true } } : {}) });
  }
  dialog.close();
  if (mode !== 'start' || !readingId) location.hash = '#today';
});

accountButton.addEventListener('click', showAccount);
window.addEventListener('hashchange', () => {
  render();
  window.scrollTo(0, 0);
  document.getElementById('main').focus({ preventScroll: true });
});
window.addEventListener('storage', event => {
  if (!user && event.key === keyPrefix + 'guest') {
    progress = readLocal('guest');
    render({ preserveReader: true });
  }
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden) return;
  const now = localToday();
  if (now !== today) {
    today = now;
    render();
  }
});
render();

