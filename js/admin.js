import { CONFIG } from './config.js';
import { ANSWERS } from './answers.js';
import { createStore } from './store.js';
import { MapView, loadMapSvg } from './mapview.js';
import { PIN_KEYS, pinNumber, isPoint, leaderboard, countPlaced, countConfirmed, countAnswers } from './scoring.js';
import { $, h, showScreen, toast, newRoundId, timeAgo, TEAM_COLORS, initials } from './ui.js';

const SESSION_KEY = 'ihaa-guessr-admin';
const N = CONFIG.pinCount;
const TRUTH = '#16a34a';

const state = {
  store: null,
  map: null,
  game: null,
  teams: null, // live teams of the current round
  final: null, // locked snapshot
  answers: null, // published answers (after reveal)
  answerKey: null, // override saved from this page (database)
  filter: 'all', // 'all' | 'p1'..'pN'
  onlyTeam: null,
  showKey: false,
  showTeams: true,
  draft: null, // answer key being edited
  editPin: 'p1',
  roundUnsubs: [],
};

// ------------------------------------------------------------------ login
$('#login-form').addEventListener('submit', (e) => {
  e.preventDefault();
  if ($('#pw').value === CONFIG.adminPassword) {
    sessionStorage.setItem(SESSION_KEY, '1');
    start();
  } else {
    $('#login-msg').hidden = false;
    $('#pw').select();
  }
});
$('#btn-logout').addEventListener('click', () => {
  sessionStorage.removeItem(SESSION_KEY);
  location.reload();
});
if (sessionStorage.getItem(SESSION_KEY) === '1') start();
else $('#pw').focus();

async function start() {
  showScreen('screen-loading');
  try {
    state.store = await createStore();
  } catch (e) {
    return fatal('Could not connect to the database.', e);
  }
  let svg;
  try {
    svg = await loadMapSvg();
  } catch (e) {
    return fatal('Could not load the campus map.', e);
  }
  showScreen('screen-admin');
  state.map = new MapView($('#map'), svg, { onTapAnywhere: onMapTap });
  bindUi();
  $('#demo-badge').hidden = state.store.mode !== 'local';
  state.store.onConnection((ok) => $('#conn').classList.toggle('off', !ok));
  state.store.own?.('game');
  state.store.own?.('answerKey');
  state.store.watch('answerKey', (v) => {
    state.answerKey = v;
    render();
  });
  state.store.watch('game', onGame);
  setInterval(renderTeams, 5000);
}

function fatal(msg, err) {
  console.error(err);
  $('#error-text').textContent = msg;
  showScreen('screen-error');
}

function bindUi() {
  const sel = $('#pin-filter');
  sel.append(h('option', { value: 'all' }, 'All pins'), ...PIN_KEYS.map((k) => h('option', { value: k }, `Pin ${pinNumber(k)} only`)));
  sel.addEventListener('change', () => {
    state.filter = sel.value;
    renderMap(true);
  });
  $('#show-teams').addEventListener('change', (e) => {
    state.showTeams = e.target.checked;
    renderMap();
  });
  $('#show-key').addEventListener('change', (e) => {
    state.showKey = e.target.checked;
    renderMap();
  });
  for (const b of document.querySelectorAll('[data-zoom]')) {
    b.addEventListener('click', () => {
      const z = b.dataset.zoom;
      if (z === 'in') state.map.zoomBy(1.6);
      else if (z === 'out') state.map.zoomBy(1 / 1.6);
      else state.map.fit(true);
    });
  }
  $('#btn-end').addEventListener('click', endGame);
  $('#btn-reveal').addEventListener('click', reveal);
  $('#btn-reopen').addEventListener('click', reopen);
  $('#btn-reset').addEventListener('click', resetGame);
  $('#btn-key-edit').addEventListener('click', startEditKey);
  $('#btn-key-save').addEventListener('click', saveKey);
  $('#btn-key-cancel').addEventListener('click', () => {
    state.draft = null;
    render();
  });
  $('#btn-key-file').addEventListener('click', async () => {
    if (!confirm('Forget the answer key saved from this page and use js/answers.js again?')) return;
    await state.store.set('answerKey', null);
    toast('Using js/answers.js');
  });
}

// ------------------------------------------------------------------ data
function onGame(game) {
  if (!game || !game.roundId) {
    // nothing on the server yet: wait for "Start the game"
    state.roundUnsubs.forEach((u) => u());
    state.roundUnsubs = [];
    state.game = null;
    state.teams = state.final = state.answers = null;
    render();
    return;
  }
  const roundChanged = !state.game || state.game.roundId !== game.roundId;
  state.game = game;
  if (roundChanged) {
    state.roundUnsubs.forEach((u) => u());
    state.teams = state.final = state.answers = null;
    state.onlyTeam = null;
    const rid = game.roundId;
    state.store.own?.(`rounds/${rid}/final`);
    state.store.own?.(`rounds/${rid}/answers`);
    state.roundUnsubs = [
      state.store.watch(`rounds/${rid}/teams`, (v) => { state.teams = v; render(); }),
      state.store.watch(`rounds/${rid}/final`, (v) => { state.final = v; render(); }),
      state.store.watch(`rounds/${rid}/answers`, (v) => { state.answers = v; render(); }),
    ];
  }
  if (game.status === 'revealed' && !state.showKey) {
    state.showKey = true;
    $('#show-key').checked = true;
  }
  render();
}

const status = () => state.game?.status || 'playing';
const roundPath = (p) => `rounds/${state.game.roundId}/${p}`;

/** The teams to show: the locked snapshot once the game has ended. */
function teamsShown() {
  if (status() !== 'playing' && state.final) return state.final;
  return state.teams || {};
}

function normaliseKey(src) {
  const out = {};
  for (const k of PIN_KEYS) {
    const p = src?.[k];
    if (isPoint(p)) out[k] = { x: +p.x, y: +p.y, ...(p.label ? { label: String(p.label) } : {}) };
  }
  return out;
}

function effectiveKey() {
  return normaliseKey(state.answerKey || ANSWERS);
}

function teamOrder(teams) {
  return Object.entries(teams || {})
    .sort((a, b) => (a[1]?.joinedAt || 0) - (b[1]?.joinedAt || 0) || a[0].localeCompare(b[0]))
    .map(([id]) => id);
}

function teamColor(id) {
  const all = teamOrder({ ...(state.teams || {}), ...(state.final || {}) });
  const i = Math.max(0, all.indexOf(id));
  return TEAM_COLORS[i % TEAM_COLORS.length];
}

// ------------------------------------------------------------------ actions
async function endGame() {
  const n = Object.keys(state.teams || {}).length;
  if (!confirm(`End the game for all ${n} team(s) and lock in their answers now?`)) return;
  try {
    // 1) close the game – phones stop sending pin changes
    await state.store.update('game', { status: 'ended', endedAt: Date.now() });
    // 2) let pin changes that were already on their way arrive, then register what every team has
    await new Promise((r) => setTimeout(r, 1200));
    const teams = (await state.store.get(roundPath('teams'))) || {};
    await state.store.set(roundPath('final'), teams);
    toast(`Game ended – answers of ${Object.keys(teams).length} team(s) locked in.`);
  } catch (e) {
    console.error(e);
    toast('Could not end the game: ' + e.message, 5000);
  }
}

async function reveal() {
  const key = effectiveKey();
  const n = countAnswers(key);
  if (n === 0) return toast('The answer key is empty – add the answers first.', 4000);
  const again = status() === 'revealed';
  const msg = again
    ? 'Send the current answer key to all players again (scores will be recalculated)?'
    : n < N
      ? `The answer key only has ${n} of ${N} pins (missing pins are not scored). Reveal anyway?`
      : 'Reveal the answers and scores to everybody?';
  if (!confirm(msg)) return;
  try {
    await state.store.set(roundPath('answers'), key);
    if (!again) await state.store.update('game', { status: 'revealed', revealedAt: Date.now() });
    state.filter = 'all';
    $('#pin-filter').value = 'all';
    toast(again ? 'Answer key re-sent.' : '🎉 Answers revealed!');
  } catch (e) {
    console.error(e);
    toast('Could not reveal: ' + e.message, 5000);
  }
}

async function reopen() {
  if (!confirm('Re-open the game? Teams can move their pins again, and you will need to end the game again.')) return;
  await state.store.update('game', { status: 'playing', endedAt: null });
  await state.store.set(roundPath('final'), null);
  toast('Game re-opened.');
}

async function resetGame() {
  const old = state.game;
  const oldTeamIds = Object.keys(state.teams || {});
  if (old) {
    const txt = 'Start a NEW game?\n\nAll players are sent back to the "team name" screen and start from pin 1. The current teams and results are cleared.';
    if (!confirm(txt)) return;
  }
  await state.store.set('game', { roundId: newRoundId(), status: 'playing', startedAt: Date.now() });
  state.showKey = false;
  $('#show-key').checked = false;
  toast(old ? 'New game started.' : 'The game is open – players can join now!');
  if (old) {
    // tidy up the previous round (best effort; Firebase keeps old rounds)
    const clear = { [`rounds/${old.roundId}/final`]: null, [`rounds/${old.roundId}/answers`]: null };
    for (const id of oldTeamIds) clear[`rounds/${old.roundId}/teams/${id}`] = null;
    // after the phones have switched to the new game
    setTimeout(() => state.store.update('', clear).catch(() => {}), 3000);
  }
}

function startEditKey() {
  state.draft = effectiveKey();
  state.editPin = PIN_KEYS.find((k) => !isPoint(state.draft[k])) || 'p1';
  state.filter = 'all';
  $('#pin-filter').value = 'all';
  render();
}

async function saveKey() {
  const key = normaliseKey(state.draft);
  await state.store.set('answerKey', Object.keys(key).length ? key : null);
  state.draft = null;
  toast(`Answer key saved (${countAnswers(key)}/${N} pins).`);
  if (status() === 'revealed') toast('Saved. Press "Re-send answer key" to update the players.', 4000);
}

function onMapTap(pt) {
  $('#coord').textContent = `x ${pt.x.toFixed(1)} · y ${pt.y.toFixed(1)}`;
  if (!state.draft) return;
  if (!state.map.inBounds(pt)) return;
  const old = state.draft[state.editPin];
  state.draft[state.editPin] = { ...pt, ...(old?.label ? { label: old.label } : {}) };
  const next = PIN_KEYS.find((k) => !isPoint(state.draft[k]));
  if (next) state.editPin = next;
  render();
}

// ------------------------------------------------------------------ rendering
function render() {
  if (!state.map) return;
  renderStatus();
  renderTeams();
  renderKey();
  renderMap();
}

function renderStatus() {
  if (!state.game) {
    const pill = $('#status-pill');
    pill.textContent = '○ Not started';
    pill.dataset.state = 'ended';
    $('#stats').replaceChildren();
    $('#btn-end').hidden = $('#btn-reveal').hidden = $('#btn-reopen').hidden = true;
    $('#btn-reset').textContent = 'Start the game';
    $('#btn-reset').className = 'btn btn-success btn-block';
    $('#game-hint').textContent = 'Players see a "waiting" screen until you start the game. Start it when everybody is ready to join.';
    return;
  }
  $('#btn-reset').textContent = 'Start a new game…';
  $('#btn-reset').className = 'btn btn-ghost btn-block';
  const st = status();
  const pill = $('#status-pill');
  pill.textContent = { playing: '● Playing', ended: '🔒 Ended – answers locked', revealed: '🎉 Answers revealed' }[st] || st;
  pill.dataset.state = st;

  const teams = teamsShown();
  const ids = Object.keys(teams);
  const pins = ids.reduce((s, id) => s + countPlaced(teams[id]), 0);
  $('#stats').replaceChildren(
    stat(ids.length, 'teams'),
    stat(pins, 'pins placed'),
    stat(ids.filter((id) => countConfirmed(teams[id]) === N).length, 'finished'),
  );

  $('#btn-end').hidden = st !== 'playing';
  $('#btn-reveal').hidden = st === 'playing';
  $('#btn-reveal').textContent = st === 'revealed' ? 'Re-send answer key' : 'Reveal answers';
  $('#btn-reveal').classList.toggle('btn-success', st !== 'revealed');
  $('#btn-reopen').hidden = st !== 'ended';

  const hint = {
    playing: 'Teams are placing pins. "End game" locks in every team’s pins exactly as they are now.',
    ended: 'Answers are locked. Press "Reveal answers" to show the right answers and scores on every phone.',
    revealed: 'Players now see the answers, their score and the leaderboard.',
  }[st];
  const demo = state.store.mode === 'local' ? ' (Demo mode: only this browser sees the game.)' : '';
  $('#game-hint').textContent = hint + demo;
}

function stat(value, label) {
  return h('div', { class: 'stat' }, h('b', {}, String(value)), h('span', {}, label));
}

function renderTeams() {
  if (!state.game) {
    $('#team-count').textContent = '';
    $('#teams').replaceChildren(h('p', { class: 'muted' }, 'The game has not been started yet.'));
    return;
  }
  const st = status();
  const teams = teamsShown();
  const ids = Object.keys(teams);
  $('#team-count').textContent = ids.length ? `(${ids.length})` : '';
  const box = $('#teams');
  if (!ids.length) {
    box.replaceChildren(h('p', { class: 'muted' }, 'No teams yet. Players join at the main page.'));
    return;
  }
  const revealed = st === 'revealed';
  const board = revealed ? leaderboard(teams, state.answers || {}) : null;
  const order = revealed ? board.map((r) => r.id) : teamOrder(teams);
  const byId = Object.fromEntries((board || []).map((r) => [r.id, r]));

  const head = h('tr', {}, h('th', {}, revealed ? '#' : ''), h('th', {}, 'Team'), h('th', {}, 'Pins'), revealed ? h('th', {}, 'Score') : h('th', {}, 'At'), revealed ? null : h('th', {}, 'Seen'));
  const rows = order.map((id) => {
    const t = teams[id] || {};
    const cur = t.current === 'done' ? '✓' : t.current ? `#${pinNumber(t.current)}` : '–';
    return h(
      'tr',
      { class: state.onlyTeam === id ? 'active' : '', onclick: () => { state.onlyTeam = state.onlyTeam === id ? null : id; renderTeams(); renderMap(true); } },
      h('td', {}, revealed ? `${byId[id].rank}.` : h('span', { class: 'dot', style: { background: teamColor(id) } })),
      h('td', { class: 'name' }, revealed ? h('span', { class: 'dot', style: { background: teamColor(id) } }) : null, t.name || id),
      h('td', {}, `${countPlaced(t)}/${N}`),
      revealed ? h('td', {}, h('b', {}, String(byId[id].total))) : h('td', {}, st === 'playing' ? cur : '🔒'),
      revealed ? null : h('td', { class: 'muted' }, timeAgo(t.updatedAt)),
    );
  });
  box.replaceChildren(h('table', { class: 'teams' }, h('thead', {}, head), h('tbody', {}, rows)));
}

function renderKey() {
  const editing = !!state.draft;
  const key = editing ? state.draft : effectiveKey();
  const n = countAnswers(key);
  const source = state.answerKey ? 'the key saved from this page' : 'js/answers.js';
  $('#key-status').textContent = editing
    ? `Editing: pick a number, then tap the map. ${n}/${N} set.`
    : `Using ${source} · ${n}/${N} pins set.` + (n < N ? ' ⚠ Incomplete.' : '');
  $('#key-status').classList.toggle('warn', !editing && n < N);

  $('#key-list').replaceChildren(
    ...PIN_KEYS.map((k) => {
      const p = key[k];
      return h(
        'li',
        {
          class: [editing && state.editPin === k ? 'active' : '', editing ? 'editable' : ''].join(' '),
          onclick: editing ? () => { state.editPin = k; render(); } : () => { if (isPoint(p)) { state.map.focusPoints([p], { minWidth: 300 }); } },
        },
        h('span', { class: 'num' }, String(pinNumber(k))),
        h('span', { class: 'xy' }, isPoint(p) ? `${p.x.toFixed(0)}, ${p.y.toFixed(0)}` : 'not set'),
        p?.label ? h('span', { class: 'muted' }, p.label) : null,
      );
    }),
  );
  $('#btn-key-edit').hidden = editing;
  $('#btn-key-save').hidden = !editing;
  $('#btn-key-cancel').hidden = !editing;
  $('#btn-key-file').hidden = editing || !state.answerKey;

  const banner = $('#edit-banner');
  banner.hidden = !editing;
  if (editing) banner.textContent = `Answer key: tap the map to place answer ${pinNumber(state.editPin)}`;
}

function renderMap(refocus = false) {
  if (!state.map) return;
  const markers = [];
  const lines = [];

  if (state.draft) {
    for (const k of PIN_KEYS) {
      const p = state.draft[k];
      if (isPoint(p)) markers.push({ type: 'truth', x: p.x, y: p.y, color: TRUTH, label: pinNumber(k), scale: k === state.editPin ? 1.35 : 1, dim: k !== state.editPin });
    }
    state.map.setOverlays(markers, lines);
    return;
  }

  const teams = teamsShown();
  const keys = state.filter === 'all' ? PIN_KEYS : [state.filter];
  const key = status() === 'revealed' && state.answers ? state.answers : effectiveKey();
  const single = state.filter !== 'all' || !!state.onlyTeam;
  const focusPts = [];

  if (state.showTeams) {
    for (const id of teamOrder(teams)) {
      if (state.onlyTeam && state.onlyTeam !== id) continue;
      const t = teams[id];
      for (const k of keys) {
        const p = t?.pins?.[k];
        if (!isPoint(p)) continue;
        const label = state.filter === 'all' ? pinNumber(k) : initials(t.name);
        markers.push({ type: 'pin', x: p.x, y: p.y, color: teamColor(id), label, title: `${t.name} · pin ${pinNumber(k)}` });
        focusPts.push(p);
        const a = key[k];
        if (state.showKey && single && isPoint(a)) lines.push({ x1: p.x, y1: p.y, x2: a.x, y2: a.y, color: teamColor(id), dashed: true, width: 2, opacity: 0.7 });
      }
    }
  }
  if (state.showKey) {
    for (const k of keys) {
      const a = key[k];
      if (!isPoint(a)) continue;
      markers.push({ type: 'truth', x: a.x, y: a.y, color: TRUTH, label: pinNumber(k), scale: 1.1, title: a.label ? `Answer ${pinNumber(k)}: ${a.label}` : `Answer ${pinNumber(k)}` });
      focusPts.push(a);
    }
  }
  state.map.setOverlays(markers, lines);
  if (refocus) {
    if (single && focusPts.length) state.map.focusPoints(focusPts, { minWidth: 300 });
    else state.map.fit(true);
  }
}
