import type { TalkState } from '../../store/talk.ts';
import { makeFlat } from './flat.ts';
import { Labels, type LabelSource } from './labels.ts';
import type { Brain } from './load.ts';
import { Mood } from './mood.ts';
import { FORMS, readColors, regionColor, type Painter, type Picture } from './picture.ts';
import { placesOf } from './place.ts';
import { makeScene } from './scene.ts';
import { REGION_LIST, type Point } from './shape.ts';
import type { Anchor, BrainCanvasProps, BrainData, BrainNode } from './types.ts';
import { CENTER, clamp, facing, HOME, MAX_PITCH, MAX_ZOOM, MIN_PITCH, MIN_ZOOM, nearestTurn, View } from './view.ts';

type StageProps = Omit<BrainCanvasProps, 'label' | 'className'>;

/** Radians in a second while the brain turns by itself. */
const SPIN = 0.055;
/** Milliseconds without a touch before it turns again. */
const REST = 5000;
/** Milliseconds it turns, with marks running along the links. Then it rests, and costs nothing until someone touches it again. */
const SHOW = 20_000;
/** Milliseconds between two pictures of the slow turn. The next frame of the screen comes on top, which makes 30 a second. */
const SLOW = 26;
const TURN_TIME = 700;
const GROW_TIME = 650;
/** Above 1 a note shows through the brain by the rest, so that every link of the chosen note leads somewhere. */
const LINKED = 1.45;
const PULSE_TIME = 1100;
const QUIET_REGION = 0.3;
/** How bright notes stay, and how much of the links, while a conversation has the stage. */
const ASIDE = { notes: 0.4, links: 0.4 };
/** Milliseconds for something that was saved: the line draws, the area lights up, and both go. */
const LAND_TIME = 1500;
const LAND_GROW = 650;
/** More at once would be a firework. */
const MOST_LANDINGS = 3;
/** Marks with a form of their own are at least this large, in CSS pixels. */
const SMALLEST = { subscription: 7, soon: 10, defect: 8 };

const soft = (t: number): number => (t < 0.5 ? 4 * t ** 3 : 1 - (2 - 2 * t) ** 3 / 2);

const isSkill = (node: BrainNode): boolean => node.id.startsWith('skill:');

/** Moves every number a step toward its aim. Returns false when all have arrived. */
function approach(values: Float32Array, aims: Float32Array, step: number, close = 0.004): boolean {
  let moving = false;
  for (let i = 0; i < values.length; i++) {
    const way = aims[i]! - values[i]!;
    if (Math.abs(way) < close) values[i] = aims[i]!;
    else {
      values[i] = values[i]! + way * step;
      moving = true;
    }
  }
  return moving;
}

/** Runs one brain on the page: motion, pointer, labels and drawing. React only passes it new wishes. */
export class Stage {
  private readonly host: HTMLElement;
  private readonly canvas = document.createElement('canvas');
  private readonly brain: Brain;
  private readonly painter: Painter;
  private readonly labels: Labels;
  private readonly picture: Picture;
  private readonly view = new View();
  private readonly anchors: Anchor[];
  private readonly anchorPoints: { at: Point; face: Point }[];
  private readonly calm = matchMedia('(prefers-reduced-motion: reduce)');
  private readonly stop = new AbortController();
  private readonly watchers: { disconnect: () => void }[] = [];
  /** Without WebGL the brain stands still. */
  private readonly flat: boolean;

  private props: StageProps = { data: { nodes: [], edges: [] } };
  private nodes: BrainNode[] = [];
  private faces: Point[] = [];
  private readonly places = new Map<string, number>();
  private neighbours: number[][] = [];
  /** The two notes of every link. */
  private pairs: [number, number][] = [];
  private order: number[] = [];
  private regionAims = new Float32Array(REGION_LIST.length * 4);
  private levelAims: Float32Array = new Float32Array(0);
  private quietAim = 0;

  private frame = 0;
  private last = 0;
  private dirty = true;
  private seen = true;
  /** Someone works in another window. */
  private behind = false;
  private turn: { from: { yaw: number; pitch: number }; to: { yaw: number; pitch: number }; start: number } | null = null;
  private speed = { yaw: 0, pitch: 0 };
  private zoomAim = 1;
  private movedAt = 0;
  /** A new brain turns right away. */
  private touchedAt = performance.now() - REST;
  private spinning = 0;
  private grewAt = 0;
  /** The space for the brain: middle x and y, width, height. */
  private readonly space = new Float32Array(4);
  private readonly spaceAims = new Float32Array(4);
  private nextPulse = 0;
  /** When it may turn by itself again. */
  private restEnds = Infinity;
  private alarm = 0;
  /** The next picture of something slow is on its way. */
  private pacing = false;
  private readonly pointers = new Map<number, { x: number; y: number }>();
  private press: { x: number; y: number; moved: boolean } | null = null;
  private pointer: { x: number; y: number } | null = null;
  private pinch = 0;
  /** Where the canvas began on the screen. */
  private left: number | null = null;
  private readonly mood = new Mood();
  /** Notes with something new in them that still have to be shown. */
  private landings: string[] = [];
  private landedAt = 0;
  /** The note that is shown right now, or -1. */
  private landed = -1;
  private hoverAt = { x: 0, y: 0 };

  constructor(host: HTMLElement, labelLayer: HTMLElement, brain: Brain) {
    this.host = host;
    this.brain = brain;
    host.prepend(this.canvas);
    let painter: Painter;
    let flat = false;
    try {
      painter = makeScene(this.canvas, brain.dots);
    } catch {
      painter = makeFlat(this.canvas, brain.dots);
      flat = true;
    }
    this.painter = painter;
    this.flat = flat;
    this.labels = new Labels(labelLayer);
    this.picture = {
      colors: readColors(host),
      regions: new Float32Array(REGION_LIST.length * 4),
      notes: { count: 0, at: new Float32Array(0), hue: new Float32Array(0), form: new Float32Array(0), size: new Float32Array(0), level: new Float32Array(0) },
      links: { count: 0, from: new Float32Array(0), to: new Float32Array(0), lit: new Float32Array(0) },
      chosen: -1,
      hovered: -1,
      grown: 0,
      quiet: 0,
      pulses: new Float32Array(12),
      mood: this.mood,
      landing: { region: -1, light: 0, color: [1, 1, 1], to: new Float32Array(3), grown: 0, line: 0 },
    };
    this.anchorPoints = REGION_LIST.map((_, region) => this.middleOfRegion(region));
    this.anchors = REGION_LIST.map((region) => ({ region, x: 0, y: 0, front: false }));
    this.listen();
  }

  /** The dot in the middle of a region, and the side to see it from. */
  private middleOfRegion(region: number): { at: Point; face: Point } {
    const { positions, regions, count } = this.brain.dots;
    const mean: Point = [0, 0, 0];
    for (let i = 0; i < count; i++) if (regions[i] === region) for (let axis = 0; axis < 3; axis++) mean[axis]! += positions[i * 3 + axis]!;
    const stem = REGION_LIST[region] === 'brainstem';
    // The stem and the cerebellum are symmetric, so their middle lies inside. See them from behind and the side.
    const face: Point = stem ? [0.8, -0.1, 0.6] : REGION_LIST[region] === 'cerebellum' ? [0.5, -0.15, -1] : [mean[0], mean[1], mean[2]];
    const size = Math.hypot(...face);
    let best = -Infinity;
    let at: Point = CENTER;
    for (let i = 0; i < count; i++) {
      if (regions[i] !== region) continue;
      const p: Point = [positions[i * 3]!, positions[i * 3 + 1]!, positions[i * 3 + 2]!];
      const far = (p[0] * face[0] + p[1] * face[1] + p[2] * face[2]) / size - (stem ? 4 * Math.abs(p[1] + 0.42) : 0);
      if (far > best) {
        best = far;
        at = p;
      }
    }
    return { at, face };
  }

  /* ---------- Wishes from React ---------- */

  set(props: StageProps): void {
    const before = this.props;
    this.props = props;
    const first = this.levelAims.length === 0 && !this.nodes.length;
    if (first && props.home) Object.assign(this.view, props.home);
    const fresh = first || before.data !== props.data;
    if (fresh) this.replaceData(props.data);
    const chosen = props.focus ? (this.places.get(props.focus) ?? -1) : -1;
    const newChoice = chosen !== this.picture.chosen;
    if (fresh || newChoice || before.highlight !== props.highlight || before.matches !== props.matches || before.red !== props.red) {
      this.picture.chosen = chosen;
      this.aim();
    }
    if (chosen >= 0 && (newChoice || fresh)) {
      if (newChoice) this.grewAt = performance.now();
      if (newChoice) this.turnTo(this.faces[chosen]!);
    } else if (props.highlight && before.highlight !== props.highlight) {
      const { at, face } = this.anchorPoints[REGION_LIST.indexOf(props.highlight)]!;
      this.updateView();
      if (this.view.clarity(...at) < 0.6) this.turnTo(face);
    }
    if (before.resetKey !== props.resetKey && !first) this.reset();
    if (!!before.talk !== !!props.talk) {
      // Large and whole for the conversation. After it the brain rests, until someone touches it.
      if (props.talk) this.zoomAim = 1;
      else this.touchedAt = performance.now() - REST - SHOW;
      this.aim();
    }
    // Switched on, it shows right away what that means.
    if (props.spin && !before.spin) this.touchedAt = performance.now() - REST;
    this.aimSpace();
    if (first) {
      this.space.set(this.spaceAims);
      this.finishTurn();
    }
    this.wake();
  }

  /** How the conversation goes, for the dots. */
  hear(state: TalkState, level: number): void {
    this.mood.hear(state, level);
    // While it moves slowly the next picture has its time already, and a louder voice does not bring it forward.
    if (!this.pacing) this.next();
  }

  /** Something was saved in these notes: their areas light up, one after the other. None ends it. */
  land(ids: readonly string[]): void {
    this.landings = ids.slice(0, MOST_LANDINGS);
    if (!ids.length && this.landed >= 0) this.landedAt = Math.min(this.landedAt, performance.now() - LAND_TIME + 300);
    if (!this.pacing) this.next();
  }

  /** Works out where the brain should stand, next to what covers the edges. */
  private aimSpace(): void {
    const { width, height } = this.view;
    const { offset = { x: 0, y: 0 }, inset: { top = 0, right = 0, bottom = 0 } = {} } = this.props;
    const free = { width: Math.max(80, width - right), height: Math.max(80, height - top - bottom) };
    this.spaceAims[0] = free.width / 2 + offset.x * width;
    this.spaceAims[1] = top + free.height / 2 + offset.y * height;
    this.spaceAims[2] = free.width;
    this.spaceAims[3] = free.height;
  }

  private updateView(): void {
    const [x, y, width, height] = this.space;
    this.view.update(x, y, width, height);
  }

  private replaceData(data: BrainData): void {
    const { nodes, edges } = data;
    const { picture, places } = this;
    const old = new Map(this.nodes.map((node, i) => [node.id, picture.notes.level[i]!]));
    const chosenId = this.nodes[picture.chosen]?.id;
    const placed = placesOf(data, this.brain);
    this.nodes = nodes;
    places.clear();
    nodes.forEach((node, i) => places.set(node.id, i));
    const notes = { count: nodes.length, at: new Float32Array(nodes.length * 3), hue: new Float32Array(nodes.length), form: new Float32Array(nodes.length), size: new Float32Array(nodes.length), level: new Float32Array(nodes.length) };
    // Many notes get smaller marks, so the brain stays visible between them.
    const count = nodes.filter((node) => !isSkill(node)).length;
    const base = clamp(7.2 - Math.log2(Math.max(1, count / 60)) * 0.75, 3.2, 6);
    this.faces = nodes.map((node, i) => {
      const { at, face } = placed.get(node.id)!;
      notes.at.set(at, i * 3);
      notes.hue[i] = node.hue ?? 8;
      notes.form[i] = FORMS[node.mark ?? 'note'];
      const size = isSkill(node) ? 2.6 : base + Math.min(4, 0.9 * Math.log2(1 + node.degree));
      // A form needs a few pixels to be seen.
      notes.size[i] = node.mark ? Math.max(size, SMALLEST[node.mark]) : size;
      notes.level[i] = old.get(node.id) ?? 0;
      return face;
    });
    const pairs = edges.map(([a, b]) => [places.get(a), places.get(b)]).filter((pair): pair is [number, number] => pair[0] !== undefined && pair[1] !== undefined);
    const links = { count: pairs.length, from: new Float32Array(pairs.length * 3), to: new Float32Array(pairs.length * 3), lit: new Float32Array(pairs.length) };
    this.neighbours = nodes.map(() => []);
    this.pairs = pairs;
    pairs.forEach(([a, b], i) => {
      links.from.set(placed.get(nodes[a]!.id)!.at, i * 3);
      links.to.set(placed.get(nodes[b]!.id)!.at, i * 3);
      this.neighbours[a]!.push(b);
      this.neighbours[b]!.push(a);
    });
    picture.notes = notes;
    picture.links = links;
    picture.chosen = chosenId === undefined ? -1 : (places.get(chosenId) ?? -1);
    picture.hovered = -1;
    picture.pulses.fill(0);
    this.endLanding();
    this.levelAims = new Float32Array(nodes.length);
    this.labels.clear();
    this.painter.replace(picture);
  }

  /** Decides how bright everything should be. */
  private aim(): void {
    const { highlight, matches } = this.props;
    const { colors, chosen, links } = this.picture;
    const near = new Set(this.neighbours[chosen]);
    this.nodes.forEach((node, i) => {
      let level = 1;
      if (chosen >= 0) level = near.has(i) ? LINKED : i === chosen ? 1 : 0.32;
      else if (matches) level = matches.has(node.id) ? 1 : 0.12;
      else if (highlight) level = node.region === highlight ? 1 : 0.2;
      else if (this.props.talk) level = i === this.landed ? 1 : ASIDE.notes;
      this.levelAims[i] = level;
    });
    REGION_LIST.forEach((region, i) => {
      const lit = region === highlight;
      const area = this.props.hues?.[region] ?? this.nodes.find((node) => node.region === region)?.hue;
      const color = regionColor(colors, lit && area != null ? colors.areas[area]! : null, this.props.red?.[region] ?? 0);
      const strength = highlight ? (lit ? 1.15 : QUIET_REGION) : chosen >= 0 || matches ? 0.62 : 1;
      this.regionAims.set([...color, strength], i * 4);
    });
    this.pairs.forEach(([a, b], i) => (links.lit[i] = a === chosen ? 1 : b === chosen ? -1 : 0));
    const share = clamp(1.9 / Math.sqrt(Math.max(1, links.count)), 0.03, 0.17);
    this.quietAim = share * (chosen >= 0 ? 0.35 : highlight || matches ? 0.25 : this.props.talk ? ASIDE.links : 1) * (colors.light ? 1.1 : 1);
    // Names: the chosen note, its neighbours, then the notes with most links.
    const byLinks = this.nodes.map((_, i) => i).sort((a, b) => this.nodes[b]!.degree - this.nodes[a]!.degree || (this.nodes[a]!.id < this.nodes[b]!.id ? -1 : 1));
    this.order = [...(chosen >= 0 ? [chosen] : []), ...byLinks.filter((i) => near.has(i)), ...byLinks.filter((i) => !near.has(i) && i !== chosen && this.levelAims[i]! >= 1)];
    this.painter.relight(this.picture);
  }

  /** Call after the theme changed. */
  repaint(): void {
    this.picture.colors = readColors(this.host);
    this.aim();
    this.wake();
  }

  private reset(): void {
    this.turnTo(null);
    this.zoomAim = 1;
  }

  /** Turns so that a face looks at the viewer, or back to the first view. */
  private turnTo(face: Point | null): void {
    const { yaw, pitch } = this.view;
    const to = face ? facing(face) : (this.props.home ?? HOME);
    this.speed = { yaw: 0, pitch: 0 };
    this.touchedAt = performance.now();
    this.turn = { from: { yaw, pitch }, to: { yaw: nearestTurn(yaw, to.yaw), pitch: to.pitch }, start: performance.now() };
    if (this.still) this.finishTurn();
  }

  private finishTurn(): void {
    if (this.turn) Object.assign(this.view, this.turn.to);
    this.turn = null;
  }

  private get still(): boolean {
    return this.flat || this.calm.matches;
  }

  /* ---------- Frames ---------- */

  /** Asks for a new picture. Frames stop by themselves when nothing moves. */
  private wake(): void {
    this.dirty = true;
    clearTimeout(this.alarm);
    if (this.away) this.pause();
    else this.next();
  }

  /** One frame at a time, however many parts ask for it. */
  private next(): void {
    if (!this.away) this.frame ||= requestAnimationFrame(this.step);
  }

  /** Nobody can see the brain. */
  private get away(): boolean {
    return !this.seen || document.hidden;
  }

  /** Stops everything. What was asked for is drawn when someone can see it again. */
  private pause(): void {
    cancelAnimationFrame(this.frame);
    clearTimeout(this.alarm);
    this.frame = 0;
    this.last = 0;
    this.pacing = false;
  }

  private readonly step = (now: number): void => {
    this.frame = 0;
    const passed = Math.min(50, now - (this.last || now));
    this.last = now;
    const pace = this.move(now, passed);
    if (pace !== 'rest' || this.dirty) {
      this.dirty = false;
      const { view, picture, props } = this;
      this.updateView();
      if (this.pointer && !this.press) this.hover();
      this.names.resting = pace === 'rest';
      this.painter.draw(view, picture);
      const most = this.quietly ? (this.landed >= 0 ? 1 : 0) : props.labels === 'all' ? 70 : props.labels === 'none' ? (picture.chosen >= 0 ? 1 : 0) : picture.chosen >= 0 ? 14 : 7;
      if (this.labels.place(view, this.quietly ? (this.landed >= 0 ? [this.landed] : []) : this.order, most, this.names, this.still ? 1000 : passed)) this.dirty = true;
      if (props.onAnchors) this.reportAnchors(props.onAnchors);
    } else if (this.pointer && !this.press) this.hover();
    this.pacing = pace === 'slow';
    if (pace === 'slow') this.sleep(SLOW);
    else if (pace === 'quick' || this.dirty) {
      this.dirty = true;
      this.next();
    } else {
      this.last = 0;
      this.sleep(this.quietFor(now));
    }
  };

  private sleep(time: number): void {
    clearTimeout(this.alarm);
    if (time < Infinity) this.alarm = window.setTimeout(() => this.wake(), time);
  }

  /** Nothing moves now. Says how long until the next thing starts by itself, so waiting costs nothing. */
  private quietFor(now: number): number {
    const pulses = this.lively(now) && !this.still && this.picture.links.count > 0;
    // With reduced motion a lit area stands still until its time is over.
    const landing = this.landed >= 0 ? this.landedAt + LAND_TIME : Infinity;
    return Math.max(0, Math.min(this.restEnds, landing, pulses ? this.nextPulse : Infinity) - now) + 1;
  }

  /** True for a short time after the last touch, in the window someone works in. Only then does anything move by itself. */
  private lively(now: number): boolean {
    return !!this.props.spin && !this.props.talk && !this.behind && now - this.touchedAt < REST + SHOW;
  }

  /** Only what was just saved has a name while a conversation has the stage. */
  private get quietly(): boolean {
    return !!this.props.talk && this.picture.chosen < 0;
  }

  private readonly names: LabelSource = {
    text: (note: number): string => shorten(this.nodes[note]!.title),
    at: new Float32Array(0),
    chosen: -1,
    covered: { right: 0, bottom: 0 },
  };

  /** Moves everything on by a few milliseconds. Says how soon the next picture is needed: what moves by itself can take its time. */
  private move(now: number, passed: number): 'quick' | 'slow' | 'rest' {
    const { view, picture, props, speed } = this;
    this.names.at = picture.notes.at;
    this.names.chosen = picture.chosen;
    this.names.covered.right = props.inset?.right ?? 0;
    this.names.covered.bottom = props.inset?.bottom ?? 0;
    let moving = false;
    const still = this.still;
    const ease = still ? 1 : 1 - Math.exp(-passed / 90);

    if (this.turn) {
      const t = Math.min(1, (now - this.turn.start) / TURN_TIME);
      const { from, to } = this.turn;
      view.yaw = from.yaw + (to.yaw - from.yaw) * soft(t);
      view.pitch = from.pitch + (to.pitch - from.pitch) * soft(t);
      if (t === 1) this.turn = null;
      moving = true;
    } else if (!this.press && (speed.yaw || speed.pitch)) {
      view.yaw += speed.yaw * passed;
      view.pitch = clamp(view.pitch + speed.pitch * passed, MIN_PITCH, MAX_PITCH);
      const drag = Math.exp(-passed / 260);
      speed.yaw *= drag;
      speed.pitch *= drag;
      if (Math.hypot(speed.yaw, speed.pitch) < 2e-5) this.speed = { yaw: 0, pitch: 0 };
      moving = true;
    }

    const free = this.lively(now) && !still && !this.press && picture.chosen < 0 && !props.highlight && !props.matches && picture.hovered < 0;
    const wantsSpin = free && now - this.touchedAt > REST;
    this.spinning += ((wantsSpin ? 1 : 0) - this.spinning) * Math.min(1, passed / 600);
    if (this.spinning > 0.002) {
      view.yaw += (SPIN * this.spinning * passed) / 1000;
      // Come back to a good height while nobody holds the brain.
      if (wantsSpin) view.pitch += ((props.home ?? HOME).pitch - view.pitch) * Math.min(1, passed / 9000);
    }
    let slow = wantsSpin || this.spinning > 0.002;
    this.restEnds = free && !wantsSpin ? this.touchedAt + REST : Infinity;

    if (Math.abs(this.zoomAim - view.zoom) > 0.001) {
      view.zoom += (this.zoomAim - view.zoom) * ease;
      moving = true;
    } else view.zoom = this.zoomAim;

    if (approach(this.space, this.spaceAims, ease, 0.3)) moving = true;
    if (approach(picture.regions, this.regionAims, ease)) moving = true;
    if (approach(picture.notes.level, this.levelAims, ease)) {
      this.painter.relight(picture);
      moving = true;
    }
    if (Math.abs(this.quietAim - picture.quiet) > 0.001) {
      picture.quiet += (this.quietAim - picture.quiet) * ease;
      moving = true;
    } else picture.quiet = this.quietAim;

    if (picture.chosen >= 0) {
      const t = still ? 1 : clamp((now - this.grewAt - 180) / GROW_TIME, 0, 1);
      picture.grown = 1 - (1 - t) ** 2;
      if (t < 1) moving = true;
    }
    if (!still && this.movePulses(now, passed)) slow = true;
    if (this.mood.move(now, passed, still)) slow = true;
    if (this.moveLanding(now)) slow = !still;
    return moving ? 'quick' : slow ? 'slow' : 'rest';
  }

  /** Now and then a bright mark runs along a link. */
  private movePulses(now: number, passed: number): boolean {
    const { pulses, links, chosen } = this.picture;
    if (!links.count) return false;
    let moving = false;
    for (let i = 0; i < pulses.length; i += 3) {
      if (pulses[i + 2]! > 0) {
        pulses[i + 1]! += passed / PULSE_TIME;
        const t = pulses[i + 1]!;
        pulses[i + 2] = t > 1.13 ? 0 : Math.min(1, 6 * t + 0.01, 8 * (1.13 - t) + 0.01) * 0.9;
        moving = true;
      } else if (now > this.nextPulse && this.lively(now)) {
        // With a chosen note only its own links light up.
        const pool = chosen >= 0 ? this.pairs.flatMap((pair, link) => (pair.includes(chosen) ? [link] : [])) : null;
        const link = pool ? pool[Math.floor(Math.random() * pool.length)] : Math.floor(Math.random() * links.count);
        if (link !== undefined) pulses.set([link, 0, 0.01], i);
        this.nextPulse = now + 1500 + Math.random() * 3000;
        moving = true;
      }
    }
    return moving;
  }

  /** Shows what was saved: a line draws to it, and its area lights up once. With reduced motion only the area. */
  private moveLanding(now: number): boolean {
    const { still } = this;
    const { landing, notes, colors } = this.picture;
    if (this.landed < 0) {
      // A note that is not here yet comes with the next data.
      const next = this.landings.findIndex((id) => this.places.has(id));
      if (next < 0) return false;
      this.landed = this.places.get(this.landings[next]!)!;
      this.landings.splice(0, next + 1);
      this.landedAt = now;
      landing.region = REGION_LIST.indexOf(this.nodes[this.landed]!.region);
      // Grey would not be seen as light.
      const hue = notes.hue[this.landed]!;
      landing.color = hue === 8 ? colors.ink : colors.areas[hue]!;
      landing.to.set(notes.at.subarray(this.landed * 3, this.landed * 3 + 3));
      const [x, y, z] = landing.to as unknown as Point;
      if (this.props.talk && this.view.clarity(x, y, z) < 0.5) this.turnTo(this.faces[this.landed]!);
      this.aim();
      this.dirty = true;
    }
    const t = (now - this.landedAt) / LAND_TIME;
    if (t >= 1) {
      this.endLanding();
      this.aim();
      this.dirty = true;
      return true;
    }
    const leaving = clamp((1 - t) * 3, 0, 1);
    landing.light = still ? 0.7 : Math.min(soft(clamp((now - this.landedAt - LAND_GROW * 0.6) / 260, 0, 1)), leaving);
    landing.line = still ? 0 : leaving;
    landing.grown = 1 - (1 - clamp((now - this.landedAt) / LAND_GROW, 0, 1)) ** 2;
    return true;
  }

  private endLanding(): void {
    this.landed = -1;
    Object.assign(this.picture.landing, { region: -1, light: 0, line: 0, grown: 0 });
  }

  private reportAnchors(report: (anchors: Anchor[]) => void): void {
    this.anchors.forEach((anchor, i) => {
      const { at } = this.anchorPoints[i]!;
      this.view.project(...at);
      anchor.x = this.view.at.x;
      anchor.y = this.view.at.y;
      anchor.front = this.view.clarity(...at) > 0.5;
    });
    report(this.anchors);
  }

  /* ---------- Pointer and keys ---------- */

  private listen(): void {
    const { host, canvas } = this;
    const { signal } = this.stop;
    const at = (event: MouseEvent): { x: number; y: number } => {
      const box = canvas.getBoundingClientRect();
      return { x: event.clientX - box.left, y: event.clientY - box.top };
    };
    const on = <K extends keyof HTMLElementEventMap>(name: K, run: (event: HTMLElementEventMap[K]) => void, options?: AddEventListenerOptions): void =>
      host.addEventListener(name, (event) => this.props.interactive !== false && run(event), { ...options, signal });

    on('pointerdown', (event) => {
      if (event.button !== 0) return;
      host.setPointerCapture(event.pointerId);
      const point = at(event);
      this.pointers.set(event.pointerId, point);
      this.touch();
      this.turn = null;
      this.speed = { yaw: 0, pitch: 0 };
      this.press = { ...point, moved: this.pointers.size > 1 };
      this.pinch = this.spread();
    });
    on('pointermove', (event) => {
      const point = at(event);
      const before = this.pointers.get(event.pointerId);
      if (event.pointerType === 'mouse') this.pointer = point;
      if (!before || !this.press) {
        // The next frame looks what is under the pointer, and only draws when that is another note.
        this.next();
        return;
      }
      const [dx, dy] = [point.x - before.x, point.y - before.y];
      if (!this.press.moved && Math.hypot(point.x - this.press.x, point.y - this.press.y) < 5) return;
      this.press.moved = true;
      this.pointers.set(event.pointerId, point);
      this.touch();
      if (this.picture.hovered >= 0) this.setHovered(-1);
      if (this.pointers.size > 1) {
        const spread = this.spread();
        if (this.pinch) this.zoomBy(spread / this.pinch, true);
        this.pinch = spread;
      }
      const rate = 3.1 / this.view.scale / this.pointers.size;
      this.view.yaw += dx * rate;
      this.view.pitch = clamp(this.view.pitch + dy * rate, MIN_PITCH, MAX_PITCH);
      // Remember the speed of the last moments, for when the hand lets go.
      const time = Math.max(8, event.timeStamp - this.movedAt);
      this.movedAt = event.timeStamp;
      this.speed = { yaw: 0.6 * this.speed.yaw + (0.4 * dx * rate) / time, pitch: 0.6 * this.speed.pitch + (0.4 * dy * rate) / time };
      this.wake();
    });
    const release = (event: PointerEvent): void => {
      if (!this.pointers.delete(event.pointerId) || this.pointers.size) return;
      const { press } = this;
      this.press = null;
      this.touch();
      if (this.still || event.timeStamp - this.movedAt > 60) this.speed = { yaw: 0, pitch: 0 };
      if (press && !press.moved && event.type === 'pointerup') {
        const note = this.find(press.x, press.y, event.pointerType === 'mouse' ? 14 : 24);
        this.props.onSelect?.(this.nodes[note] ?? null);
      }
      this.wake();
    };
    on('pointerup', release);
    on('pointercancel', release);
    on('pointerleave', () => {
      this.pointer = null;
      this.setHovered(-1);
    });
    on('dblclick', (event) => {
      const { x, y } = at(event);
      const node = this.nodes[this.find(x, y, 14)];
      if (node) this.props.onOpen?.(node);
    });
    on(
      'wheel',
      (event) => {
        event.preventDefault();
        this.touch();
        // A pinch on a trackpad arrives as a wheel with Ctrl held, in much smaller steps.
        this.zoomBy(Math.exp(-event.deltaY * (event.ctrlKey ? 0.012 : event.deltaMode ? 0.04 : 0.0016)));
      },
      { passive: false },
    );
    on('keydown', (event) => {
      const step = 0.16;
      const turns: Record<string, [number, number]> = { ArrowLeft: [step, 0], ArrowRight: [-step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] };
      const turn = turns[event.key];
      if (event.target !== host || event.metaKey || event.ctrlKey || event.altKey) return;
      if (turn) {
        this.turn = null;
        this.view.yaw += turn[0];
        this.view.pitch = clamp(this.view.pitch + turn[1], MIN_PITCH, MAX_PITCH);
      } else if (event.key === '+' || event.key === '=') this.zoomBy(1.2);
      else if (event.key === '-') this.zoomBy(1 / 1.2);
      else if (event.key === 'Enter' && this.picture.chosen >= 0) this.props.onOpen?.(this.nodes[this.picture.chosen]!);
      else return;
      event.preventDefault();
      this.touch();
      this.wake();
    });

    canvas.addEventListener('webglcontextrestored', () => this.wake(), { signal });
    document.addEventListener('visibilitychange', () => this.wake(), { signal });
    for (const name of ['blur', 'focus'] as const) {
      window.addEventListener(
        name,
        () => {
          this.behind = name === 'blur';
          this.wake();
        },
        { signal },
      );
    }
    this.calm.addEventListener('change', () => this.wake(), { signal });
    const size = new ResizeObserver(() => this.resize());
    size.observe(host);
    const sight = new IntersectionObserver(([entry]) => {
      this.seen = entry?.isIntersecting ?? true;
      this.wake();
    });
    sight.observe(host);
    this.watchers.push(size, sight);
    this.resize();
  }

  private touch(): void {
    this.touchedAt = performance.now();
    this.spinning = 0;
  }

  private spread(): number {
    const [a, b] = this.pointers.values();
    return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
  }

  private zoomBy(factor: number, now = false): void {
    this.zoomAim = clamp(this.zoomAim * factor, MIN_ZOOM, MAX_ZOOM);
    if (now) this.view.zoom = this.zoomAim;
    this.wake();
  }

  private resize(): void {
    const { clientWidth, clientHeight } = this.host;
    if (!clientWidth || !clientHeight) return;
    const { left } = this.host.getBoundingClientRect();
    this.view.resize(clientWidth, clientHeight);
    this.aimSpace();
    // When the side bar comes or goes the brain stays where it was on the screen, and moves over from there.
    if (left !== this.left && this.left !== null && !this.still) this.space[0]! += this.left - left;
    else this.space.set(this.spaceAims);
    this.left = left;
    this.painter.resize(clientWidth, clientHeight, Math.min(2, devicePixelRatio || 1));
    this.wake();
    // The new canvas is empty until something is drawn, and that would be seen as a flicker.
    if (this.levelAims.length && !this.away) {
      this.updateView();
      this.painter.draw(this.view, this.picture);
    }
  }

  /** The nearest note in plain sight around a place on the canvas, or -1. */
  private find(x: number, y: number, radius: number): number {
    const { view } = this;
    const { at, count, level } = this.picture.notes;
    let best = -1;
    let nearest = radius;
    for (let i = 0; i < count; i++) {
      view.project(at[i * 3]!, at[i * 3 + 1]!, at[i * 3 + 2]!);
      // Bright notes win over dimmed ones that are as close.
      const distance = Math.hypot(view.at.x - x, view.at.y - y) + (level[i]! < 0.5 ? 4 : 0);
      if (distance >= nearest || (i !== this.picture.chosen && view.clarity(at[i * 3]!, at[i * 3 + 1]!, at[i * 3 + 2]!) < 0.4)) continue;
      nearest = distance;
      best = i;
    }
    return best;
  }

  private hover(): void {
    const { x, y } = this.pointer!;
    this.setHovered(this.find(x, y, 14));
  }

  private setHovered(note: number): void {
    const { picture, hoverAt } = this;
    const same = note === picture.hovered;
    if (same && note < 0) return;
    if (note >= 0) {
      const { at } = picture.notes;
      this.view.project(at[note * 3]!, at[note * 3 + 1]!, at[note * 3 + 2]!);
      const { x, y } = this.view.at;
      if (same && Math.hypot(x - hoverAt.x, y - hoverAt.y) < 1) return;
      this.hoverAt = { x, y };
      this.props.onHover?.(this.nodes[note]!, this.hoverAt);
    } else this.props.onHover?.(null, null);
    if (same) return;
    picture.hovered = note;
    this.host.style.cursor = note >= 0 ? 'pointer' : '';
    this.touchedAt = performance.now();
    this.wake();
  }

  destroy(): void {
    this.pause();
    this.stop.abort();
    for (const watcher of this.watchers) watcher.disconnect();
    this.labels.clear();
    this.painter.dispose();
    // Gives the memory of the picture back now, not when the browser gets round to it.
    this.canvas.width = this.canvas.height = 0;
    this.canvas.remove();
  }
}

/** Long titles would hide the brain. */
const shorten = (title: string): string => (title.length > 34 ? `${title.slice(0, 32).trimEnd()}…` : title);
