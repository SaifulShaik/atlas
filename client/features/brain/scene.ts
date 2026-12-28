import {
  BufferAttribute,
  BufferGeometry,
  Camera,
  DoubleSide,
  DynamicDrawUsage,
  GLSL3,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  Points,
  RawShaderMaterial,
  Scene,
  WebGLRenderer,
} from 'three';
import { HULL, LIFT, STEM } from './links.ts';
import { RINGS } from './mood.ts';
import type { MakePainter, Picture } from './picture.ts';
import { REGION_LIST } from './shape.ts';
import { BODY, CENTER, dotRadius, EYE_DISTANCE, FOG, markSize, SKIP } from './view.ts';

const float = (value: number): string => value.toFixed(4);

/** Pieces of a link. With thousands of links nobody sees a corner, but the graphics chip notices the work. */
const piecesFor = (links: number): number => (links > 1500 ? 14 : 32);
const PULSES = 4;

/** The shape of one link: a band of so many pieces, before it is bent. */
function strip(pieces: number): InstancedBufferGeometry {
  const shape = new InstancedBufferGeometry();
  const corners = new Float32Array((pieces + 1) * 4);
  const index: number[] = [];
  for (let i = 0; i <= pieces; i++) {
    corners.set([i / pieces, -1, i / pieces, 1], i * 4);
    if (i < pieces) index.push(2 * i, 2 * i + 1, 2 * i + 2, 2 * i + 2, 2 * i + 1, 2 * i + 3);
  }
  shape.setAttribute('position', new BufferAttribute(corners, 2));
  shape.setIndex(index);
  return shape;
}

/** The part every shader starts with. matter() does the same as in view.ts. */
const COMMON = /* glsl */ `
precision highp float;
uniform mat4 clip;
uniform vec3 eye;
/** Canvas size, and device pixels for one CSS pixel. */
uniform vec3 canvas;
uniform vec3 ink;
uniform vec3 paper;
uniform vec3 accent;

float through(vec3 p, vec3 way, vec3 center, vec3 radius, float skip) {
  vec3 q = (p - center) / radius;
  vec3 v = way / radius;
  float a = dot(v, v);
  float b = dot(q, v);
  float d = b * b - a * (dot(q, q) - 1.);
  if (d <= 0.) return 0.;
  d = sqrt(d);
  return max(skip, (d - b) / a) - max(skip, (-b - d) / a);
}

/** 1 for a point in plain sight, near 0 behind the brain. */
float clarity(vec3 p, float skip) {
  vec3 way = normalize(eye - p);
  float sum = 0.;
  ${BODY.map(([cx, cy, cz, rx, ry, rz]) => `sum += through(p, way, vec3(${[cx, cy, cz].map(float)}), vec3(${[rx, ry, rz].map(float)}), skip);`).join('\n  ')}
  return exp(-${float(FOG)} * sum);
}
`;

const DOTS_VERTEX = /* glsl */ `
${COMMON}
in vec3 position;
in vec3 normal;
/** Rise on the fold, region. */
in vec2 extra;
uniform vec3 light;
uniform float dotSize;
uniform vec4 regions[${REGION_LIST.length}];
uniform bool stipple;
/** What a conversation does: swell, strength of the wave, its place, brightness. */
uniform vec4 mood;
/** Distance from the middle of the picture, and strength. */
uniform vec2 rings[${RINGS}];
/** Colour and strength of the area that lights up, and which one it is. */
uniform vec4 flash;
uniform float flashed;
out vec4 color;
out float radius;
out float side;

const vec3 MIDDLE = vec3(${CENTER.map(float)});

void main() {
  float swell = mood.x * (0.45 + 0.55 * extra.x);
  float wave = 0.;
  if (mood.y > 0.) {
    // One crest at a time, from back to front. It bends with the folds.
    float place = position.z * 0.85 + 0.09 * sin(position.y * 11. + abs(position.x) * 7.) + 0.05 * extra.x;
    wave = 0.5 + 0.5 * cos(6.2832 * (place - mood.z));
    wave *= wave * wave;
  }
  float ring = 0.;
  if (rings[0].y + rings[1].y + rings[2].y > 0.) {
    float away = length(cross(position - MIDDLE, normalize(eye - MIDDLE)));
    for (int i = 0; i < ${RINGS}; i++) {
      float d = (away - rings[i].x) * 11.;
      ring += rings[i].y * exp(-d * d);
    }
  }
  vec3 place = position + normal * (0.016 * swell + 0.007 * mood.y * wave + 0.012 * ring);
  gl_Position = clip * vec4(place, 1.);
  float near = ${float(EYE_DISTANCE)} / gl_Position.w;
  vec3 way = normalize(eye - position);
  float face = dot(normal, way);
  float seen = clarity(position + normal * 0.02, 0.) * smoothstep(-0.45, 0.05, face);
  float lit = max(0., dot(normal, light));
  // The leaves of the cerebellum and the rings of the stem crowd at their edges, so they need less light there.
  float rim = pow(1. - abs(face), 2.2) * (extra.y > 7.5 ? 0.25 : 1.);
  // On paper the ink is densest in the shade, the way an engraver would do it.
  float tone = stipple ? 0.5 + 0.42 * (1. - lit) + 0.4 * rim : 0.62 + 0.6 * lit + 0.6 * rim;
  tone *= (0.42 + 0.58 * extra.x) * mix(0.68, 1., smoothstep(0.86, 1.15, near));
  vec4 region = regions[int(extra.y + 0.5)];
  float alpha = (tone * seen + 0.022 * (1. - seen)) * region.a;
  float glow = abs(extra.y - flashed) < 0.5 ? flash.a : 0.;
  alpha *= 1. + 0.5 * swell + mood.y * (1.1 * wave - 0.45) + 0.8 * ring + 0.4 * mood.w + 0.5 * glow;
  color = vec4(mix(region.rgb, flash.rgb, 0.85 * glow), min(1., alpha));
  radius = dotSize * (0.86 + 0.32 * extra.x) * (1. + 0.75 * swell + 0.4 * mood.y * wave + 0.6 * ring + 0.12 * mood.w + 0.25 * glow) * near * canvas.z;
  side = 2. * radius + 2.;
  gl_PointSize = side;
  if (alpha < 0.004) gl_Position = vec4(2., 2., 2., 1.);
}
`;

const DOTS_FRAGMENT = /* glsl */ `
precision highp float;
in vec4 color;
in float radius;
in float side;
out vec4 result;

void main() {
  float cover = clamp(radius + 0.5 - length(gl_PointCoord - 0.5) * side, 0., 1.);
  if (cover <= 0.) discard;
  result = vec4(color.rgb, color.a * cover);
}
`;

const NOTES_VERTEX = /* glsl */ `
${COMMON}
in vec3 position;
/** Colour, size, brightness, form. */
in vec4 extra;
uniform vec3 areas[9];
uniform vec3 defect;
uniform float noteSize;
uniform ivec2 marked;
out vec4 color;
/** Half the square and half the point, in device pixels. */
out vec2 halves;
out float frame;
flat out int form;

void main() {
  gl_Position = clip * vec4(position, 1.);
  form = int(extra.w + 0.5);
  bool chosen = gl_VertexID == marked.x;
  bool hovered = gl_VertexID == marked.y;
  float seen = clarity(position, ${float(SKIP)});
  float level = extra.z;
  float near = ${float(EYE_DISTANCE)} / gl_Position.w;
  vec3 tint = form == 3 ? defect : mix(areas[int(extra.x + 0.5)], ink, 0.16);
  color = vec4(chosen ? accent : hovered ? ink : tint, chosen ? 1. : max(seen, hovered ? 1. : level - 1.) * min(1., level));
  float size = extra.y * noteSize * mix(0.7, 1., seen) * mix(0.75, 1., min(1., level)) * near;
  if (chosen || hovered) size = max(size + 2., 8.);
  halves.x = 0.5 * size * canvas.z;
  frame = chosen ? 1. : 0.;
  // A diamond reaches further than a square of the same area.
  halves.y = halves.x * (form == 3 ? 1.45 : 1.) + (chosen ? 8. : 1.5) * canvas.z + 1.;
  gl_PointSize = 2. * halves.y;
  if (color.a < 0.03) gl_Position = vec4(2., 2., 2., 1.);
}
`;

const NOTES_FRAGMENT = /* glsl */ `
precision highp float;
in vec4 color;
in vec2 halves;
in float frame;
flat in int form;
uniform vec3 canvas;
uniform vec3 paper;
uniform vec3 accent;
out vec4 result;

float box(vec2 p, float size) {
  vec2 d = clamp(size + 0.5 - abs(p), 0., 1.);
  return d.x * d.y;
}

float diamond(vec2 p, float size) {
  return clamp(size + 0.5 - (abs(p.x) + abs(p.y)) * 0.7071, 0., 1.);
}

void main() {
  vec2 p = (gl_PointCoord - 0.5) * 2. * halves.y;
  float fill = form == 3 ? diamond(p, halves.x) : box(p, halves.x);
  if (form == 1 || form == 2) fill -= box(p, halves.x - 1.5 * canvas.z);
  if (form == 2) fill += box(p, halves.x - 3. * canvas.z);
  // A thin edge in the colour of the page keeps the mark apart from the dots around it.
  float edge = form == 3 ? diamond(p, halves.x + 1.25 * canvas.z) : box(p, halves.x + 1.25 * canvas.z);
  result = vec4(mix(paper, color.rgb, fill), edge * color.a);
  if (frame > 0.) {
    // Four corners around the chosen note.
    float outer = halves.x + 6.5 * canvas.z;
    vec2 q = abs(p);
    float line = box(p, outer) - box(p, outer - 1.5 * canvas.z);
    float corner = step(outer - 5. * canvas.z, min(q.x, q.y));
    result = mix(result, vec4(accent, 1.), line * corner);
  }
  if (result.a <= 0.003) discard;
}
`;

const LINKS_VERTEX = /* glsl */ `
${COMMON}
/** Way along the link from 0 to 1, and the side of the line. */
in vec2 position;
in vec3 from;
in vec3 to;
in float lit;
uniform float quiet;
uniform vec3 pulses[${PULSES}];
/** Colour and strength of the line to something that was just saved. It has a lit of 2. */
uniform vec4 thread;
out vec4 color;
/** Distance from the chosen note, from the middle of the line, and half its width. */
out vec3 along;
flat out vec2 pulse;
flat out float isLit;

const vec3 CENTER = vec3(${HULL.center.map(float)});

float reach(vec3 way) {
  vec3 q = pow(abs(way / vec3(${HULL.radius.map(float)})), vec3(${float(HULL.round)}));
  float box = pow(q.x + q.y + q.z, ${float(-1 / HULL.round)});
  return box + ${float(HULL.bulge.size)} * pow(max(0., dot(way, vec3(${HULL.bulge.to.map(float)}))), 6.);
}

vec3 between(vec3 a, vec3 b, float angle, float t) {
  float whole = sin(angle);
  if (whole < 1e-3) return mix(a, b, t);
  return (sin((1. - t) * angle) * a + sin(t * angle) * b) / whole;
}

float angleOf(vec3 a, vec3 b) {
  return acos(clamp(dot(a, b), -1., 1.));
}

/** The same as alongLink() in links.ts. */
vec3 linkAt(float t) {
  float ra = length(from - CENTER);
  float rb = length(to - CENTER);
  vec3 a = (from - CENTER) / ra;
  vec3 b = (to - CENTER) / rb;
  vec3 m = normalize(a + b + vec3(0., max(0., -0.9 - dot(a, b)) * 4., 0.) + 1e-6);
  float first = angleOf(a, m);
  float second = angleOf(m, b);
  vec3 way = t < 0.5 ? between(a, m, first, t * 2.) : between(m, b, second, t * 2. - 1.);
  float rise = ${float(LIFT.near)} + ${float(LIFT.far / Math.PI)} * (first + second);
  float s = 1. - t;
  float r = reach(way) + (ra - reach(a)) * s * s * s + (rb - reach(b)) * t * t * t + rise * sin(${float(Math.PI)} * t);
  return CENTER + way * r;
}

void main() {
  float t = position.x;
  isLit = abs(lit);
  pulse = vec2(0.);
  bool isThread = isLit > 1.5;
  for (int i = 0; i < ${PULSES}; i++) if (!isThread && abs(pulses[i].x - float(gl_InstanceID)) < 0.5 && pulses[i].z > 0.) pulse = pulses[i].yz;
  bool bright = lit != 0.;
  if (quiet < 0.004 && !bright && pulse.y == 0.) {
    gl_Position = vec4(2., 2., 2., 1.);
    return;
  }
  vec3 p = linkAt(t);
  vec4 here = clip * vec4(p, 1.);
  vec4 next = clip * vec4(linkAt(t < 0.97 ? t + 0.03 : t - 0.03), 1.);
  vec2 way = (next.xy / next.w - here.xy / here.w) * canvas.xy;
  if (t >= 0.97) way = -way;
  way /= max(length(way), 1e-4);
  float width = (isThread ? 0.95 : bright ? 0.62 : pulse.y > 0. ? 0.6 : 0.5) * canvas.z;
  float wide = width + 1.;
  here.xy += vec2(-way.y, way.x) * position.y * wide * 2. / canvas.xy * here.w;
  gl_Position = here;
  float seen = clarity(p, ${float(SKIP)});
  along = vec3(lit < 0. ? 1. - t : t, position.y * wide, width);
  color = isThread ? vec4(thread.rgb, thread.a * mix(0.5, 1., seen)) : bright ? vec4(accent, mix(0.34, 1., seen)) : vec4(ink, quiet * seen);
  if (pulse.y > 0.) pulse.y *= seen;
}
`;

const LINKS_FRAGMENT = /* glsl */ `
precision highp float;
in vec4 color;
in vec3 along;
flat in vec2 pulse;
flat in float isLit;
uniform float grown;
uniform float threadGrown;
uniform vec3 ink;
out vec4 result;

void main() {
  float cover = clamp(along.z + 0.5 - abs(along.y), 0., 1.);
  float alpha = color.a;
  vec3 tone = color.rgb;
  if (isLit > 1.5) alpha *= smoothstep(0., 0.05, threadGrown * 1.05 - along.x);
  else if (isLit > 0.) alpha *= mix(1., 0.22, smoothstep(0., 0.85, along.x)) * smoothstep(0., 0.06, grown * 1.06 - along.x);
  if (pulse.y > 0.) {
    float mark = pulse.y * smoothstep(0.13, 0., pulse.x - along.x) * step(along.x, pulse.x);
    tone = mix(tone, ink, mark);
    alpha = max(alpha, mark);
  }
  result = vec4(tone, alpha * cover);
  if (result.a <= 0.003) discard;
}
`;

/** Draws the brain with WebGL in three draw calls: dots, links, notes. A fourth shows what was just saved. Throws when WebGL is not there. */
export const makeScene: MakePainter = (canvas, dots) => {
  const context = canvas.getContext('webgl2', { alpha: true, antialias: false, depth: false, stencil: false });
  if (!context) throw new Error('This browser has no WebGL.');
  const renderer = new WebGLRenderer({ canvas, context });
  renderer.setClearColor(0, 0);
  // Everything is drawn in the order it was added: dots, links, notes.
  renderer.sortObjects = false;
  // Changed in place for every frame, so that drawing makes no garbage.
  const size = [1, 1, 1];
  const marked = new Int32Array(2);
  const areas = new Float32Array(27);
  const numbers = (count: number): { value: Float32Array } => ({ value: new Float32Array(count) });
  const shared = {
    clip: numbers(16),
    eye: { value: [0, 0, 1] },
    light: { value: [0, 1, 0] },
    canvas: { value: size },
    ink: { value: [1, 1, 1] },
    paper: { value: [0, 0, 0] },
    accent: { value: [1, 0, 0] },
    defect: { value: [1, 0, 0] },
    stipple: { value: false },
    dotSize: { value: 1 },
    noteSize: { value: 1 },
    regions: numbers(REGION_LIST.length * 4),
    areas: { value: areas },
    marked: { value: marked },
    quiet: { value: 0 },
    grown: { value: 0 },
    pulses: numbers(PULSES * 3),
    mood: numbers(4),
    rings: numbers(RINGS * 2),
    flash: { value: [0, 0, 0, 0] },
    flashed: { value: -1 },
    thread: { value: [0, 0, 0, 0] },
    threadGrown: { value: 0 },
  };
  const material = (vertexShader: string, fragmentShader: string): RawShaderMaterial =>
    new RawShaderMaterial({ vertexShader, fragmentShader, uniforms: shared, glslVersion: GLSL3, transparent: true, side: DoubleSide, depthTest: false, depthWrite: false });

  const scene = new Scene();
  const camera = new Camera();
  const dotsShape = new BufferGeometry();
  const extra = new Float32Array(dots.count * 2);
  for (let i = 0; i < dots.count; i++) extra.set([dots.rise[i]!, dots.regions[i]!], i * 2);
  dotsShape.setAttribute('position', new BufferAttribute(dots.positions, 3));
  dotsShape.setAttribute('normal', new BufferAttribute(dots.normals, 3));
  dotsShape.setAttribute('extra', new BufferAttribute(extra, 2));

  let notesShape = new BufferGeometry();
  let linksShape = new InstancedBufferGeometry();
  const surface = new Points(dotsShape, material(DOTS_VERTEX, DOTS_FRAGMENT));
  const lines = new Mesh<InstancedBufferGeometry, RawShaderMaterial>(linksShape, material(LINKS_VERTEX, LINKS_FRAGMENT));
  // One more link, from the stem to what was just saved. It is only drawn for that moment.
  const threadEnd = new Float32Array(3);
  const threadShape = strip(32);
  threadShape.setAttribute('from', new InstancedBufferAttribute(new Float32Array(STEM), 3));
  threadShape.setAttribute('to', new InstancedBufferAttribute(threadEnd, 3).setUsage(DynamicDrawUsage));
  threadShape.setAttribute('lit', new InstancedBufferAttribute(new Float32Array([2]), 1));
  threadShape.instanceCount = 1;
  const threadLine = new Mesh(threadShape, lines.material);
  const marks = new Points(notesShape, material(NOTES_VERTEX, NOTES_FRAGMENT));
  const objects = [surface, lines, threadLine, marks];
  for (const object of objects) {
    object.frustumCulled = false;
    scene.add(object);
  }

  const relight = ({ notes, links }: Picture): void => {
    if (notes.count) {
      const attribute = notesShape.getAttribute('extra') as BufferAttribute;
      for (let i = 0; i < notes.count; i++) attribute.setXYZW(i, notes.hue[i]!, notes.size[i]!, notes.level[i]!, notes.form[i]!);
      attribute.needsUpdate = true;
    }
    if (links.count) linksShape.getAttribute('lit').needsUpdate = true;
  };

  return {
    resize(width, height, ratio) {
      renderer.setPixelRatio(ratio);
      renderer.setSize(width, height, false);
      size.splice(0, 3, width * ratio, height * ratio, ratio);
    },
    replace(picture) {
      const { notes, links } = picture;
      notesShape.dispose();
      linksShape.dispose();
      notesShape = new BufferGeometry();
      notesShape.setAttribute('position', new BufferAttribute(notes.at, 3));
      notesShape.setAttribute('extra', new BufferAttribute(new Float32Array(notes.count * 4), 4).setUsage(DynamicDrawUsage));
      marks.geometry = notesShape;
      marks.visible = notes.count > 0;

      linksShape = strip(piecesFor(links.count));
      linksShape.setAttribute('from', new InstancedBufferAttribute(links.from, 3));
      linksShape.setAttribute('to', new InstancedBufferAttribute(links.to, 3));
      linksShape.setAttribute('lit', new InstancedBufferAttribute(links.lit, 1).setUsage(DynamicDrawUsage));
      linksShape.instanceCount = links.count;
      lines.geometry = linksShape;
      lines.visible = links.count > 0;
      relight(picture);
    },
    relight,
    draw(view, picture) {
      const { colors } = picture;
      shared.clip.value = view.matrix;
      shared.eye.value = view.eye;
      shared.light.value = view.light;
      shared.ink.value = colors.ink;
      shared.paper.value = colors.paper;
      shared.accent.value = colors.accent;
      shared.defect.value = colors.defect;
      shared.stipple.value = colors.light;
      shared.dotSize.value = dotRadius(view.scale);
      shared.noteSize.value = markSize(view.scale);
      shared.regions.value = picture.regions;
      for (let i = 0; i < 27; i++) areas[i] = colors.areas[Math.floor(i / 3)]![i % 3]!;
      marked[0] = picture.chosen;
      marked[1] = picture.hovered;
      shared.quiet.value = picture.quiet;
      shared.grown.value = picture.grown;
      shared.pulses.value = picture.pulses;
      const { mood, landing } = picture;
      shared.mood.value = mood.look;
      shared.rings.value = mood.rings;
      shared.flash.value.splice(0, 4, ...landing.color, landing.light);
      shared.flashed.value = landing.region;
      shared.thread.value.splice(0, 4, ...landing.color, landing.line);
      shared.threadGrown.value = landing.grown;
      threadLine.visible = landing.line > 0;
      if (threadLine.visible && landing.to.some((value, axis) => value !== threadEnd[axis])) {
        threadEnd.set(landing.to);
        threadShape.getAttribute('to').needsUpdate = true;
      }
      renderer.render(scene, camera);
    },
    dispose() {
      for (const object of objects) {
        object.geometry.dispose();
        object.material.dispose();
      }
      renderer.dispose();
      // Browsers allow only a few of these at a time, so give it back right away.
      renderer.forceContextLoss();
    },
  };
};
