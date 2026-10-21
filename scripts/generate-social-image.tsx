// Regenerate with: bun scripts/generate-social-image.tsx
// Commit the PNG so crawlers need neither image generation nor a session.
import { mkdir } from "node:fs/promises";
import { ImageResponse } from "next/og";
import sharp from "sharp";

const image = new ImageResponse(
  <div
    style={{
      display: "flex",
      flexDirection: "column",
      width: "100%",
      height: "100%",
      padding: "54px 64px",
      background: "#fce0ed",
      color: "#49182f",
      fontFamily: "sans-serif",
      position: "relative",
    }}
  >
    <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          width: 54,
          height: 54,
          borderRadius: 16,
          background: "#49182f",
          color: "#fce0ed",
          fontSize: 38,
          fontWeight: 700,
          paddingBottom: 9,
        }}
      >
        p.
      </div>
      <span style={{ fontSize: 30, fontWeight: 700, letterSpacing: -1 }}>
        Pickle Balls
      </span>
    </div>

    <div
      style={{
        display: "flex",
        flexDirection: "column",
        marginTop: 70,
        fontSize: 88,
        fontWeight: 700,
        lineHeight: 1.08,
        letterSpacing: -5,
      }}
    >
      <span>Make progress.</span>
      <span style={{ color: "#c52d75" }}>Together.</span>
    </div>
    <div style={{ display: "flex", marginTop: 24, fontSize: 25 }}>
      Your tasks. Your habits. Your people.
    </div>

    <svg
      width="360"
      height="370"
      viewBox="0 0 360 370"
      role="img"
      aria-label="Two overlapping pink balls"
      style={{ position: "absolute", right: 48, top: 132 }}
    >
      <circle cx="218" cy="133" r="119" fill="#f5a3c7" />
      <path
        d="M 159 30 C 239 103 251 151 274 238"
        fill="none"
        stroke="#fce0ed"
        strokeWidth="5"
      />
      <circle cx="137" cy="232" r="119" fill="#d9448a" />
      <path
        d="M 37 167 C 146 174 188 222 203 331 M 111 116 C 71 227 107 291 146 350"
        fill="none"
        stroke="#fce0ed"
        strokeWidth="5"
      />
    </svg>

    <div
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        marginTop: "auto",
        paddingTop: 25,
        borderTop: "1px solid #e8b4cb",
        fontSize: 21,
      }}
    >
      <span>Productivity for student groups</span>
      <span>pickle-balls.com</span>
    </div>
  </div>,
  { width: 1200, height: 630 },
);

await mkdir("public/social", { recursive: true });
// Lossless compression keeps the image light without degrading small text.
await sharp(Buffer.from(await image.arrayBuffer()))
  .png({ compressionLevel: 9 })
  .toFile("public/social/pickle-balls-pink-v1.png");
console.log("Wrote public/social/pickle-balls-pink-v1.png (1200 x 630)");
