// Generates every app icon from one piece of artwork: two pickleballs, a deep
// one in front and a pale one behind, on a dark background. Pink is the
// default; the other palettes are alternate icons people can pick on iPhone.
//
//   bun scripts/generate-icons.ts
//
// Outputs:
//   app/favicon.ico, app/icon.png, app/apple-icon.png     (Next metadata files)
//   public/icons/pickle-*.png                             (PWA manifest, push)
//   mobile/assets/icon.png                                (Expo fallback icon)
//   mobile/assets/app.icon                                (iOS Liquid Glass icon)
//   mobile/assets/app-icons/                              (alternate iOS icons)
//   mobile/src/ui/app-icons.generated.ts                  (in-app icon picker)
//
// Inputs: scripts/icon-assets/ holds emblem masks (white = shape), such as the
// Bit Buckets Robotics bucket traced from their logo.
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import sharp from "sharp";

const ROOT = process.cwd();
const S = 1024;

type Vec = [number, number, number];

type Shades = {
  // Highlight, body, shadow side, hole interior, edge.
  light: string;
  mid: string;
  dark: string;
  hole: string;
  rim: string;
};

type Ball = Shades & {
  id: "front" | "back";
  cx: number;
  cy: number;
  r: number;
  // Rotation of the hole pattern so the two balls don't look stamped.
  spin: [number, number, number];
  square: boolean;
  emblem?: Emblem;
};

// A shape cut out of the front ball instead of holes, with a colored inner
// wall glowing through it.
type Emblem = {
  // Grayscale mask in scripts/icon-assets, white = shape.
  file: string;
  // Emblem width as a fraction of the ball's diameter.
  width: number;
  glow: string;
};

type Variant = {
  id: string;
  label: string;
  top: string;
  bottom: string;
  glow: string;
  front: Shades;
  back: Shades;
  // Square "bit" holes instead of round ones.
  square?: boolean;
  emblem?: Emblem;
};

// The first variant is the primary icon. Keep ids stable: iOS remembers the
// alternate icon a person picked by name.
const VARIANTS: Variant[] = [
  {
    id: "pink",
    label: "Pink",
    top: "#2a0a1b",
    bottom: "#0e0309",
    glow: "#ff5c93",
    front: {
      light: "#ff7aa6",
      mid: "#e3346f",
      dark: "#7d0b33",
      hole: "#4a0620",
      rim: "#ffb3cb",
    },
    back: {
      light: "#fff0f5",
      mid: "#f6b9d0",
      dark: "#c96f95",
      hole: "#9c4a6c",
      rim: "#fff6f9",
    },
  },
  {
    id: "lime",
    label: "Classic",
    top: "#12291c",
    bottom: "#040d08",
    glow: "#b9e63a",
    front: {
      light: "#f4ff9a",
      mid: "#c4e02c",
      dark: "#5a740a",
      hole: "#2a3a05",
      rim: "#f3ffc0",
    },
    back: {
      light: "#ffffff",
      mid: "#eaf0d6",
      dark: "#a3b083",
      hole: "#5f6b45",
      rim: "#ffffff",
    },
  },
  {
    id: "ocean",
    label: "Ocean",
    top: "#0b1833",
    bottom: "#03070f",
    glow: "#4d8dff",
    front: {
      light: "#7ab8ff",
      mid: "#2f74e8",
      dark: "#0d2f78",
      hole: "#081c4a",
      rim: "#b8d8ff",
    },
    back: {
      light: "#f0f7ff",
      mid: "#b9d6fb",
      dark: "#6f95c9",
      hole: "#4a6b99",
      rim: "#f5faff",
    },
  },
  {
    id: "mint",
    label: "Mint",
    top: "#08241d",
    bottom: "#020a08",
    glow: "#3fe0b5",
    front: {
      light: "#8ff0d6",
      mid: "#22b893",
      dark: "#0a5c48",
      hole: "#053327",
      rim: "#c4f7ea",
    },
    back: {
      light: "#f0fffa",
      mid: "#bdeedd",
      dark: "#74b39d",
      hole: "#477d6b",
      rim: "#f6fffc",
    },
  },
  {
    id: "violet",
    label: "Violet",
    top: "#1c1036",
    bottom: "#08040f",
    glow: "#9d6bff",
    front: {
      light: "#c79bff",
      mid: "#8a4ce8",
      dark: "#3d1585",
      hole: "#230b52",
      rim: "#dcc4ff",
    },
    back: {
      light: "#f7f1ff",
      mid: "#d9c6fb",
      dark: "#9c84cc",
      hole: "#6c5799",
      rim: "#fbf8ff",
    },
  },
  {
    id: "sunset",
    label: "Sunset",
    top: "#2c1308",
    bottom: "#0e0603",
    glow: "#ff8a3d",
    front: {
      light: "#ffb36b",
      mid: "#f2702a",
      dark: "#8a2c07",
      hole: "#4f1803",
      rim: "#ffd2a8",
    },
    back: {
      light: "#fff6ec",
      mid: "#ffd3a8",
      dark: "#d38a5a",
      hole: "#9a5a33",
      rim: "#fffaf3",
    },
  },
  {
    id: "mono",
    label: "Midnight",
    top: "#1d1d22",
    bottom: "#070708",
    glow: "#c8c8d8",
    front: {
      light: "#ffffff",
      mid: "#d6d6dd",
      dark: "#6b6b75",
      hole: "#2c2c33",
      rim: "#ffffff",
    },
    back: {
      light: "#a4a4ad",
      mid: "#62626c",
      dark: "#2a2a30",
      hole: "#151518",
      rim: "#c4c4cc",
    },
  },
  {
    // Bit Buckets Robotics (FRC 4183): their logo's green bucket glowing
    // through a black ball, with a green ball of square "bits" behind.
    id: "bitbuckets",
    label: "BitBuckets",
    top: "#000000",
    bottom: "#000000",
    glow: "#00d331",
    square: true,
    emblem: {
      file: "bitbuckets-bucket.png",
      width: 0.62,
      glow: "#00d331",
    },
    front: {
      light: "#3a3f3b",
      mid: "#141614",
      dark: "#000000",
      hole: "#000000",
      rim: "#3dff3a",
    },
    back: {
      light: "#8cff7d",
      mid: "#2fc22c",
      dark: "#00620a",
      hole: "#002b05",
      rim: "#b6ffab",
    },
  },
];

const PINK = VARIANTS[0];

const FRONT_SHAPE = {
  id: "front",
  cx: 410,
  cy: 610,
  r: 268,
  spin: [0.35, 0.5, 0.2],
} as const;

const BACK_SHAPE = {
  id: "back",
  cx: 650,
  cy: 388,
  r: 222,
  spin: [1.1, -0.4, 0.9],
} as const;

function balls(variant: Variant): { front: Ball; back: Ball } {
  return {
    front: {
      ...FRONT_SHAPE,
      spin: [...FRONT_SHAPE.spin],
      square: variant.square ?? false,
      emblem: variant.emblem,
      ...variant.front,
    },
    back: {
      ...BACK_SHAPE,
      spin: [...BACK_SHAPE.spin],
      square: variant.square ?? false,
      ...variant.back,
    },
  };
}

// Hole layout: a Fibonacci sphere, which spaces holes evenly like a real ball.
function holePoints(count: number): Vec[] {
  const points: Vec[] = [];
  const golden = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < count; i++) {
    const y = 1 - (i / (count - 1)) * 2;
    const radius = Math.sqrt(1 - y * y);
    const theta = golden * i;
    points.push([Math.cos(theta) * radius, y, Math.sin(theta) * radius]);
  }
  return points;
}

function rotate([x, y, z]: Vec, [a, b, c]: [number, number, number]): Vec {
  // X, then Y, then Z.
  let y1 = y * Math.cos(a) - z * Math.sin(a);
  let z1 = y * Math.sin(a) + z * Math.cos(a);
  const x2 = x * Math.cos(b) + z1 * Math.sin(b);
  z1 = -x * Math.sin(b) + z1 * Math.cos(b);
  const x3 = x2 * Math.cos(c) - y1 * Math.sin(c);
  y1 = x2 * Math.sin(c) + y1 * Math.cos(c);
  return [x3, y1, z1];
}

type Hole = {
  x: number;
  y: number;
  rx: number;
  ry: number;
  angle: number;
  square: boolean;
};

function holes(ball: Ball, count: number, angular: number): Hole[] {
  const out: Hole[] = [];
  if (ball.emblem) return out;
  for (const p of holePoints(count)) {
    const [x, y, z] = rotate(p, ball.spin);
    if (z < 0.12) continue;
    const tangential = ball.r * Math.sin(angular);
    out.push({
      x: ball.cx + x * ball.r * Math.cos(angular),
      y: ball.cy - y * ball.r * Math.cos(angular),
      // Foreshortened toward the edge of the ball.
      rx: tangential * z,
      ry: tangential,
      angle: (Math.atan2(-y, x) * 180) / Math.PI,
      square: ball.square,
    });
  }
  return out;
}

function ellipse(h: Hole, attrs: string) {
  if (h.square) {
    // Same footprint as the round hole, a touch smaller so bits don't crowd.
    const w = h.rx * 0.86;
    const t = h.ry * 0.86;
    return `<rect x="${(h.x - w).toFixed(1)}" y="${(h.y - t).toFixed(1)}" width="${(w * 2).toFixed(1)}" height="${(t * 2).toFixed(1)}" rx="${(Math.min(w, t) * 0.22).toFixed(1)}" transform="rotate(${h.angle.toFixed(1)} ${h.x.toFixed(1)} ${h.y.toFixed(1)})" ${attrs}/>`;
  }
  return `<ellipse cx="${h.x.toFixed(1)}" cy="${h.y.toFixed(1)}" rx="${h.rx.toFixed(1)}" ry="${h.ry.toFixed(1)}" transform="rotate(${h.angle.toFixed(1)} ${h.x.toFixed(1)} ${h.y.toFixed(1)})" ${attrs}/>`;
}

// Favicons get fewer, bigger, unshaded holes so they survive 16px.
type Detail = { count: number; angular: number; lit: boolean };
const FULL: Detail = { count: 32, angular: 0.18, lit: true };
const SIMPLE: Detail = { count: 12, angular: 0.3, lit: false };

function holeShape(ball: Ball, h: Hole, rimWidth: number, lit: boolean) {
  const opening = ellipse(h, `fill="${ball.hole}"`);
  if (!lit) return opening;
  // Inner wall catching light on the far side, plus a faint lip.
  const wall = ellipse(
    {
      ...h,
      x: h.x + h.rx * 0.18,
      y: h.y + h.ry * 0.18,
      rx: h.rx * 0.8,
      ry: h.ry * 0.8,
    },
    `fill="${ball.mid}" fill-opacity="0.35"`,
  );
  const lip = ellipse(
    h,
    `fill="none" stroke="${ball.rim}" stroke-opacity="0.3" stroke-width="${(rimWidth * 0.6).toFixed(1)}"`,
  );
  return opening + wall + lip;
}

type LoadedEmblem = {
  mask: Buffer;
  width: number;
  height: number;
  // Center of mass, so the shape looks centered rather than its bounding box.
  cx: number;
  cy: number;
};

const emblems = new Map<string, LoadedEmblem>();

async function loadEmblem(file: string) {
  const cached = emblems.get(file);
  if (cached) return cached;
  const source = path.join(ROOT, "scripts", "icon-assets", file);
  const { data, info } = await sharp(source)
    .greyscale()
    .raw()
    .toBuffer({ resolveWithObject: true });
  let total = 0;
  let sumX = 0;
  let sumY = 0;
  for (let y = 0; y < info.height; y++) {
    for (let x = 0; x < info.width; x++) {
      const value = data[y * info.width + x];
      total += value;
      sumX += value * x;
      sumY += value * y;
    }
  }
  const emblem = {
    mask: await readFile(source),
    width: info.width,
    height: info.height,
    cx: sumX / total,
    cy: sumY / total,
  };
  emblems.set(file, emblem);
  return emblem;
}

// The emblem as an RGBA image in the given color, placed on a ball.
async function emblemImage(ball: Ball, color: string) {
  const emblem = ball.emblem;
  if (!emblem) throw new Error("ball has no emblem");
  const loaded = await loadEmblem(emblem.file);
  const scale = (ball.r * 2 * emblem.width) / loaded.width;
  const width = Math.round(loaded.width * scale);
  const height = Math.round(loaded.height * scale);
  const alpha = await sharp(loaded.mask)
    .greyscale()
    .resize(width, height)
    .extractChannel(0)
    .raw()
    .toBuffer();
  const input = await sharp({
    create: { width, height, channels: 3, background: color },
  })
    .joinChannel(alpha, { raw: { width, height, channels: 1 } })
    .png()
    .toBuffer();
  return {
    input,
    width,
    height,
    left: Math.round(ball.cx - loaded.cx * scale),
    top: Math.round(ball.cy - loaded.cy * scale),
  };
}

// Data URIs of colored emblems for the flat SVG art, filled in by main().
const emblemTags = new Map<string, string>();

async function prepareEmblemTag(ball: Ball) {
  if (!ball.emblem) return;
  const image = await emblemImage(ball, ball.emblem.glow);
  emblemTags.set(
    ball.emblem.file,
    `<image x="${image.left}" y="${image.top}" width="${image.width}" height="${image.height}" href="data:image/png;base64,${image.input.toString("base64")}"/>`,
  );
}

// A shaded ball for the flat PNG renders.
function shadedBall(ball: Ball, detail: Detail) {
  const { id, cx, cy, r } = ball;
  const list = holes(ball, detail.count, detail.angular);
  const rimWidth = Math.max(4, r * 0.022);
  const edge = Math.max(5, r * 0.032);
  return `
  <defs>
    <radialGradient id="${id}-body" cx="${cx - r * 0.38}" cy="${cy - r * 0.42}" r="${r * 1.55}" gradientUnits="userSpaceOnUse">
      <stop offset="0" stop-color="${ball.light}"/>
      <stop offset="0.45" stop-color="${ball.mid}"/>
      <stop offset="1" stop-color="${ball.dark}"/>
    </radialGradient>
    <radialGradient id="${id}-shine" cx="${cx - r * 0.34}" cy="${cy - r * 0.5}" r="${r * 0.55}" gradientUnits="userSpaceOnUse">
      <stop offset="0" stop-color="#ffffff" stop-opacity="0.55"/>
      <stop offset="1" stop-color="#ffffff" stop-opacity="0"/>
    </radialGradient>
    <clipPath id="${id}-clip"><circle cx="${cx}" cy="${cy}" r="${r}"/></clipPath>
  </defs>
  <circle cx="${cx}" cy="${cy}" r="${r}" fill="url(#${id}-body)"/>
  <g clip-path="url(#${id}-clip)">
    ${list.map((h) => holeShape(ball, h, rimWidth, detail.lit)).join("\n    ")}
    ${ball.emblem ? (emblemTags.get(ball.emblem.file) ?? "") : ""}
    <circle cx="${cx}" cy="${cy}" r="${r}" fill="url(#${id}-shine)"/>
  </g>
  <circle cx="${cx}" cy="${cy}" r="${r - edge / 2}" fill="none" stroke="${ball.rim}" stroke-opacity="0.6" stroke-width="${edge}"/>`;
}

type ArtOptions = {
  variant: Variant;
  detail: Detail;
  // Scale of the artwork inside the canvas (maskable icons need room).
  scale: number;
  // Rounded corners with transparent outside, for favicons.
  corner: number;
};

function artSvg({ variant, detail, scale, corner }: ArtOptions) {
  const { front, back } = balls(variant);
  const offset = (S - S * scale) / 2;
  const shape =
    corner > 0
      ? `<rect width="${S}" height="${S}" rx="${corner}" fill="url(#bg)"/>`
      : `<rect width="${S}" height="${S}" fill="url(#bg)"/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${S}" height="${S}" viewBox="0 0 ${S} ${S}">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="${variant.top}"/>
      <stop offset="1" stop-color="${variant.bottom}"/>
    </linearGradient>
    <radialGradient id="glow" cx="${S * 0.62}" cy="${S * 0.42}" r="${S * 0.62}" gradientUnits="userSpaceOnUse">
      <stop offset="0" stop-color="${variant.glow}" stop-opacity="0.35"/>
      <stop offset="1" stop-color="${variant.glow}" stop-opacity="0"/>
    </radialGradient>
    <filter id="soft" x="-50%" y="-50%" width="200%" height="200%">
      <feGaussianBlur stdDeviation="28"/>
    </filter>
    <clipPath id="frame">${shape.replace(' fill="url(#bg)"', "")}</clipPath>
  </defs>
  <g clip-path="url(#frame)">
    ${shape}
    <rect width="${S}" height="${S}" fill="url(#glow)"/>
    <g transform="translate(${offset} ${offset}) scale(${scale})">
      <ellipse cx="${front.cx + 60}" cy="${front.cy + front.r - 6}" rx="${front.r * 1.05}" ry="${front.r * 0.16}" fill="#000000" fill-opacity="0.55" filter="url(#soft)"/>
      ${shadedBall(back, detail)}
      <circle cx="${front.cx + 14}" cy="${front.cy + 22}" r="${front.r}" fill="#000000" fill-opacity="0.35" filter="url(#soft)"/>
      ${shadedBall(front, detail)}
    </g>
  </g>
</svg>`;
}

// Liquid Glass layers: flat shapes with the holes cut out, so the system
// lights the edge of every hole like the glass balls on the sign-in screen.
function glassLayerSvg(ball: Ball) {
  const list = holes(ball, FULL.count, FULL.angular);
  const { id, cx, cy, r } = ball;
  // A crisp lit edge, so each ball reads cleanly against the other.
  const edge = r * 0.034;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${S}" height="${S}" viewBox="0 0 ${S} ${S}">
  <defs>
    <mask id="${id}-holes" maskUnits="userSpaceOnUse" x="0" y="0" width="${S}" height="${S}">
      <rect width="${S}" height="${S}" fill="#ffffff"/>
      ${list.map((h) => ellipse(h, 'fill="#000000"')).join("\n      ")}
    </mask>
    <radialGradient id="${id}-body" cx="${cx - r * 0.38}" cy="${cy - r * 0.42}" r="${r * 1.55}" gradientUnits="userSpaceOnUse">
      <stop offset="0" stop-color="${ball.light}"/>
      <stop offset="0.5" stop-color="${ball.mid}"/>
      <stop offset="1" stop-color="${ball.dark}"/>
    </radialGradient>
  </defs>
  <g mask="url(#${id}-holes)">
    <circle cx="${cx}" cy="${cy}" r="${r}" fill="url(#${id}-body)"/>
    <circle cx="${cx}" cy="${cy}" r="${r - edge / 2}" fill="none" stroke="${ball.rim}" stroke-opacity="0.75" stroke-width="${edge}"/>
  </g>
</svg>`;
}

function srgb(hex: string) {
  const [r, g, b] = [1, 3, 5].map(
    (start) => Number.parseInt(hex.slice(start, start + 2), 16) / 255,
  );
  return `srgb:${r.toFixed(5)},${g.toFixed(5)},${b.toFixed(5)},1.00000`;
}

function iconJson(variant: Variant) {
  const glassGroup = (layer: string, file = `${layer}.svg`) => ({
    layers: [
      {
        glass: true,
        "image-name": file,
        name: layer,
      },
    ],
    shadow: { kind: "layer-color", opacity: 0.5 },
    translucency: { enabled: true, value: 0.35 },
  });
  // The lit inner wall seen through an emblem cutout.
  const innerGroup = (layer: string) => ({
    layers: [{ glass: false, "image-name": `${layer}.svg`, name: layer }],
    shadow: { kind: "none", opacity: 0.5 },
  });
  const groups = variant.emblem
    ? [
        glassGroup("front", "front.png"),
        innerGroup("front-inner"),
        glassGroup("back"),
      ]
    : [glassGroup("front"), glassGroup("back")];
  return {
    fill: {
      "linear-gradient": [srgb(variant.top), srgb(variant.bottom)],
    },
    groups,
    "supported-platforms": { squares: ["iOS"] },
  };
}

async function png(svg: string, size: number, file: string, flatten = false) {
  let image = sharp(Buffer.from(svg), { density: 72 * (size / S) * 4 }).resize(
    size,
    size,
  );
  if (flatten) image = image.flatten({ background: "#000000" });
  const buffer = await image.png({ compressionLevel: 9 }).toBuffer();
  if (file) {
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, buffer);
    console.log(`wrote ${path.relative(ROOT, file)} (${size}px)`);
  }
  return buffer;
}

// ICO with embedded PNG frames (supported by every current browser).
function ico(frames: { size: number; data: Buffer }[]) {
  const header = Buffer.alloc(6 + frames.length * 16);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(frames.length, 4);
  let offset = header.length;
  frames.forEach((frame, i) => {
    const at = 6 + i * 16;
    header.writeUInt8(frame.size >= 256 ? 0 : frame.size, at);
    header.writeUInt8(frame.size >= 256 ? 0 : frame.size, at + 1);
    header.writeUInt8(0, at + 2);
    header.writeUInt8(0, at + 3);
    header.writeUInt16LE(1, at + 4);
    header.writeUInt16LE(32, at + 6);
    header.writeUInt32LE(frame.data.length, at + 8);
    header.writeUInt32LE(offset, at + 12);
    offset += frame.data.length;
  });
  return Buffer.concat([header, ...frames.map((frame) => frame.data)]);
}

// White silhouette for Android notification badges.
function badgeSvg() {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${S}" height="${S}" viewBox="0 0 ${S} ${S}">
  <defs>
    <mask id="cut" maskUnits="userSpaceOnUse" x="0" y="0" width="${S}" height="${S}">
      <rect width="${S}" height="${S}" fill="#ffffff"/>
      <circle cx="${FRONT_SHAPE.cx}" cy="${FRONT_SHAPE.cy}" r="${FRONT_SHAPE.r + 36}" fill="#000000"/>
    </mask>
  </defs>
  <circle cx="${BACK_SHAPE.cx}" cy="${BACK_SHAPE.cy}" r="${BACK_SHAPE.r}" fill="#ffffff" mask="url(#cut)"/>
  <circle cx="${FRONT_SHAPE.cx}" cy="${FRONT_SHAPE.cy}" r="${FRONT_SHAPE.r}" fill="#ffffff"/>
</svg>`;
}

async function writeIconBundle(variant: Variant, bundle: string) {
  const { front, back } = balls(variant);
  await rm(bundle, { recursive: true, force: true });
  await mkdir(path.join(bundle, "Assets"), { recursive: true });
  await writeFile(
    path.join(bundle, "icon.json"),
    `${JSON.stringify(iconJson(variant), null, 2)}\n`,
  );
  if (front.emblem) {
    const cut = await emblemImage(front, "#000000");
    await sharp(Buffer.from(glassLayerSvg(front)))
      .composite([{ ...cut, blend: "dest-out" }])
      .png({ compressionLevel: 9 })
      .toFile(path.join(bundle, "Assets", "front.png"));
    await writeFile(
      path.join(bundle, "Assets", "front-inner.svg"),
      `<svg xmlns="http://www.w3.org/2000/svg" width="${S}" height="${S}" viewBox="0 0 ${S} ${S}">
  <circle cx="${front.cx}" cy="${front.cy}" r="${front.r * 0.97}" fill="${front.emblem.glow}"/>
</svg>`,
    );
  } else {
    await writeFile(
      path.join(bundle, "Assets", "front.svg"),
      glassLayerSvg(front),
    );
  }
  await writeFile(path.join(bundle, "Assets", "back.svg"), glassLayerSvg(back));
  console.log(`wrote ${path.relative(ROOT, bundle)}`);
}

const ICTOOL =
  "/Applications/Xcode.app/Contents/Applications/Icon Composer.app/Contents/Executables/ictool";

// Picker previews show the real Liquid Glass rendering when Xcode is around,
// and fall back to the flat artwork elsewhere.
async function writePreview(variant: Variant, bundle: string, file: string) {
  if (existsSync(ICTOOL)) {
    const out = `${file}.tmp.png`;
    await promisify(execFile)(ICTOOL, [
      bundle,
      "--export-image",
      "--output-file",
      out,
      "--platform",
      "iOS",
      "--rendition",
      "Default",
      "--width",
      "1024",
      "--height",
      "1024",
      "--scale",
      "1",
    ]);
    await sharp(await readFile(out))
      .resize(180, 180)
      .png({ compressionLevel: 9 })
      .toFile(file);
    await rm(out, { force: true });
  } else {
    await png(
      artSvg({ variant, detail: FULL, scale: 1, corner: 230 }),
      180,
      file,
    );
  }
  console.log(`wrote ${path.relative(ROOT, file)}`);
}

// iOS names an alternate icon after its .icon bundle.
const nativeName = (variant: Variant) =>
  variant === PINK ? null : `icon-${variant.id}`;

async function main() {
  for (const variant of VARIANTS) await prepareEmblemTag(balls(variant).front);
  const full = artSvg({ variant: PINK, detail: FULL, scale: 1, corner: 0 });
  const rounded = artSvg({
    variant: PINK,
    detail: FULL,
    scale: 0.94,
    corner: 230,
  });
  const tiny = artSvg({
    variant: PINK,
    detail: SIMPLE,
    scale: 1.04,
    corner: 200,
  });
  const maskable = artSvg({
    variant: PINK,
    detail: FULL,
    scale: 0.78,
    corner: 0,
  });

  // Next metadata files. Next hashes these URLs, so browsers pick up changes.
  await writeFile(
    path.join(ROOT, "app", "favicon.ico"),
    ico([
      // Next labels the link with the first frame's size. 32px first so
      // retina tabs use this simplified art over the detailed icon.png.
      { size: 32, data: await png(tiny, 32, "") },
      { size: 16, data: await png(tiny, 16, "") },
      { size: 48, data: await png(tiny, 48, "") },
    ]),
  );
  console.log("wrote app/favicon.ico (32, 16, 48px)");
  await png(rounded, 512, path.join(ROOT, "app", "icon.png"));
  await png(full, 180, path.join(ROOT, "app", "apple-icon.png"), true);

  // PWA manifest and push notifications. New names, since /icons is cached
  // as immutable.
  const icons = path.join(ROOT, "public", "icons");
  await rm(icons, { recursive: true, force: true });
  await png(full, 192, path.join(icons, "pickle-192.png"), true);
  await png(full, 512, path.join(icons, "pickle-512.png"), true);
  await png(maskable, 512, path.join(icons, "pickle-maskable-512.png"), true);
  await png(badgeSvg(), 96, path.join(icons, "pickle-badge-96.png"));

  // Expo: 1024 opaque square, used for Android, web, and as a fallback.
  const mobileAssets = path.join(ROOT, "mobile", "assets");
  await png(full, 1024, path.join(mobileAssets, "icon.png"), true);

  // iOS 26+ Liquid Glass icons (Xcode also derives classic icons for older
  // iOS). The primary icon goes through Expo's ios.icon; alternates are
  // registered by mobile/modules/pickle-app-icon/app.plugin.js.
  const alternates = path.join(mobileAssets, "app-icons");
  await rm(alternates, { recursive: true, force: true });
  await mkdir(alternates, { recursive: true });
  for (const variant of VARIANTS) {
    const name = nativeName(variant);
    const bundle = name
      ? path.join(alternates, `${name}.icon`)
      : path.join(mobileAssets, "app.icon");
    await writeIconBundle(variant, bundle);
    await writePreview(
      variant,
      bundle,
      path.join(alternates, `preview-${variant.id}.png`),
    );
  }

  const registry = path.join(
    ROOT,
    "mobile",
    "src",
    "ui",
    "app-icons.generated.ts",
  );
  await writeFile(
    registry,
    `// Generated by scripts/generate-icons.ts. Do not edit.
import type { ImageSourcePropType } from "react-native";

export type AppIconChoice = {
  id: string;
  label: string;
  /** Alternate icon name on iOS, or null for the primary icon. */
  nativeName: string | null;
  preview: ImageSourcePropType;
};

export const appIconChoices: AppIconChoice[] = [
${VARIANTS.map(
  (variant) => `  {
    id: ${JSON.stringify(variant.id)},
    label: ${JSON.stringify(variant.label)},
    nativeName: ${JSON.stringify(nativeName(variant))},
    preview: require("../../assets/app-icons/preview-${variant.id}.png"),
  },`,
).join("\n")}
];
`,
  );
  console.log(`wrote ${path.relative(ROOT, registry)}`);
}

await main();
