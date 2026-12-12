import { CONFIG } from './config.js';
import { createStore } from './store.js';
import { MapView, loadMapSvg } from './mapview.js';
import { PIN_KEYS, pinNumber, isPoint, teamScores, leaderboard, countPlaced } from './scoring.js';
import { $, h, showScreen, toast, makeTeamId } from './ui.js';

const ME_KEY = 'ihaa-guessr-player';
const N = CONFIG.pinCount;
const COLOR = { current: '#f97316', confirmed: '#2563eb', placed: '#60a5fa', truth: '#16a34a', line: '#1f2430' };

const state = {
  store: null,
  map: null,
  game: null, // { roundId, status: 'playing' | 'ended' | 'revealed' }
  me: loadMe(), // { roundId, teamId, name }
  team: null, // live team document
  final: null, // snapshot of all teams, taken when the game was ended
  answers: null, // answer key, published on reveal
  focus: null, // pin key focused in the results
  roundUnsubs: [],
  teamUnsub: null,
  hintHidden: false,
};

// ------------------------------------------------------------------ boot
init();

async function init() {
  try {
    state.store = await createStore();
  } catch (e) {
    return fatal('Could not connect to the game. Check your internet connection and reload.', e);
  }
  let svg;
  try {
    svg = await loadMapSvg();
  } catch (e) {
    return fatal('Could not load the campus map. Please reload.', e);
  }
  state.map = new MapView($('#map'), svg, { onTap: onMapTap });

  $('#join-form').addEventListener('submit', onJoin);
  $('#btn-back').addEventListener('click', onBack);
  $('#btn-confirm').addEventListener('click', onConfirm);
  for (const b of document.querySelectorAll('[data-zoom]')) {
    b.addEventListener('click', () => {
      const z = b.dataset.zoom;
      if (z === 'in') state.map.zoomBy(1.6);
      else if (z === 'out') state.map.zoomBy(1 / 1.6);
      else state.map.fit(true);
    });
  }
  const demo = state.store.mode === 'local';
  $('#demo-badge').hidden = !demo;
  $('#demo-note').hidden = !demo;
  state.store.onConnection((ok) => $('#conn').classList.toggle('off', !ok));
  state.store.watch('game', onGame);
}

function fatal(msg, err) {
  console.error(err);
  $('#error-text').textContent = msg;
  showScreen('screen-error');
}

// ------------------------------------------------------------------ local identity
function loadMe() {
  try {
    return JSON.parse(localStorage.getItem(ME_KEY));
  } catch {
    return null;
  }
}

function saveMe(me) {
  state.me = me;
  if (me) localStorage.setItem(ME_KEY, JSON.stringify(me));
  else {
    localStorage.removeItem(ME_KEY);
    localStorage.removeItem('ihaa-guessr-team-backup');
  }
}

const teamPath = () => `rounds/${state.me.roundId}/teams/${state.me.teamId}`;

// ------------------------------------------------------------------ data flow
function onGame(game) {
  state.gameLoaded = true;
  if (!game || !game.roundId) {
    // no game yet – the game master starts it from the admin page
    state.game = null;
    render();
    return;
  }
  const roundChanged = !state.game || state.game.roundId !== game.roundId;
  const statusChanged = !state.game || state.game.status !== game.status;
  state.game = game;
  if (roundChanged) bindRound();
  if (statusChanged && !roundChanged) {
    if (game.status === 'ended') {
      toast("⏱ Time's up! Your answers are locked in.", 3500);
      navigator.vibrate?.([60, 60, 60]);
    } else if (game.status === 'revealed') {
      toast('🎉 The answers are revealed!', 3000);
      state.focus = null;
    } else if (game.status === 'playing') {
      toast('The game is open again – you can move your pins.', 3000);
    }
  }
  render();
}

function bindRound() {
  state.roundUnsubs.forEach((u) => u());
  state.roundUnsubs = [];
  if (state.teamUnsub) state.teamUnsub();
  state.teamUnsub = null;
  state.team = null;
  state.final = null;
  state.answers = null;
  state.focus = null;

  const rid = state.game.roundId;
  if (state.me && state.me.roundId !== rid) saveMe(null); // a new game was started
  state.roundUnsubs.push(state.store.watch(`rounds/${rid}/final`, (v) => { state.final = v; render(); }));
  state.roundUnsubs.push(state.store.watch(`rounds/${rid}/answers`, (v) => { state.answers = v; render(); }));
  if (state.me) watchTeam();
  state.map?.fit();
}

function watchTeam() {
  if (state.teamUnsub) state.teamUnsub();
  state.teamLoaded = false;
  const path = teamPath();
  state.store.own?.(path);
  state.teamUnsub = state.store.watch(path, (t) => {
    state.teamLoaded = true;
    if (t) {
      saveBackup(t);
    } else {
      const backup = loadBackup();
      if (backup) {
        // the server lost our pins (e.g. it restarted) – put back this phone's copy
        t = backup;
        state.store.set(path, backup).catch(console.error);
      } else {
        // team no longer exists -> back to the join screen
        if (state.teamUnsub) state.teamUnsub();
        state.teamUnsub = null;
        saveMe(null);
      }
    }
    state.team = t;
    render();
  });
}

const BACKUP_KEY = 'ihaa-guessr-team-backup';

function saveBackup(doc) {
  if (!state.me) return;
  localStorage.setItem(BACKUP_KEY, JSON.stringify({ roundId: state.me.roundId, teamId: state.me.teamId, doc }));
}

function loadBackup() {
  try {
    const b = JSON.parse(localStorage.getItem(BACKUP_KEY));
    if (b && state.me && b.roundId === state.me.roundId && b.teamId === state.me.teamId && b.doc) return b.doc;
  } catch {}
  return null;
}

async function onJoin(e) {
  e.preventDefault();
  const input = $('#team-name');
  const name = input.value.trim().replace(/\s+/g, ' ').slice(0, 30);
  if (!name) return input.focus();
  if (!state.game || state.game.status !== 'playing') return toast('The game is not open right now.');
  const rid = state.game.roundId;
  const teamId = makeTeamId(name);
  const path = `rounds/${rid}/teams/${teamId}`;
  const btn = e.submitter || $('#join-form button');
  btn.disabled = true;
  try {
    const existing = await state.store.get(path);
    if (existing) {
      const ok = confirm(`A team called "${existing.name}" already exists.\n\nContinue as this team on this phone? (Choose Cancel to pick another name.)`);
      if (!ok) return;
    } else {
      await state.store.set(path, { name, joinedAt: Date.now(), updatedAt: Date.now(), current: 'p1' });
    }
    saveMe({ roundId: rid, teamId, name: existing?.name || name });
    watchTeam();
    render();
  } catch (err) {
    console.error(err);
    toast('Could not join – check your connection and try again.');
  } finally {
    btn.disabled = false;
  }
}

// ------------------------------------------------------------------ helpers
const status = () => state.game?.status || 'playing';
const isPlaying = () => status() === 'playing';

function shownTeam() {
  // after the game ended, show exactly what was registered
  if (!isPlaying() && state.final && state.me && state.final[state.me.teamId]) return state.final[state.me.teamId];
  return state.team || {};
}

function currentKey() {
  const c = state.team?.current;
  if (c === 'done' || PIN_KEYS.includes(c)) return c;
  return 'p1';
}

const placed = (t, k) => isPoint(t?.pins?.[k]);
const confirmed = (t, k) => placed(t, k) && !!t?.confirmed?.[k];

function nextOpenAfter(k, t) {
  const start = PIN_KEYS.indexOf(k);
  for (let i = 1; i <= N; i++) {
    const key = PIN_KEYS[(start + i) % N];
    if (!confirmed(t, key)) return key;
  }
  return 'done';
}

function write(values) {
  return state.store.update(teamPath(), { ...values, updatedAt: Date.now() }).catch((err) => {
    console.error(err);
    if (isPlaying()) toast('Could not save – check your connection.');
  });
}

function hideHint() {
  if (state.hintHidden) return;
  state.hintHidden = true;
  $('#map-hint').style.opacity = 0;
}

// ------------------------------------------------------------------ actions
function onMapTap(pt) {
  if (!state.me || !state.team) return;
  if (!isPlaying()) {
    toast(status() === 'ended' ? 'The game has ended – pins are locked.' : 'Tap a number above to look at a pin.');
    return;
  }
  const k = currentKey();
  if (k === 'done') {
    toast('All pins are placed. Tap a number above to move one.');
    return;
  }
  hideHint();
  navigator.vibrate?.(12);
  write({ [`pins/${k}`]: pt, [`confirmed/${k}`]: null, current: k });
}

function onConfirm() {
  if (!isPlaying() || !state.team) return;
  const t = state.team;
  const k = currentKey();
  if (k === 'done') return;
  if (!placed(t, k)) return toast(`Tap the map to place pin ${pinNumber(k)} first.`);
  if (confirmed(t, k)) {
    write({ current: nextOpenAfter(k, t) });
    return;
  }
  const after = { ...t, confirmed: { ...(t.confirmed || {}), [k]: true } };
  const next = nextOpenAfter(k, after);
  write({ [`confirmed/${k}`]: true, current: next });
  if (next === 'done') toast('🎉 All pins placed! You can still change them until the game ends.', 3500);
}

function onBack() {
  if (!isPlaying() || !state.team) return;
  const k = currentKey();
  if (k === 'done') return write({ current: PIN_KEYS[N - 1] });
  const i = PIN_KEYS.indexOf(k);
  if (i > 0) write({ current: PIN_KEYS[i - 1] });
}

function onChip(k) {
  if (isPlaying()) {
    if (k !== currentKey()) write({ current: k });
    const p = state.team?.pins?.[k];
    if (isPoint(p)) state.map.focusPoints([p], { minWidth: 320 });
    return;
  }
  // after the game: focus that pin (and its answer) on the map
  state.focus = state.focus === k ? null : k;
  render();
  focusOn(state.focus);
}

function focusOn(k) {
  if (!k) return state.map.fit(true);
  const pts = [shownTeam().pins?.[k], status() === 'revealed' ? state.answers?.[k] : null].filter(isPoint);
  if (pts.length) state.map.focusPoints(pts, { minWidth: 260 });
}

// ------------------------------------------------------------------ rendering
function render() {
  if (!state.gameLoaded) return showScreen('screen-loading');
  if (!state.game || !state.me) return renderJoin();
  if (!state.team && !state.teamLoaded) return showScreen('screen-loading');
  if (!state.team) return renderJoin();
  renderGame();
}

function renderJoin() {
  showScreen('screen-join');
  const open = !!state.game && isPlaying();
  $('#join-form').hidden = !open;
  const box = $('#join-closed');
  box.hidden = open;
  box.replaceChildren();
  if (open) return;
  if (!state.game) {
    box.append(h('p', { class: 'closed-msg' }, '⏳ Waiting for the game master to start the game…'), h('p', { class: 'muted' }, 'This page updates by itself.'));
  } else if (status() === 'ended') {
    box.append(h('p', { class: 'closed-msg' }, '⏱ This game has ended. Wait for the next one!'));
  } else {
    box.append(h('p', { class: 'closed-msg' }, '🎉 The answers are revealed. Final leaderboard:'));
    box.append(boardList(leaderboard(state.final, state.answers), null));
  }
}

function renderGame() {
  showScreen('screen-game');
  if (!state.hintTimer) state.hintTimer = setTimeout(hideHint, 8000);
  const st = status();
  const t = shownTeam();
  const cur = st === 'playing' ? currentKey() : null;
  const answers = st === 'revealed' ? state.answers || {} : null;
  const scores = answers ? teamScores(t, answers) : null;

  $('#team-label').textContent = t.name || state.me.name;

  // title pill
  const title = $('#pin-title');
  title.replaceChildren();
  if (st === 'playing') {
    if (cur === 'done') title.append('All pins placed ✓');
    else title.append(`Pin ${pinNumber(cur)} `, h('small', {}, `of ${N}`));
  } else if (st === 'ended') {
    title.append('🔒 Locked');
  } else {
    title.append(`${scores.total} `, h('small', {}, 'pts'));
  }
  title.dataset.state = st === 'playing' ? (cur === 'done' ? 'done' : 'playing') : st;

  // chips
  const chips = $('#chips');
  chips.replaceChildren(
    ...PIN_KEYS.map((k) => {
      const cls = ['chip'];
      if (placed(t, k)) cls.push('placed');
      if (confirmed(t, k)) cls.push('confirmed');
      if (k === cur) cls.push('current');
      if (scores && scores.per[k] != null) cls.push(scores.per[k] >= 75 ? 'score-hi' : scores.per[k] >= 35 ? 'score-mid' : 'score-lo');
      if (state.focus === k) cls.push('focus');
      return h('button', { type: 'button', class: cls.join(' '), onclick: () => onChip(k), 'aria-label': `Pin ${pinNumber(k)}` }, String(pinNumber(k)));
    }),
  );

  // instruction line
  const ins = $('#instruction');
  ins.replaceChildren();
  if (st === 'playing') {
    if (cur === 'done') {
      ins.append(h('b', {}, 'All done! '), 'Tap a number to change a pin.');
    } else {
      const n = pinNumber(cur);
      if (!placed(t, cur)) ins.append(h('b', {}, `Picture ${n}: `), 'tap where it was taken.');
      else if (!confirmed(t, cur)) ins.append(h('b', {}, `Picture ${n}: `), 'tap to move, then confirm.');
      else ins.append(h('b', {}, `Pin ${n} confirmed ✓ `), 'Tap the map to move it.');
    }
  } else if (st === 'ended') {
    ins.append(h('b', {}, "Time's up! "), 'Wait for the reveal.');
  } else {
    ins.append(h('b', {}, 'Results! '), 'Tap a number to zoom in.');
  }
  ins.dataset.state = st;

  // footer
  $('#actionbar').hidden = st !== 'playing';
  $('#locked').hidden = st !== 'ended';
  $('#results').hidden = st !== 'revealed';
  if (st === 'playing') renderActions(t, cur);
  else if (st === 'ended') renderLocked(t);
  else renderResults(t, answers, scores);

  renderMarkers(t, cur, answers);
}

function renderActions(t, cur) {
  const back = $('#btn-back');
  const btn = $('#btn-confirm');
  back.disabled = cur === 'p1';
  btn.classList.remove('btn-success');
  if (cur === 'done') {
    btn.textContent = 'All pins confirmed ✓';
    btn.disabled = true;
    btn.classList.add('btn-success');
    return;
  }
  const n = pinNumber(cur);
  if (confirmed(t, cur)) {
    btn.textContent = nextOpenAfter(cur, t) === 'done' ? 'Done ✓' : 'Next pin ›';
    btn.disabled = false;
  } else {
    btn.textContent = `Confirm pin ${n}`;
    btn.disabled = !placed(t, cur);
  }
}

function renderLocked(t) {
  const n = countPlaced(t);
  $('#locked').replaceChildren(
    h('div', { class: 'locked-icon' }, '🔒'),
    h('div', {}, h('b', {}, 'Answers locked in'), h('div', { class: 'muted' }, `You placed ${n} of ${N} pins. Waiting for the game master to reveal the answers…`)),
  );
}

function renderResults(t, answers, scores) {
  const board = leaderboard(state.final, answers);
  const mine = board.find((r) => r.id === state.me.teamId);
  const box = $('#results');
  box.replaceChildren(
    h(
      'div',
      { class: 'res-head' },
      h('div', {}, h('div', { class: 'res-label' }, 'Your score'), h('div', { class: 'res-total' }, String(scores.total), h('small', {}, ` / ${N * 100}`))),
      mine ? h('div', { class: 'res-rank' }, h('div', { class: 'res-label' }, 'Rank'), h('div', { class: 'res-total' }, `#${mine.rank}`, h('small', {}, ` of ${board.length}`))) : null,
    ),
    h(
      'ol',
      { class: 'res-pins' },
      PIN_KEYS.map((k) => {
        const s = scores.per[k];
        const label = answers?.[k]?.label;
        return h(
          'li',
          { class: state.focus === k ? 'active' : '', onclick: () => onChip(k) },
          h('span', { class: 'num' }, String(pinNumber(k))),
          h('span', { class: 'what' }, label || `Picture ${pinNumber(k)}`, !placed(t, k) ? h('em', {}, ' · no pin') : null),
          h('span', { class: 'bar' }, h('i', { style: { width: `${s ?? 0}%` } })),
          h('b', {}, s == null ? '–' : String(s)),
        );
      }),
    ),
    h('h4', {}, 'Leaderboard'),
    boardList(board, state.me.teamId),
  );
}

function boardList(board, myId) {
  if (!board.length) return h('p', { class: 'muted' }, 'No teams.');
  return h(
    'ol',
    { class: 'board' },
    board.map((r) =>
      h('li', { class: r.id === myId ? 'me' : '' }, h('span', { class: 'rank' }, `${r.rank}.`), h('span', { class: 'name' }, r.name), h('b', {}, String(r.total))),
    ),
  );
}

function renderMarkers(t, cur, answers) {
  const markers = [];
  const lines = [];
  for (const k of PIN_KEYS) {
    const p = t.pins?.[k];
    const n = pinNumber(k);
    const dim = !!state.focus && state.focus !== k;
    if (isPoint(p)) {
      let color = COLOR.confirmed;
      if (cur && k === cur) color = COLOR.current;
      else if (cur && !confirmed(t, k)) color = COLOR.placed;
      markers.push({ type: 'pin', x: p.x, y: p.y, color, label: n, scale: cur && k === cur ? 1.3 : 1, ring: cur && k === cur, dim, title: `Your pin ${n}` });
    }
    const a = answers?.[k];
    if (answers && isPoint(a)) {
      markers.push({ type: 'truth', x: a.x, y: a.y, color: COLOR.truth, label: n, dim, scale: state.focus === k ? 1.2 : 1, title: a.label ? `Answer ${n}: ${a.label}` : `Answer ${n}` });
      if (isPoint(p)) lines.push({ x1: p.x, y1: p.y, x2: a.x, y2: a.y, color: COLOR.line, dashed: true, width: 2, opacity: dim ? 0.25 : 0.75 });
    }
  }
  state.map.setOverlays(markers, lines);
}
