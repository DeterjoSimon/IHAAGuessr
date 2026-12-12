// Zoomable / pannable SVG map with constant-size markers.
// Tap = place (onTap callback), drag = pan, pinch / wheel / buttons = zoom.
const SVG_NS = 'http://www.w3.org/2000/svg';
const TAP_MOVE_PX = 9;
const TAP_MAX_MS = 700;

export async function loadMapSvg(url = 'assets/campus.svg') {
  const res = await fetch(url, { cache: 'no-cache' });
  if (!res.ok) throw new Error(`Could not load the map (${res.status})`);
  return res.text();
}

export class MapView {
  constructor(container, svgText, { onTap, onTapAnywhere } = {}) {
    this.container = container;
    this.onTap = onTap;
    this.onTapAnywhere = onTapAnywhere;
    container.innerHTML = svgText;
    this.svg = container.querySelector('svg');
    this.svg.removeAttribute('width');
    this.svg.removeAttribute('height');
    this.svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');
    const vb = this.svg.viewBox.baseVal;
    this.bounds = { x: vb.x, y: vb.y, w: vb.width, h: vb.height };

    this.lineLayer = el('g', { class: 'mv-lines' });
    this.markerLayer = el('g', { class: 'mv-markers' });
    this.svg.append(this.lineLayer, this.markerLayer);
    this.markers = [];
    this.lines = [];

    this.pointers = new Map();
    this.gesture = null;
    this.vb = null;
    this._bindPointer();
    this._resizeObs = new ResizeObserver(() => this._onResize());
    this._resizeObs.observe(container);
    this._onResize();
  }

  // ---------------------------------------------------------------- viewport
  get size() {
    const r = this.svg.getBoundingClientRect();
    return { w: Math.max(1, r.width), h: Math.max(1, r.height), left: r.left, top: r.top };
  }

  get aspect() {
    const s = this.size;
    return s.h / s.w;
  }

  fitBox() {
    const a = this.aspect;
    const b = this.bounds;
    let w = b.w * 1.02;
    if (w * a < b.h * 1.02) w = (b.h * 1.02) / a;
    return { x: b.x + b.w / 2 - w / 2, y: b.y + b.h / 2 - (w * a) / 2, w, h: w * a };
  }

  fit(animate = false) {
    this._go(this.fitBox(), animate);
  }

  _onResize() {
    const s = this.size;
    const wasHidden = !this._lastSize || this._lastSize.w < 4 || this._lastSize.h < 4;
    this._lastSize = s;
    if (!this.vb || wasHidden) {
      this.vb = this.fitBox();
    } else {
      // keep the same centre and zoom, adapt to the new aspect ratio
      const cy = this.vb.y + this.vb.h / 2;
      const h = this.vb.w * this.aspect;
      this.vb = { x: this.vb.x, y: cy - h / 2, w: this.vb.w, h };
    }
    this._apply();
  }

  _clamp(v) {
    const fit = this.fitBox();
    const minW = this.bounds.w / 10;
    const maxW = fit.w;
    const w = Math.min(maxW, Math.max(minW, v.w));
    const h = w * this.aspect;
    const b = this.bounds;
    let { x, y } = v;
    // keep the zoom anchored around the requested centre
    x = x + (v.w - w) / 2;
    y = y + (v.h - h) / 2;
    if (w >= b.w) x = b.x + b.w / 2 - w / 2;
    else x = Math.min(b.x + b.w - w, Math.max(b.x, x));
    if (h >= b.h) y = b.y + b.h / 2 - h / 2;
    else y = Math.min(b.y + b.h - h, Math.max(b.y, y));
    return { x, y, w, h };
  }

  _apply() {
    this.vb = this._clamp(this.vb);
    const { x, y, w, h } = this.vb;
    this.svg.setAttribute('viewBox', `${x} ${y} ${w} ${h}`);
    const upp = w / this.size.w; // map units per screen pixel
    this.upp = upp;
    for (const m of this.markers) {
      m.node.setAttribute('transform', `translate(${m.x} ${m.y}) scale(${upp * (m.scale || 1)})`);
    }
    for (const l of this.lines) {
      l.node.setAttribute('stroke-width', (l.width || 2.5) * upp);
      if (l.dashed) l.node.setAttribute('stroke-dasharray', `${7 * upp} ${6 * upp}`);
    }
  }

  _go(target, animate) {
    cancelAnimationFrame(this._anim);
    if (!animate) {
      this.vb = target;
      this._apply();
      return;
    }
    const from = { ...this.vb };
    const to = this._clamp(target);
    const t0 = performance.now();
    const dur = 380;
    const step = (now) => {
      const t = Math.min(1, (now - t0) / dur);
      const e = 1 - Math.pow(1 - t, 3);
      this.vb = {
        x: from.x + (to.x - from.x) * e,
        y: from.y + (to.y - from.y) * e,
        w: from.w + (to.w - from.w) * e,
        h: from.h + (to.h - from.h) * e,
      };
      this._apply();
      if (t < 1) this._anim = requestAnimationFrame(step);
    };
    this._anim = requestAnimationFrame(step);
  }

  /** Zoom by factor (>1 = zoom in) around a client point (default: centre). */
  zoomBy(factor, clientX, clientY, animate = true) {
    const s = this.size;
    const px = clientX == null ? s.w / 2 : clientX - s.left;
    const py = clientY == null ? s.h / 2 : clientY - s.top;
    const upp = this.vb.w / s.w;
    const mx = this.vb.x + px * upp;
    const my = this.vb.y + py * upp;
    const w = this.vb.w / factor;
    const nupp = w / s.w;
    this._go({ x: mx - px * nupp, y: my - py * nupp, w, h: w * this.aspect }, animate);
  }

  /** Zoom so that all given points are visible. */
  focusPoints(points, { minWidth = 220, pad = 70, animate = true } = {}) {
    const pts = points.filter((p) => p && Number.isFinite(p.x) && Number.isFinite(p.y));
    if (!pts.length) return;
    const xs = pts.map((p) => p.x);
    const ys = pts.map((p) => p.y);
    const minX = Math.min(...xs) - pad;
    const maxX = Math.max(...xs) + pad;
    const minY = Math.min(...ys) - pad * 1.4;
    const maxY = Math.max(...ys) + pad;
    const a = this.aspect;
    let w = Math.max(minWidth, maxX - minX, (maxY - minY) / a);
    const h = w * a;
    const cx = (minX + maxX) / 2;
    const cy = (minY + maxY) / 2;
    this._go({ x: cx - w / 2, y: cy - h / 2, w, h }, animate);
  }

  clientToMap(clientX, clientY) {
    const s = this.size;
    const upp = this.vb.w / s.w;
    return { x: this.vb.x + (clientX - s.left) * upp, y: this.vb.y + (clientY - s.top) * upp };
  }

  inBounds(p) {
    const b = this.bounds;
    return p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h;
  }

  // ---------------------------------------------------------------- input
  _bindPointer() {
    const svg = this.svg;
    svg.addEventListener('pointerdown', (e) => {
      if (e.button !== undefined && e.button > 0) return;
      cancelAnimationFrame(this._anim);
      try {
        svg.setPointerCapture(e.pointerId);
      } catch {}
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (this.pointers.size === 1) {
        this.gesture = { type: 'pending', sx: e.clientX, sy: e.clientY, vb: { ...this.vb }, t: performance.now(), multi: false };
      } else if (this.pointers.size === 2) {
        const [a, b] = [...this.pointers.values()];
        this.gesture = { type: 'pinch', d0: dist(a, b), m0: mid(a, b), vb: { ...this.vb }, multi: true };
      }
    });

    svg.addEventListener('pointermove', (e) => {
      if (!this.pointers.has(e.pointerId)) return;
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      const g = this.gesture;
      if (!g) return;
      const s = this.size;
      if (g.type === 'pinch' && this.pointers.size >= 2) {
        const [a, b] = [...this.pointers.values()];
        const d = Math.max(10, dist(a, b));
        const m = mid(a, b);
        const upp0 = g.vb.w / s.w;
        const mx = g.vb.x + (g.m0.x - s.left) * upp0;
        const my = g.vb.y + (g.m0.y - s.top) * upp0;
        const w = g.vb.w * (g.d0 / d);
        const upp = w / s.w;
        this.vb = { x: mx - (m.x - s.left) * upp, y: my - (m.y - s.top) * upp, w, h: w * this.aspect };
        this._apply();
      } else if (g.type === 'pending' || g.type === 'pan') {
        const dx = e.clientX - g.sx;
        const dy = e.clientY - g.sy;
        if (g.type === 'pending' && Math.hypot(dx, dy) > TAP_MOVE_PX) g.type = 'pan';
        if (g.type === 'pan') {
          const upp = g.vb.w / s.w;
          this.vb = { ...g.vb, x: g.vb.x - dx * upp, y: g.vb.y - dy * upp };
          this._apply();
        }
      }
    });

    const end = (e) => {
      if (!this.pointers.has(e.pointerId)) return;
      this.pointers.delete(e.pointerId);
      const g = this.gesture;
      if (g && g.type === 'pending' && !g.multi && e.type === 'pointerup' && performance.now() - g.t < TAP_MAX_MS) {
        this._tap(e.clientX, e.clientY);
      }
      if (this.pointers.size === 1 && g && g.type === 'pinch') {
        const [p] = [...this.pointers.values()];
        this.gesture = { type: 'pan', sx: p.x, sy: p.y, vb: { ...this.vb }, multi: true };
      } else if (this.pointers.size === 0) {
        this.gesture = null;
      }
    };
    svg.addEventListener('pointerup', end);
    svg.addEventListener('pointercancel', end);

    svg.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        const factor = Math.exp(-e.deltaY * (e.deltaMode === 1 ? 0.05 : 0.0018));
        this.zoomBy(factor, e.clientX, e.clientY, false);
      },
      { passive: false },
    );
    // iOS Safari page-zoom gestures
    svg.addEventListener('gesturestart', (e) => e.preventDefault());
  }

  _tap(clientX, clientY) {
    const p = this.clientToMap(clientX, clientY);
    const pt = { x: Math.round(p.x * 10) / 10, y: Math.round(p.y * 10) / 10 };
    if (this.onTapAnywhere) this.onTapAnywhere(pt);
    if (this.onTap && this.inBounds(pt)) this.onTap(pt);
  }

  // ---------------------------------------------------------------- markers
  /**
   * markers: [{ x, y, type: 'pin'|'truth', color, label, scale, ring, dim }]
   * lines:   [{ x1, y1, x2, y2, color, dashed, width }]
   */
  setOverlays(markers = [], lines = []) {
    this.markerLayer.replaceChildren();
    this.lineLayer.replaceChildren();
    this.lines = lines.map((l) => {
      const node = el('line', {
        x1: l.x1, y1: l.y1, x2: l.x2, y2: l.y2,
        stroke: l.color || '#1f2430',
        'stroke-linecap': 'round',
        opacity: l.opacity ?? 0.9,
      });
      this.lineLayer.append(node);
      return { ...l, node };
    });
    // draw dimmed first, then by scale so the focused marker ends on top
    const order = [...markers].sort((a, b) => (a.dim ? 0 : 1) - (b.dim ? 0 : 1) || (a.scale || 1) - (b.scale || 1));
    this.markers = order.map((m) => {
      const node = m.type === 'truth' ? truthMarker(m) : pinMarker(m);
      this.markerLayer.append(node);
      return { ...m, node };
    });
    this._apply();
  }

  destroy() {
    this._resizeObs.disconnect();
  }
}

// ------------------------------------------------------------------- helpers
function el(tag, attrs = {}) {
  const n = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) if (v != null) n.setAttribute(k, v);
  return n;
}

function dist(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function mid(a, b) {
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}

const PIN_PATH = 'M0,0 C-2.5,-6 -12.5,-11.5 -12.5,-23 A12.5,12.5 0 1 1 12.5,-23 C12.5,-11.5 2.5,-6 0,0 Z';

function pinMarker(m) {
  const g = el('g', { class: 'mv-pin', opacity: m.dim ? 0.45 : 1 });
  g.append(el('ellipse', { cx: 0, cy: 0, rx: 5, ry: 2.2, fill: 'rgba(0,0,0,0.28)' }));
  if (m.ring) g.append(el('circle', { cx: 0, cy: -23, r: 17, fill: 'none', stroke: m.color, 'stroke-width': 2.5, opacity: 0.45 }));
  g.append(el('path', { d: PIN_PATH, fill: m.color || '#2563eb', stroke: '#ffffff', 'stroke-width': 2 }));
  const label = String(m.label ?? '');
  const t = el('text', {
    x: 0, y: -22.5, 'text-anchor': 'middle', 'dominant-baseline': 'central', fill: m.textColor || '#ffffff',
    'font-size': label.length > 2 ? 8.5 : label.length > 1 ? 11 : 13, 'font-weight': 800,
    'font-family': 'system-ui, -apple-system, Segoe UI, Roboto, sans-serif',
  });
  t.textContent = label;
  g.append(t);
  if (m.title) {
    const title = el('title');
    title.textContent = m.title;
    g.append(title);
  }
  return g;
}

function truthMarker(m) {
  const g = el('g', { class: 'mv-truth', opacity: m.dim ? 0.45 : 1 });
  const c = m.color || '#16a34a';
  g.append(el('circle', { cx: 0, cy: 0, r: 17, fill: 'none', stroke: c, 'stroke-width': 2.5, opacity: 0.55 }));
  g.append(el('circle', { cx: 0, cy: 0, r: 11.5, fill: c, stroke: '#ffffff', 'stroke-width': 2.2 }));
  const label = String(m.label ?? '');
  const t = el('text', {
    x: 0, y: 0.5, 'text-anchor': 'middle', 'dominant-baseline': 'central', fill: '#ffffff',
    'font-size': label.length > 1 ? 10 : 12, 'font-weight': 800,
    'font-family': 'system-ui, -apple-system, Segoe UI, Roboto, sans-serif',
  });
  t.textContent = label;
  g.append(t);
  if (m.title) {
    const title = el('title');
    title.textContent = m.title;
    g.append(title);
  }
  return g;
}
