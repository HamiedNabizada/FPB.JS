// tests/unit/layout/corpus.js
import fs from 'fs';
import path from 'path';

/**
 * Models for the layout quality checks: the showcases, the MPS 500, the
 * example of the at paper and Temperieren, as the mapper oracle turned them
 * into FPB.js JSON (most without layout), each once.
 */
const ORACLE = path.resolve(__dirname, '..', 'aml', 'oracle', 'expected', 'tojson');
const FILES = [
  ['Showcase A', path.join(ORACLE, 'Showcase-A-WaermetauscherMitRegelung__0.json')],
  ['Showcase B', path.join(ORACLE, 'Showcase-B-PharmaChargeUndReinigung__0.json')],
  ['Showcase B, view 2', path.join(ORACLE, 'Showcase-B-PharmaChargeUndReinigung__1.json')],
  ['Showcase C', path.join(ORACLE, 'Showcase-C-CncRobotikMontage__0.json')],
  ['MPS 500', path.join(ORACLE, 'convert-fpbjs-MPS500-ohne-grafik__0.json')],
  ['at paper', path.join(ORACLE, 'convert-fpbjs-Paper-at2026-ohne-grafik__0.json')],
  ['unnamed', path.join(ORACLE, 'convert-unnamed__0.json')],
  ['Temperieren', path.resolve(__dirname, 'fixtures', 'temperieren.json')]
];

export function loadCorpus() {
  return FILES.map(([name, file]) => ({ name, model: JSON.parse(fs.readFileSync(file, 'utf8')) }));
}

const STATES = ['fpb:Product', 'fpb:Energy', 'fpb:Information'];

/**
 * A model as somebody might click it together: the elements of a laid out
 * model spread at random (seeded), boundary states still on the upper or lower
 * border they sat on, resources outside, lines straight from element to
 * element. Shapes keep 15 px apart where 200 tries find room.
 */
export function scramble(laidOut, seed = 7) {
  let s = seed >>> 0;
  const rnd = () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
  const between = (a, b) => a + rnd() * (b - a);
  const model = JSON.parse(JSON.stringify(laidOut));

  model.filter((entry) => entry && entry.process).forEach((entry) => {
    const vis = entry.elementVisualInformation;
    const data = new Map(entry.elementDataInformation.map((e) => [e.id, e]));
    const sl = vis.find((v) => v.type === 'fpb:SystemLimit');
    if (!sl) {
      return;
    }
    const old = { x: sl.x, y: sl.y, w: sl.width, h: sl.height };
    const center = (v) => ({ x: v.x + v.width / 2, y: v.y + v.height / 2 });
    const edgeOf = (v) => {
      const c = center(v);
      if (Math.abs(c.y - old.y) <= 30) {
        return 'top';
      }
      if (Math.abs(c.y - (old.y + old.h)) <= 30) {
        return 'bottom';
      }
      return null;
    };
    sl.width = Math.round(old.w * 1.15);
    sl.height = Math.round(old.h * 1.1);
    const shapes = vis.filter((v) => !v.waypoints && v.type !== 'fpb:SystemLimit');
    const edges = new Map(shapes.map((v) => [v.id, STATES.includes(v.type) ? edgeOf(v) : null]));
    const placed = [];
    const free = (r) => placed.every((o) => r.x + r.w + 15 < o.x || o.x + o.w + 15 < r.x || r.y + r.h + 15 < o.y || o.y + o.h + 15 < r.y);
    const put = (v, gen) => {
      let r;
      for (let i = 0; i < 200; i++) {
        r = gen();
        if (free(r)) {
          break;
        }
      }
      v.x = Math.round(r.x);
      v.y = Math.round(r.y);
      placed.push({ x: v.x, y: v.y, w: v.width, h: v.height });
    };
    shapes.filter((v) => edges.get(v.id)).forEach((v) => {
      const cy = edges.get(v.id) === 'top' ? sl.y : sl.y + sl.height;
      put(v, () => ({ x: between(sl.x + 30, sl.x + sl.width - 30) - v.width / 2, y: cy - v.height / 2, w: v.width, h: v.height }));
    });
    shapes.filter((v) => v.type === 'fpb:ProcessOperator' || (STATES.includes(v.type) && !edges.get(v.id))).forEach((v) => {
      put(v, () => ({ x: between(sl.x + 50, sl.x + sl.width - 50 - v.width), y: between(sl.y + 60, sl.y + sl.height - 60 - v.height), w: v.width, h: v.height }));
    });
    shapes.filter((v) => v.type === 'fpb:TechnicalResource').forEach((v) => {
      const left = rnd() < 0.3;
      put(v, () => ({ x: left ? between(sl.x - 330, sl.x - 200) : between(sl.x + sl.width + 50, sl.x + sl.width + 260), y: between(sl.y - 40, sl.y + sl.height - 40), w: v.width, h: v.height }));
    });

    const byId = new Map(vis.map((v) => [v.id, v]));
    const dock = (v, toward) => {
      const c = center(v);
      const dx = toward.x - c.x;
      const dy = toward.y - c.y;
      const len = Math.hypot(dx, dy) || 1;
      if (STATES.includes(v.type)) {
        return { x: c.x + dx / len * 25, y: c.y + dy / len * 25 };
      }
      const t = Math.min(dx ? (v.width / 2) / Math.abs(dx) : Infinity, dy ? (v.height / 2) / Math.abs(dy) : Infinity);
      return { x: c.x + dx * t, y: c.y + dy * t };
    };
    vis.filter((v) => v.waypoints).forEach((v) => {
      const e = data.get(v.id) || {};
      const ref = (r) => (r && typeof r === 'object' ? r.id : r);
      const src = byId.get(ref(e.sourceRef));
      const tgt = byId.get(ref(e.targetRef));
      if (!src || !tgt) {
        return;
      }
      const a = dock(src, center(tgt));
      const b = dock(tgt, center(src));
      v.waypoints = [{ x: Math.round(a.x), y: Math.round(a.y) }, { x: Math.round(b.x), y: Math.round(b.y) }];
    });
  });
  return model;
}

/**
 * A model as somebody might draw it with care but by hand: every element of a
 * laid out model moved by up to `amount` px (seeded), boundary states only
 * along their border, lines straight from element to element.
 */
export function jitter(laidOut, seed = 7, amount = 35) {
  let s = seed >>> 0;
  const rnd = () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
  const shift = () => Math.round((rnd() * 2 - 1) * amount);
  const model = JSON.parse(JSON.stringify(laidOut));
  model.filter((entry) => entry && entry.process).forEach((entry) => {
    const vis = entry.elementVisualInformation;
    const sl = vis.find((v) => v.type === 'fpb:SystemLimit');
    if (!sl) {
      return;
    }
    const onBorder = (v) => {
      const cy = v.y + v.height / 2;
      return STATES.includes(v.type) && (Math.abs(cy - sl.y) <= 30 || Math.abs(cy - sl.y - sl.height) <= 30);
    };
    vis.filter((v) => !v.waypoints && v.type !== 'fpb:SystemLimit').forEach((v) => {
      v.x += shift();
      if (!onBorder(v)) {
        v.y += shift();
      }
    });
    const data = new Map(entry.elementDataInformation.map((e) => [e.id, e]));
    const byId = new Map(vis.map((v) => [v.id, v]));
    const center = (v) => ({ x: v.x + v.width / 2, y: v.y + v.height / 2 });
    const dock = (v, toward) => {
      const c = center(v);
      const dx = toward.x - c.x;
      const dy = toward.y - c.y;
      const len = Math.hypot(dx, dy) || 1;
      if (STATES.includes(v.type)) {
        return { x: c.x + dx / len * 25, y: c.y + dy / len * 25 };
      }
      const t = Math.min(dx ? (v.width / 2) / Math.abs(dx) : Infinity, dy ? (v.height / 2) / Math.abs(dy) : Infinity);
      return { x: c.x + dx * t, y: c.y + dy * t };
    };
    vis.filter((v) => v.waypoints).forEach((v) => {
      const e = data.get(v.id) || {};
      const ref = (r) => (r && typeof r === 'object' ? r.id : r);
      const src = byId.get(ref(e.sourceRef));
      const tgt = byId.get(ref(e.targetRef));
      if (src && tgt) {
        const a = dock(src, center(tgt));
        const b = dock(tgt, center(src));
        v.waypoints = [{ x: Math.round(a.x), y: Math.round(a.y) }, { x: Math.round(b.x), y: Math.round(b.y) }];
      }
    });
  });
  return model;
}
