// Use the circle's calendar, just like the Today task list.
export function celebrating(day: string) {
  return /^\d{4}-01-0[1-7]$/.test(day);
}

function svg(width: number, height: number, art: string) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}">${art}</svg>`;
}

// Outlines keep the lettering identical across browsers and native SVG.
const digits = [
  "",
  "M2 10L16 1H29V34H37V45H3V34H15V15L2 22Z",
  "M1 17C1 -5 38 -6 38 13C38 23 30 26 18 34H38V45H0V36C0 25 24 22 24 14C24 9 15 9 15 17Z",
  "M1 15C1 -6 37 -4 37 12Q37 19 30 22C44 26 40 46 19 46Q0 46 0 30H14C14 37 25 37 25 31Q25 27 18 27H13V18H19C27 18 25 10 19 10Q14 10 14 15Z",
  "M0 26L17 1H34V26H39V36H34V45H21V36H0ZM12 26H21V12Z",
  "M3 1H36V12H14L13 18C43 7 48 46 19 46Q1 46 0 31H14C15 38 26 37 25 30Q24 22 14 27H1Z",
  "M37 13H24C22 7 13 9 13 20C42 3 49 46 19 46C-9 46 -5 0 20 0Q35 0 37 13ZM14 30A5.5 5.5 0 1 0 25 30A5.5 5.5 0 1 0 14 30Z",
  "M0 1H37V10L22 45H6L22 12H0Z",
  "M8 22C-4 17 0 0 19 0S42 17 30 22C44 27 40 46 19 46S-6 27 8 22ZM14 14A5 4.5 0 1 0 24 14A5 4.5 0 1 0 14 14ZM13 32A6 5 0 1 0 25 32A6 5 0 1 0 13 32Z",
];

const lighting = `<defs>
 <radialGradient id="shell" cx="32%" cy="24%" r="79%">
  <stop offset="0%" stop-color="#ffffdc"/>
  <stop offset="22%" stop-color="#faff74"/>
  <stop offset="58%" stop-color="#e2f72c"/>
  <stop offset="86%" stop-color="#a0bc0b"/>
  <stop offset="96%" stop-color="#798708"/>
  <stop offset="100%" stop-color="#b5bc27"/>
 </radialGradient>
 <linearGradient id="inside" x1="0%" y1="0%" x2="25%" y2="100%">
  <stop offset="0%" stop-color="#151908"/>
  <stop offset="65%" stop-color="#424a06"/>
  <stop offset="100%" stop-color="#838f12"/>
 </linearGradient>
</defs>`;

// Orthographic projection compresses each circular opening along the radius.
function ring(count: number, tilt: number, offset: number) {
  const depth = Math.cos(tilt);
  const distance = 21.5 * Math.sin(tilt);
  return Array.from({ length: count }, (_, i) => {
    const angle = offset + (i * 360) / count;
    const x = (distance * Math.cos((angle * Math.PI) / 180)).toFixed(2);
    const y = (distance * Math.sin((angle * Math.PI) / 180)).toFixed(2);
    const hole = `<ellipse rx="${(3.12 * depth).toFixed(2)}" ry="3.12" transform="rotate(${angle})"/>`;
    return `<g transform="translate(${x} ${y})">
  <g transform="translate(.32 .66)" fill="#ffffac" opacity=".78">${hole}</g>
  <g fill="url(#inside)">${hole}</g>
 </g>`;
  }).join("");
}
const ball = `<circle r="21.7" fill="url(#shell)"/>${ring(1, 0, 0)}${ring(6, 0.58, 14)}${ring(12, 1.13, 29)}`;

export function yearArt(year: string) {
  return svg(
    182,
    52,
    lighting +
      Array.from(year, (digit, index) => {
        const x = 23 + index * 45;
        if (digit === "0")
          return `<g transform="translate(${x} 26)">${ball}</g>`;
        const nine = digit === "9";
        return `<path transform="translate(${x - 15} 3) skewX(-9) ${nine ? "rotate(180 19 23)" : ""}" fill="#ffacd6" fill-rule="evenodd" d="${digits[nine ? 6 : Number(digit)]}"/>`;
      }).join(""),
  );
}

function firework(color: string) {
  return svg(
    110,
    110,
    Array.from(
      { length: 18 },
      (_, i) =>
        `<g transform="rotate(${20 * i} 55 55)" stroke="${i % 3 ? color : "#fff2c4"}" stroke-linecap="round" stroke-width="2.4">
      <path d="M55 ${i % 2 ? 43 : 37}v-${i % 2 ? 13 : 22}"/>
      <path d="M55 ${i % 2 ? 23 : 8}v1" stroke-width="3.4"/>
    </g>`,
    ).join(""),
  );
}
export const bursts = [
  { x: 14, size: 88, xml: firework("#ff94c9") },
  { x: 86, size: 80, xml: firework("#ffce74") },
  { x: 31, size: 52, xml: firework("#ffce74") },
  { x: 69, size: 60, xml: firework("#ff94c9") },
];

export const stars = svg(
  320,
  100,
  Array.from({ length: 32 }, (_, i) => {
    const x = (i * 137) % 320;
    const y = ((i * 79) % 94) + 3;
    return `<path transform="translate(${x} ${y}) scale(${i % 4 ? 0.34 : 1})" fill="${i % 2 ? "#ffe3a2" : "#ffaacc"}" d="M0 -6Q1 -1 5 0Q1 1 0 6Q-1 1 -5 0Q-1 -1 0 -6"/>`;
  }).join(""),
);
