import * as THREE from 'three';
import type { Point } from '../../../stores/circuit/geometry';
import type { PlacedFootprint } from './footprints';
import { Region } from './copper';
import { PITCH_MM, type ImportedArt, type PcbLayout, type PcbSegment, type PcbVia } from './layout';
import { PLANE_BRUSH_MM } from './plane';
import { TRACE_MM } from './sheets';
import { layoutSilk } from './silk';
import { strokeText } from './stroke-font';

/**
 * Escena 3D de la placa montada, en mm: la placa en el plano XZ con la cara de las piezas
 * hacia +Y (la de cobre en −Y), cada pieza con su cuerpo, sus patillas y su marca, los
 * puentes de cable y los cables de las piezas externas. Sin texturas ni archivos: todo
 * se construye con geometrías básicas de three.js.
 */

export const BOARD_MM = 1.6;
const LEAD_R = 0.3;

const mat = (() => {
  const cache = new Map<string, THREE.Material>();
  return (color: string, opts: { metal?: boolean; opacity?: number; emissive?: string } = {}): THREE.Material => {
    const k = `${color}|${opts.metal ? 1 : 0}|${opts.opacity ?? 1}|${opts.emissive ?? ''}`;
    let m = cache.get(k);
    if (!m) {
      m = new THREE.MeshStandardMaterial({
        color,
        metalness: opts.metal ? 0.85 : 0.05,
        roughness: opts.metal ? 0.3 : 0.6,
        ...(opts.opacity !== undefined ? { transparent: true, opacity: opts.opacity } : {}),
        ...(opts.emissive ? { emissive: opts.emissive, emissiveIntensity: 0.35 } : {}),
      });
      cache.set(k, m);
    }
    return m;
  };
})();

const TIN = '#c7ccd1';
const COPPER = '#c98a4b';
const SILK = '#f8fafc';
const MASK = '#14532d';

/** Colores del código de resistencias (0 a 9, oro −1 y plata −2). */
const BAND = ['#000000', '#7c3f00', '#dc2626', '#f97316', '#facc15', '#16a34a', '#2563eb', '#7c3aed', '#6b7280', '#ffffff'];
const GOLD = '#d4af37';
const SILVER = '#c0c0c0';

/** Bandas de una resistencia de cuatro bandas (dos cifras, multiplicador, tolerancia del 5 %). */
export function resistorBands(ohms: number): string[] {
  if (!(ohms > 0)) return [BAND[0] as string, BAND[0] as string, BAND[0] as string, GOLD];
  let e = Math.floor(Math.log10(ohms)) - 1;
  let d = Math.round(ohms / 10 ** e);
  if (d >= 100) {
    d = Math.round(d / 10);
    e += 1;
  }
  const mult = e === -1 ? GOLD : e === -2 ? SILVER : (BAND[Math.max(0, Math.min(9, e))] as string);
  return [BAND[Math.floor(d / 10)] as string, BAND[d % 10] as string, mult, GOLD];
}

interface Ctx {
  readonly at: (p: Point) => THREE.Vector3;
  readonly group: THREE.Group;
}

function mesh(geo: THREE.BufferGeometry, m: THREE.Material): THREE.Mesh {
  const o = new THREE.Mesh(geo, m);
  o.castShadow = true;
  return o;
}

/** Cilindro de `a` a `b` (patillas, cables). */
function rod(a: THREE.Vector3, b: THREE.Vector3, r: number, m: THREE.Material): THREE.Mesh {
  const d = new THREE.Vector3().subVectors(b, a);
  const o = mesh(new THREE.CylinderGeometry(r, r, Math.max(d.length(), 1e-3), 10), m);
  o.position.copy(a).addScaledVector(d, 0.5);
  o.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize());
  return o;
}

/** Patilla que baja de `from` (sobre la placa) hasta atravesar el agujero en `pad`. */
function lead(c: Ctx, from: THREE.Vector3, pad: Point, m = mat(TIN, { metal: true })): void {
  const p = c.at(pad);
  const knee = new THREE.Vector3(p.x, from.y, p.z);
  if (from.distanceTo(knee) > 0.05) c.group.add(rod(from, knee, LEAD_R, m));
  c.group.add(rod(knee, new THREE.Vector3(p.x, -BOARD_MM - 1, p.z), LEAD_R, m));
}

/** Marco del cuerpo: origen en el centro, u a lo largo del eje, w hacia la marca o perpendicular. */
function frame(c: Ctx, fp: PlacedFootprint) {
  const center = c.at(fp.center);
  const u = new THREE.Vector3(fp.axis.x, 0, fp.axis.y).normalize();
  const v = new THREE.Vector3(-fp.axis.y, 0, fp.axis.x).normalize();
  const angle = Math.atan2(-u.z, u.x);
  /** Coloca un objeto con su X local a lo largo del eje. */
  const place = (o: THREE.Object3D, du: number, dy: number, dv = 0) => {
    o.position.copy(center).addScaledVector(u, du).addScaledVector(v, dv);
    o.position.y = dy;
    // Giro alrededor del eje vertical de la escena, después de los giros propios del objeto.
    o.quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), angle));
    c.group.add(o);
    return o;
  };
  const mark = fp.mark ? new THREE.Vector3(fp.mark.x, 0, fp.mark.y) : u;
  return { center, u, v, place, markU: mark.dot(u), markV: mark.dot(v) };
}

function axialBody(c: Ctx, fp: PlacedFootprint, bands: readonly { at: number; color: string; width: number }[], bodyMat: THREE.Material): void {
  const { place, u, center } = frame(c, fp);
  const r = fp.width / 2;
  const y = r + 0.6;
  const body = mesh(new THREE.CylinderGeometry(r, r, fp.length, 20), bodyMat);
  body.rotateZ(Math.PI / 2);
  place(body, 0, y);
  for (const b of bands) {
    const band = mesh(new THREE.CylinderGeometry(r * 1.03, r * 1.03, b.width, 20), mat(b.color));
    band.rotateZ(Math.PI / 2);
    place(band, b.at, y);
  }
  for (const pad of fp.pads.values()) {
    const p = c.at(pad);
    const s = Math.sign(new THREE.Vector3().subVectors(p, center).dot(u)) || 1;
    const end = center.clone().addScaledVector(u, (s * fp.length) / 2);
    end.y = y;
    lead(c, end, pad);
  }
}

/** Cuerpo de pie (electrolítico, LED, zumbador…): las patillas bajan desde su base. */
function standingLeads(c: Ctx, fp: PlacedFootprint, base: number): void {
  for (const pad of fp.pads.values()) {
    const p = c.at(pad);
    lead(c, new THREE.Vector3(p.x, base, p.z), pad);
  }
}

function addPart(c: Ctx, fp: PlacedFootprint, value: number | undefined): void {
  const { place, markU, markV } = frame(c, fp);
  const L = fp.length;
  const W = fp.width;
  const H = fp.height;
  const black = mat('#111827');
  switch (fp.style) {
    case 'resistor': {
      const colors = resistorBands(value ?? 0);
      const bands = colors.map((color, i) => ({ at: -L * 0.32 + i * L * 0.17 + (i === 3 ? L * 0.1 : 0), color, width: L * 0.09 }));
      axialBody(c, fp, bands, mat(fp.color));
      break;
    }
    case 'inductor':
      axialBody(c, fp, [], mat(fp.color));
      break;
    case 'diode':
      axialBody(c, fp, [{ at: Math.sign(markU || 1) * L * 0.33, color: SILVER, width: L * 0.12 }], mat(fp.color));
      break;
    case 'glass-diode':
      axialBody(c, fp, [{ at: Math.sign(markU || 1) * L * 0.33, color: '#111827', width: L * 0.12 }], mat(fp.color, { opacity: 0.75 }));
      break;
    case 'disc': {
      const disc = mesh(new THREE.CylinderGeometry(L / 2, L / 2, W, 24), mat(fp.color));
      disc.rotateX(Math.PI / 2);
      place(disc, 0, 2 + L / 2);
      standingLeads(c, fp, 2 + L * 0.15);
      break;
    }
    case 'ldr': {
      const disc = mesh(new THREE.CylinderGeometry(L / 2, L / 2, H, 24), mat('#e5e7eb'));
      place(disc, 0, 3 + H / 2);
      const face = mesh(new THREE.CylinderGeometry(L * 0.42, L * 0.42, 0.05, 24), mat(fp.color));
      place(face, 0, 3 + H + 0.03);
      standingLeads(c, fp, 3);
      break;
    }
    case 'electrolytic':
    case 'buzzer': {
      const base = 0.5;
      const can = mesh(new THREE.CylinderGeometry(L / 2, L / 2, H, 32), mat(fp.color));
      place(can, 0, base + H / 2);
      const top = mesh(new THREE.CylinderGeometry(L / 2 - 0.4, L / 2 - 0.4, 0.05, 32), mat(fp.style === 'buzzer' ? '#1f2937' : SILVER, { metal: fp.style !== 'buzzer' }));
      place(top, 0, base + H + 0.03);
      if (fp.style === 'buzzer') {
        const hole = mesh(new THREE.CylinderGeometry(1, 1, 0.06, 16), mat('#000000'));
        place(hole, 0, base + H + 0.05);
      } else {
        // Franja clara del negativo en el lado del pin «−» (el sector de 60° centrado en la marca).
        const m = fp.mark ?? fp.axis;
        const mid = Math.atan2(m.x, m.y);
        const stripe = mesh(new THREE.CylinderGeometry(L / 2 + 0.02, L / 2 + 0.02, H * 0.98, 32, 1, true, mid - Math.PI / 6, Math.PI / 3), mat('#cbd5e1'));
        const ctr = c.at(fp.center);
        stripe.position.set(ctr.x, base + H / 2, ctr.z);
        c.group.add(stripe);
      }
      standingLeads(c, fp, base);
      break;
    }
    case 'led': {
      const base = 1;
      const r = L / 2 - 0.4;
      const m = mat(fp.color, { opacity: 0.8, emissive: fp.color });
      const rim = mesh(new THREE.CylinderGeometry(L / 2, L / 2, 1, 32), m);
      place(rim, 0, base + 0.5);
      const body = mesh(new THREE.CylinderGeometry(r, r, H - 1 - r, 32), m);
      place(body, 0, base + 1 + (H - 1 - r) / 2);
      const dome = mesh(new THREE.SphereGeometry(r, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2), m);
      place(dome, 0, base + H - r);
      standingLeads(c, fp, base);
      break;
    }
    case 'button': {
      const box = mesh(new THREE.BoxGeometry(L, 3.5, W), black);
      place(box, 0, 1.75);
      const cap = mesh(new THREE.CylinderGeometry(1.75, 1.75, H - 3.5, 20), mat('#374151'));
      place(cap, 0, 3.5 + (H - 3.5) / 2);
      standingLeads(c, fp, 0.3);
      break;
    }
    case 'slide-switch': {
      const box = mesh(new THREE.BoxGeometry(L, H - 1.5, W), mat('#9ca3af', { metal: true }));
      place(box, 0, (H - 1.5) / 2);
      const lever = mesh(new THREE.BoxGeometry(1.5, 1.5, 1.5), black);
      place(lever, 0.8, H - 0.75);
      standingLeads(c, fp, 0.3);
      break;
    }
    case 'pot': {
      const box = mesh(new THREE.BoxGeometry(L, H - 2, W), mat(fp.color));
      place(box, 0, (H - 2) / 2 + 0.5);
      const knob = mesh(new THREE.CylinderGeometry(3, 3, 2, 24), mat('#f8fafc'));
      place(knob, 0, H - 0.5);
      const slot = mesh(new THREE.BoxGeometry(4.5, 0.5, 0.8), mat('#64748b'));
      place(slot, 0, H + 0.55);
      standingLeads(c, fp, 0.5);
      break;
    }
    case 'varcap': {
      const box = mesh(new THREE.BoxGeometry(L, H, W), mat(fp.color, { opacity: 0.85 }));
      place(box, 0, H / 2 + 0.3);
      const shaft = mesh(new THREE.CylinderGeometry(3, 3, 5, 24), mat('#475569'));
      place(shaft, 0, H + 2.8);
      standingLeads(c, fp, 0.3);
      break;
    }
    case 'to92': {
      const base = 3;
      const r = L / 2;
      // Medio cilindro con la parte redonda detrás y la cara plana hacia la marca.
      const m = fp.mark ?? { x: 1, y: 0 };
      const ctr = c.at(fp.center);
      const half = mesh(new THREE.CylinderGeometry(r, r, H, 24, 1, false, 0, Math.PI), black);
      half.rotation.y = Math.atan2(m.y, -m.x);
      half.position.set(ctr.x, base + H / 2, ctr.z);
      c.group.add(half);
      const flat = mesh(new THREE.BoxGeometry(L, H, 0.05), black);
      flat.rotation.y = Math.atan2(m.x, m.y);
      flat.position.set(ctr.x, base + H / 2, ctr.z);
      c.group.add(flat);
      standingLeads(c, fp, base);
      break;
    }
    case 'to220': {
      const base = 2.5;
      const body = mesh(new THREE.BoxGeometry(L, 9, W), black);
      place(body, 0, base + 4.5);
      // Aleta metálica detrás (al lado contrario de la cara frontal).
      const tab = mesh(new THREE.BoxGeometry(L, H, 1.3), mat(SILVER, { metal: true }));
      place(tab, 0, base + H / 2, -Math.sign(markV || 1) * (W / 2 + 0.65));
      standingLeads(c, fp, base);
      break;
    }
    case 'dip': {
      const base = 0.8;
      const body = mesh(new THREE.BoxGeometry(L, 3.3, W), black);
      place(body, 0, base + 1.65);
      const dimple = mesh(new THREE.CylinderGeometry(0.6, 0.6, 0.05, 16), mat('#374151'));
      place(dimple, Math.sign(markU || 1) * (L / 2 - 1.2), base + 3.33, 0);
      for (const pad of [...fp.pads.values(), ...fp.free.map((f) => f.at)]) {
        const p = c.at(pad);
        const pin = mesh(new THREE.BoxGeometry(0.5, base + 2, 0.5), mat(TIN, { metal: true }));
        pin.position.set(p.x, (base + 2) / 2 - BOARD_MM / 2, p.z);
        c.group.add(pin);
      }
      break;
    }
    case 'header': {
      const box = mesh(new THREE.BoxGeometry(L, 2.5, W), black);
      place(box, 0, 1.25);
      const gold = mat('#d4af37', { metal: true });
      for (const pad of fp.pads.values()) {
        const p = c.at(pad);
        const pin = mesh(new THREE.BoxGeometry(0.64, 11.5, 0.64), gold);
        pin.position.set(p.x, 11.5 / 2 - 3, p.z);
        c.group.add(pin);
      }
      break;
    }
    case 'seven-segment': {
      const box = mesh(new THREE.BoxGeometry(L, H, W), mat('#111827'));
      place(box, 0, H / 2 + 0.5);
      const seg = mat('#ef4444', { emissive: '#ef4444' });
      const s = (du: number, dv: number, lu: number, lv: number) => place(mesh(new THREE.BoxGeometry(lu, 0.1, lv), seg), du, H + 0.55, dv);
      const a = W * 0.18;
      s(0, -2 * a, L * 0.45, 0.9);
      s(0, 0, L * 0.45, 0.9);
      s(0, 2 * a, L * 0.45, 0.9);
      for (const du of [-L * 0.25, L * 0.25]) for (const dv of [-a, a]) s(du, dv, 0.9, 2 * a * 0.9);
      standingLeads(c, fp, 0.5);
      break;
    }
    default: {
      // Las de superficie apoyan en la placa y su contorno ya es el del cuerpo.
      const smd = fp.pads.size === 0;
      const box = mesh(new THREE.BoxGeometry(smd ? L : Math.max(L - 1, 2), H, smd ? W : Math.max(W - 1, 2)), mat(fp.color, { opacity: smd ? 1 : 0.9 }));
      place(box, 0, H / 2 + (smd ? 0.05 : 0.5));
      standingLeads(c, fp, 0.5);
    }
  }
}

/** Placa importada: sus contornos, sus recortes y sus agujeros, también los alargados. */
function importedMesh(layout: PcbLayout, art: ImportedArt, at: (p: Point) => THREE.Vector3): THREE.Mesh {
  const flat = (p: Point): THREE.Vector2 => {
    const v = at(p);
    return new THREE.Vector2(v.x, -v.z);
  };
  const outer = art.outline.filter((o) => !o.hole).map((o) => ({ shape: new THREE.Shape(o.pts.map(flat)), region: new Region(o.pts) }));
  const owner = (p: Point) => outer.find((o) => o.region.has(p))?.shape;
  for (const o of art.outline) if (o.hole) owner(o.pts[0] as Point)?.holes.push(new THREE.Path(o.pts.map(flat)));
  for (const p of [...layout.pads, ...layout.vias.map((v): PcbVia & { readonly slot?: Point } => v)]) {
    if (p.drill === 0) continue;
    const c = flat(p);
    const hole = new THREE.Path();
    const r = p.drill / 2;
    if (p.slot) {
      const [dx, dy] = [p.slot.x * PITCH_MM, -p.slot.y * PITCH_MM];
      const a = Math.atan2(dy, dx);
      hole.absarc(c.x + dx, c.y + dy, r, a - Math.PI / 2, a + Math.PI / 2, false);
      hole.absarc(c.x - dx, c.y - dy, r, a + Math.PI / 2, a + (3 * Math.PI) / 2, false);
    } else hole.absarc(c.x, c.y, r, 0, Math.PI * 2, true);
    owner(p)?.holes.push(hole);
  }
  const geo = new THREE.ExtrudeGeometry(outer.map((o) => o.shape), { depth: BOARD_MM, bevelEnabled: false, curveSegments: 6 });
  geo.rotateX(-Math.PI / 2);
  geo.translate(0, -BOARD_MM, 0);
  const m = mesh(geo, mat(MASK));
  m.receiveShadow = true;
  return m;
}

/** Cobre de una cara importada en una sola malla: miles de pistas sueltas irían a tirones. */
function importedCopper(layout: PcbLayout, art: ImportedArt, side: 'top' | 'bottom', at: (p: Point) => THREE.Vector3): THREE.Object3D[] {
  const up = side === 'top';
  const surface = (level: number) => {
    const pos: number[] = [];
    const y = up ? level : -BOARD_MM - level;
    const add = (pts: readonly THREE.Vector3[], faces: readonly number[][]) => {
      for (const [a = 0, b = 0, c = 0] of faces) for (const i of [a, b, c]) pos.push(pts[i]?.x ?? 0, y, pts[i]?.z ?? 0);
    };
    return {
      polygon: (poly: readonly Point[]) => {
        const pts = poly.map(at);
        add(pts, THREE.ShapeUtils.triangulateShape(pts.map((v) => new THREE.Vector2(v.x, v.z)), []));
      },
      disc: (p: Point, r: number) => {
        const c = at(p);
        const n = 12;
        const pts = Array.from({ length: n }, (_, i) => new THREE.Vector3(c.x + r * Math.cos((i / n) * 2 * Math.PI), 0, c.z + r * Math.sin((i / n) * 2 * Math.PI)));
        add(pts, Array.from({ length: n - 2 }, (_, i) => [0, i + 1, i + 2]));
      },
      track: (s: PcbSegment) => {
        const [a, b] = [at(s.a), at(s.b)];
        const w = (s.width ?? TRACE_MM) / 2;
        const d = new THREE.Vector3().subVectors(b, a).normalize().multiplyScalar(w);
        const v = new THREE.Vector3(-d.z, 0, d.x);
        const [p, q] = [a.clone().sub(d), b.clone().add(d)];
        add([p.clone().add(v), q.clone().add(v), q.clone().sub(v), p.clone().sub(v)], [[0, 1, 2], [0, 2, 3]]);
      },
      build: (m: THREE.Material): THREE.Mesh => {
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
        geo.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, i) => (i % 3 === 1 ? (up ? 1 : -1) : 0)), 3));
        return new THREE.Mesh(geo, m);
      },
    };
  };
  const buried = surface(0.01);
  for (const f of art.fills) if (f.layer === side) buried.polygon(f.pts);
  for (const s of layout.traces) if ((s.layer === 'top') === up) buried.track(s);
  for (const v of layout.vias) if (!v.layers || v.layers.includes(side)) buried.disc(v, v.diameter / 2);
  const bare = surface(0.03);
  for (const p of layout.pads) if (!p.layers || p.layers.includes(side)) for (const poly of p.shape ?? []) bare.polygon(poly);
  const drilled = surface(0.04);
  // Los agujeros, oscuros sobre el cobre: el estaño no los tapa.
  for (const p of layout.pads) if (p.drill > 0 && !p.slot) drilled.disc(p, p.drill / 2);
  for (const v of layout.vias) if (!v.layers || v.layers.includes(side)) drilled.disc(v, v.drill / 2);
  // El cobre bajo la máscara se ve verde claro; los pads, estañados. Por los dos lados: el triangulador no fija el sentido.
  return [buried.build(flatMat('#1f7a43')), bare.build(flatMat(TIN)), drilled.build(flatMat('#0b1220'))];
}

const flatMats = new Map<string, THREE.Material>();
function flatMat(color: string): THREE.Material {
  let m = flatMats.get(color);
  if (!m) {
    m = new THREE.MeshStandardMaterial({ color, roughness: 0.5, metalness: 0.1, side: THREE.DoubleSide });
    flatMats.set(color, m);
  }
  return m;
}

/** Placa con el contorno (esquina recortada) y los agujeros taladrados. */
function boardMesh(layout: PcbLayout, at: (p: Point) => THREE.Vector3): THREE.Mesh {
  if (layout.imported) return importedMesh(layout, layout.imported, at);
  const { x, y, width, height } = layout.board;
  const ch = 3 / PITCH_MM;
  const corner = [
    { x: x + ch, y },
    { x: x + width, y },
    { x: x + width, y: y + height },
    { x, y: y + height },
    { x, y: y + ch },
  ].map(at);
  // La forma se dibuja en (X, −Z) y se extruye hacia +Z; después se gira para que quede en XZ.
  const shape = new THREE.Shape(corner.map((v) => new THREE.Vector2(v.x, -v.z)));
  for (const p of [...layout.pads, ...layout.vias]) {
    const c = at(p);
    const hole = new THREE.Path();
    hole.absarc(c.x, -c.z, p.drill / 2, 0, Math.PI * 2, true);
    shape.holes.push(hole);
  }
  const geo = new THREE.ExtrudeGeometry(shape, { depth: BOARD_MM, bevelEnabled: false, curveSegments: 12 });
  geo.rotateX(-Math.PI / 2);
  geo.translate(0, -BOARD_MM, 0);
  const m = mesh(geo, mat(MASK));
  m.receiveShadow = true;
  return m;
}

/** Rectángulos planos unidos en una sola malla (el plano de tierra tiene miles). */
function flatRects(rects: readonly { x0: number; x1: number; z0: number; z1: number }[], y: number): THREE.BufferGeometry {
  const pos: number[] = [];
  const normal: number[] = [];
  for (const { x0, x1, z0, z1 } of rects) {
    // Mirando hacia abajo (−Y).
    pos.push(x0, y, z0, x1, y, z0, x1, y, z1, x0, y, z0, x1, y, z1, x0, y, z1);
    for (let i = 0; i < 6; i++) normal.push(0, -1, 0);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  return geo;
}

export interface Board3D {
  readonly group: THREE.Group;
  /** Medidas de la placa en mm (ancho en X, fondo en Z). */
  readonly size: { readonly width: number; readonly depth: number };
}

export function buildBoard3D(layout: PcbLayout): Board3D {
  const group = new THREE.Group();
  const cx = layout.board.x + layout.board.width / 2;
  const cy = layout.board.y + layout.board.height / 2;
  const at = (p: Point) => new THREE.Vector3((p.x - cx) * PITCH_MM, 0, (p.y - cy) * PITCH_MM);
  const c: Ctx = { at, group };
  group.add(boardMesh(layout, at));

  const { imported } = layout;
  if (imported) for (const side of ['top', 'bottom'] as const) group.add(...importedCopper(layout, imported, side, at));

  // Cobre estañado en la cara de abajo (y en la de arriba, si la placa es de dos caras).
  const tin = mat(COPPER, { metal: true });
  const yCu = -BOARD_MM - 0.02;
  for (const t of imported ? [] : layout.traces) {
    const a = at(t.a);
    const b = at(t.b);
    const len = a.distanceTo(b);
    const width = t.width ?? TRACE_MM;
    const seg = mesh(new THREE.BoxGeometry(len + width, 0.04, width), tin);
    seg.position.set((a.x + b.x) / 2, t.layer === 'top' ? 0.01 : yCu, (a.z + b.z) / 2);
    seg.rotation.y = -Math.atan2(b.z - a.z, b.x - a.x);
    group.add(seg);
  }
  if (layout.plane) {
    const half = PLANE_BRUSH_MM / 2;
    const rects = [...layout.plane.runs, ...layout.plane.spokes].map((s) => {
      const a = at(s.a);
      const b = at(s.b);
      return { x0: Math.min(a.x, b.x) - half, x1: Math.max(a.x, b.x) + half, z0: Math.min(a.z, b.z) - half, z1: Math.max(a.z, b.z) + half };
    });
    group.add(new THREE.Mesh(flatRects(rects, yCu), tin));
  }
  for (const v of imported ? [] : layout.vias) {
    const c0 = at(v);
    const barrel = mesh(new THREE.CylinderGeometry(v.diameter / 2, v.diameter / 2, BOARD_MM + 0.08, 20, 1, true), tin);
    barrel.position.set(c0.x, -BOARD_MM / 2, c0.z);
    group.add(barrel);
    for (const top of [true, false]) {
      const ring = mesh(new THREE.RingGeometry(v.drill / 2, v.diameter / 2, 20), tin);
      ring.rotateX(top ? -Math.PI / 2 : Math.PI / 2);
      ring.position.set(c0.x, top ? 0.04 : yCu - 0.03, c0.z);
      group.add(ring);
    }
  }
  for (const p of imported ? [] : layout.pads) {
    if (layout.sides === 2) {
      const upper = mesh(new THREE.RingGeometry(p.drill / 2, p.diameter / 2, 24), mat(TIN, { metal: true }));
      upper.rotateX(-Math.PI / 2);
      upper.position.set(at(p).x, 0.04, at(p).z);
      group.add(upper);
    }
    const ring = mesh(new THREE.RingGeometry(p.drill / 2, p.diameter / 2, 24), mat(TIN, { metal: true }));
    ring.rotateX(Math.PI / 2);
    const v = at(p);
    ring.position.set(v.x, yCu - 0.03, v.z);
    group.add(ring);
    // Gota de estaño de la soldadura.
    const blob = mesh(new THREE.SphereGeometry(p.diameter / 2 - 0.1, 16, 8, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), mat(TIN, { metal: true }));
    blob.scale.y = 0.6;
    blob.position.set(v.x, yCu - 0.03, v.z);
    group.add(blob);
  }

  // Serigrafía: contornos y referencias en blanco sobre la cara de las piezas.
  const silkPts: THREE.Vector3[] = [];
  const seg = (a: THREE.Vector3, b: THREE.Vector3, y = imported ? 0.05 : 0.02) => silkPts.push(new THREE.Vector3(a.x, y, a.z), new THREE.Vector3(b.x, y, b.z));
  for (const part of layoutSilk(layout))
    for (const s of part.shapes) {
      if (s.t === 'poly') {
        const pts = s.close ? [...s.pts, s.pts[0] as Point] : s.pts;
        for (let i = 0; i + 1 < pts.length; i++) seg(at(pts[i] as Point), at(pts[i + 1] as Point), s.side ? -BOARD_MM - 0.05 : undefined);
      } else if (s.t === 'text') {
        const o = at(s.at);
        for (const stroke of strokeText(s.text, o.x, -o.z, s.size, s.anchor))
          for (let i = 0; i + 1 < stroke.length; i++) {
            const [x0, y0] = stroke[i] as [number, number];
            const [x1, y1] = stroke[i + 1] as [number, number];
            seg(new THREE.Vector3(x0, 0, -y0), new THREE.Vector3(x1, 0, -y1));
          }
      }
    }
  group.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(silkPts), new THREE.LineBasicMaterial({ color: SILK })));

  // Piezas.
  for (const part of layout.parts) {
    if (!part.footprint) continue;
    const prop = part.def.valueProperty;
    const raw = prop ? part.inst.props[prop] ?? part.def.properties.find((p) => p.key === prop)?.default : undefined;
    const value = typeof raw === 'number' ? raw : undefined;
    if (!imported?.under.has(part.inst.ref)) {
      addPart(c, part.footprint, value);
      continue;
    }
    // Montada por abajo: la misma pieza, reflejada respecto al plano medio de la placa.
    const below = new THREE.Group();
    addPart({ at, group: below }, part.footprint, value);
    below.scale.y = -1;
    below.position.y = -BOARD_MM;
    group.add(below);
  }

  // Puentes de cable estañado por encima de la placa.
  for (const j of layout.jumpers) {
    const a = at(j.a);
    const b = at(j.b);
    const h = 1;
    const m = mat(TIN, { metal: true });
    group.add(rod(new THREE.Vector3(a.x, -BOARD_MM - 1, a.z), new THREE.Vector3(a.x, h, a.z), LEAD_R, m));
    group.add(rod(new THREE.Vector3(a.x, h, a.z), new THREE.Vector3(b.x, h, b.z), LEAD_R, m));
    group.add(rod(new THREE.Vector3(b.x, h, b.z), new THREE.Vector3(b.x, -BOARD_MM - 1, b.z), LEAD_R, m));
  }

  // Cables de las piezas que van fuera de la placa (pila, antena…): rojo el «+», negro el resto.
  for (const p of layout.pads) {
    if (p.kind !== 'external') continue;
    const v = at(p);
    const plus = p.pins.some((n) => /\.\+$|VCC|5V|IN$/.test(n));
    const m = mat(plus ? '#dc2626' : '#1f2937');
    const up = new THREE.Vector3(v.x, 4, v.z);
    group.add(rod(new THREE.Vector3(v.x, -BOARD_MM - 0.8, v.z), up, 0.6, m));
    const out = up.clone().add(new THREE.Vector3(v.x >= 0 ? 8 : -8, 3, 0));
    group.add(rod(up, out, 0.6, m));
  }

  return { group, size: { width: layout.board.width * PITCH_MM, depth: layout.board.height * PITCH_MM } };
}

/** Libera las geometrías de la escena (los materiales se comparten entre escenas). */
export function disposeBoard3D(group: THREE.Group): void {
  group.traverse((o) => {
    if (o instanceof THREE.Mesh || o instanceof THREE.LineSegments) o.geometry.dispose();
  });
}
