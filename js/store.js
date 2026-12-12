// Tiny data layer: Firebase Realtime Database when configured,
// otherwise a localStorage "database" that syncs between tabs of one browser.
import { CONFIG } from './config.js';

const FIREBASE_VERSION = '10.12.2';

export async function createStore() {
  const cfg = CONFIG.firebase;
  if (cfg && cfg.databaseURL) return createFirebaseStore(cfg);
  return new LocalStore();
}

async function createFirebaseStore(cfg) {
  const base = `https://www.gstatic.com/firebasejs/${FIREBASE_VERSION}`;
  const [appMod, dbMod] = await Promise.all([
    import(`${base}/firebase-app.js`),
    import(`${base}/firebase-database.js`),
  ]);
  const app = appMod.initializeApp(cfg);
  const db = dbMod.getDatabase(app);
  const r = (path) => (path ? dbMod.ref(db, path) : dbMod.ref(db));
  return {
    mode: 'firebase',
    watch(path, cb) {
      return dbMod.onValue(r(path), (snap) => cb(snap.val()), (err) => console.error('watch', path, err));
    },
    async get(path) {
      return (await dbMod.get(r(path))).val();
    },
    set(path, value) {
      return dbMod.set(r(path), value);
    },
    update(path, values) {
      return dbMod.update(r(path), values);
    },
    onConnection(cb) {
      return dbMod.onValue(dbMod.ref(db, '.info/connected'), (snap) => cb(!!snap.val()));
    },
  };
}

// ---------------------------------------------------------------------------
const LS_KEY = 'ihaa-guessr-localdb';

class LocalStore {
  constructor() {
    this.mode = 'local';
    this.listeners = new Set();
    window.addEventListener('storage', (e) => {
      if (e.key === LS_KEY) this._emit();
    });
  }

  _read() {
    try {
      return JSON.parse(localStorage.getItem(LS_KEY)) || {};
    } catch {
      return {};
    }
  }

  _write(db) {
    localStorage.setItem(LS_KEY, JSON.stringify(db ?? {}));
    this._emit();
  }

  _emit() {
    const db = this._read();
    for (const l of this.listeners) {
      const v = getPath(db, l.path);
      const s = JSON.stringify(v ?? null);
      if (s !== l.last) {
        l.last = s;
        l.cb(v == null ? null : JSON.parse(s));
      }
    }
  }

  watch(path, cb) {
    const l = { path, cb, last: undefined };
    this.listeners.add(l);
    setTimeout(() => {
      if (!this.listeners.has(l)) return;
      const v = getPath(this._read(), path);
      l.last = JSON.stringify(v ?? null);
      cb(v == null ? null : JSON.parse(l.last));
    }, 0);
    return () => this.listeners.delete(l);
  }

  async get(path) {
    const v = getPath(this._read(), path);
    return v == null ? null : JSON.parse(JSON.stringify(v));
  }

  async set(path, value) {
    this._write(setPath(this._read(), path, value));
  }

  async update(path, values) {
    let db = this._read();
    for (const [k, v] of Object.entries(values)) db = setPath(db, joinPath(path, k), v);
    this._write(db);
  }

  onConnection(cb) {
    cb(true);
    return () => {};
  }
}

function splitPath(path) {
  return String(path || '').split('/').filter(Boolean);
}

function joinPath(a, b) {
  return [...splitPath(a), ...splitPath(b)].join('/');
}

function getPath(obj, path) {
  let cur = obj;
  for (const p of splitPath(path)) {
    if (cur == null || typeof cur !== 'object') return undefined;
    cur = cur[p];
  }
  return cur;
}

// Firebase-like semantics: null deletes, empty objects disappear.
function setPath(root, path, value) {
  const parts = splitPath(path);
  const clean = value == null ? null : JSON.parse(JSON.stringify(value));
  if (parts.length === 0) return clean ?? {};
  root = root && typeof root === 'object' ? root : {};
  const stack = [root];
  let cur = root;
  for (let i = 0; i < parts.length - 1; i++) {
    const p = parts[i];
    if (cur[p] == null || typeof cur[p] !== 'object') cur[p] = {};
    cur = cur[p];
    stack.push(cur);
  }
  const last = parts[parts.length - 1];
  if (clean == null) delete cur[last];
  else cur[last] = clean;
  for (let i = stack.length - 1; i > 0; i--) {
    if (Object.keys(stack[i]).length === 0) delete stack[i - 1][parts[i - 1]];
  }
  return root;
}
