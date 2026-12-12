// Tiny data layer with one API (watch / get / set / update on "a/b/c" paths) and three backends:
//  - mqtt:     a free public MQTT broker; every document is a retained message (default)
//  - firebase: Firebase Realtime Database, if configured
//  - local:    localStorage, syncs between tabs of one browser (add ?demo to the URL)
import { CONFIG } from './config.js';

const FIREBASE_VERSION = '10.12.2';
const MQTT_LIB = 'https://cdn.jsdelivr.net/npm/mqtt@5.10.4/dist/mqtt.esm.js';

export async function createStore() {
  if (new URLSearchParams(location.search).has('demo')) return new LocalStore();
  const fb = CONFIG.firebase;
  if (fb && fb.databaseURL) return createFirebaseStore(fb);
  if (CONFIG.mqtt && CONFIG.mqtt.url) return createMqttStore(CONFIG.mqtt);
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
// MQTT: each "document" (game, answerKey, one team, final, answers) is a retained
// message on <topic>/<path>, so the broker always holds the latest version and
// hands it to anyone who (re)connects. Every client keeps a local mirror.
const SYNC_GRACE_MS = 800; // time to receive retained messages after a subscribe

async function createMqttStore(cfg) {
  const mod = await import(MQTT_LIB);
  const mqtt = mod.default || mod;
  const clientId = `ihaa-${Math.random().toString(36).slice(2, 10)}`;
  const client = mqtt.connect(cfg.url, {
    clientId,
    clean: true,
    keepalive: 30,
    connectTimeout: 15000,
    reconnectPeriod: 2000,
    resubscribe: true,
  });
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Could not reach the game server')), 20000);
    client.once('connect', () => {
      clearTimeout(timer);
      resolve();
    });
  });
  return new MqttStore(client, cfg.topic, clientId);
}

class MqttStore {
  constructor(client, prefix, clientId) {
    this.mode = 'mqtt';
    this.client = client;
    this.prefix = String(prefix).replace(/\/+$/, '');
    this.clientId = clientId;
    this.db = {};
    this.listeners = new Set();
    this.connListeners = new Set();
    this.subs = new Map(); // filter -> Promise (resolved once retained messages had time to arrive)
    this.seq = 0;
    this.lastSent = {}; // doc -> seq of our latest publish (to ignore stale echoes)
    this.owned = new Set(); // docs this client re-publishes if the broker lost them
    this.seen = new Set(); // docs received since the last (re)connect
    this.connected = true;
    client.on('message', (topic, payload) => this._onMessage(topic, payload));
    client.on('connect', () => this._onReconnect());
    client.on('close', () => this._setConn(false));
    client.on('offline', () => this._setConn(false));
  }

  // ---- paths
  _docPath(path) {
    const p = splitPath(path);
    if (!p.length) return null;
    if (p[0] !== 'rounds') return p[0];
    if (p.length < 3) return null;
    if (p[2] === 'teams') return p.length >= 4 ? p.slice(0, 4).join('/') : null;
    return p.slice(0, 3).join('/');
  }

  _filterFor(path) {
    const p = splitPath(path);
    if (p[0] === 'rounds' && p[2] === 'teams' && p.length === 3) return `rounds/${p[1]}/teams/+`;
    const d = this._docPath(path);
    if (!d) throw new Error(`Unsupported path: ${path}`);
    return d;
  }

  _covered(doc) {
    for (const f of this.subs.keys()) {
      const a = f.split('/');
      const b = doc.split('/');
      if (a.length === b.length && a.every((x, i) => x === '+' || x === b[i])) return this.subs.get(f);
    }
    return null;
  }

  ensure(path) {
    const filter = this._filterFor(path);
    const existing = this.subs.get(filter) || (!filter.includes('+') && this._covered(filter));
    if (existing) return existing;
    const ready = new Promise((resolve) => {
      this.client.subscribe(`${this.prefix}/${filter}`, { qos: 1 }, () => setTimeout(resolve, SYNC_GRACE_MS));
    });
    this.subs.set(filter, ready);
    return ready;
  }

  // ---- incoming
  _onMessage(topic, payload) {
    if (!topic.startsWith(`${this.prefix}/`)) return;
    const doc = topic.slice(this.prefix.length + 1);
    const text = payload ? payload.toString() : '';
    let value = null;
    if (text) {
      let env;
      try {
        env = JSON.parse(text);
      } catch {
        return;
      }
      if (env && env.c === this.clientId && env.n < (this.lastSent[doc] || 0)) return; // stale echo
      value = env ? env.v ?? null : null;
    }
    this.seen.add(doc);
    this.db = setPath(this.db, doc, value);
    this._emit();
  }

  _onReconnect() {
    this._setConn(true);
    this.seen = new Set();
    // if the broker restarted and lost retained messages, put back the ones we own
    setTimeout(() => {
      for (const d of this.owned) {
        if (!this.seen.has(d) && getPath(this.db, d) != null) this._publish(d).catch(() => {});
      }
    }, SYNC_GRACE_MS + 1200);
  }

  _setConn(ok) {
    if (this.connected === ok) return;
    this.connected = ok;
    for (const cb of this.connListeners) cb(ok);
  }

  _emit() {
    for (const l of this.listeners) {
      const v = getPath(this.db, l.path);
      const s = JSON.stringify(v ?? null);
      if (s !== l.last) {
        l.last = s;
        l.cb(v == null ? null : JSON.parse(s));
      }
    }
  }

  // ---- outgoing
  _publish(doc) {
    const v = getPath(this.db, doc);
    const n = ++this.seq;
    this.lastSent[doc] = n;
    const payload = v == null ? '' : JSON.stringify({ v, c: this.clientId, n });
    return new Promise((resolve, reject) => {
      this.client.publish(`${this.prefix}/${doc}`, payload, { qos: 1, retain: true }, (err) => (err ? reject(err) : resolve()));
    });
  }

  async _write(pairs) {
    const docs = new Set();
    for (const [p] of pairs) {
      const d = this._docPath(p);
      if (!d) throw new Error(`Unsupported path: ${p}`);
      docs.add(d);
    }
    await Promise.all([...docs].map((d) => this.ensure(d)));
    for (const [p, v] of pairs) this.db = setPath(this.db, p, v);
    this._emit();
    await Promise.all([...docs].map((d) => this._publish(d)));
  }

  // ---- public API
  watch(path, cb) {
    const l = { path, cb, last: undefined };
    let active = true;
    this.ensure(path).then(() => {
      if (!active) return;
      this.listeners.add(l);
      const v = getPath(this.db, path);
      l.last = JSON.stringify(v ?? null);
      cb(v == null ? null : JSON.parse(l.last));
    });
    return () => {
      active = false;
      this.listeners.delete(l);
    };
  }

  async get(path) {
    await this.ensure(path);
    const v = getPath(this.db, path);
    return v == null ? null : JSON.parse(JSON.stringify(v));
  }

  set(path, value) {
    return this._write([[path, value]]);
  }

  update(path, values) {
    return this._write(Object.entries(values).map(([k, v]) => [joinPath(path, k), v]));
  }

  /** Re-publish this document after a reconnect if the broker no longer has it. */
  own(path) {
    const d = this._docPath(path);
    if (d) this.owned.add(d);
  }

  onConnection(cb) {
    this.connListeners.add(cb);
    cb(this.connected);
    return () => this.connListeners.delete(cb);
  }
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
