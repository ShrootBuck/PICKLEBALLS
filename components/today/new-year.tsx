"use client";

import { useState } from "react";
import { bursts, stars, yearArt } from "@/lib/new-year";
import styles from "./new-year.module.css";

function background(xml: string) {
  return `url("data:image/svg+xml,${encodeURIComponent(xml)}")`;
}

export function NewYear({ day }: { day: string }) {
  const year = day.slice(0, 4);
  const [play, replay] = useState(0);
  return (
    <button
      type="button"
      className={styles.banner}
      aria-label={`Happy New Year ${year}! Replay fireworks`}
      onClick={() => replay(play + 1)}
    >
      <span
        className={styles.sky}
        style={{ backgroundImage: background(stars) }}
      />
      {bursts.map(({ x, size, xml }, i) => (
        <span
          key={`${play}-${x}`}
          className={styles.burst}
          style={{
            left: `${x}%`,
            width: size,
            backgroundImage: background(xml),
            animationDelay: `${i * 160}ms`,
          }}
        />
      ))}
      <span
        className={styles.year}
        style={{ backgroundImage: background(yearArt(year)) }}
      />
      <span className={styles.message}>Happy New Year!</span>
    </button>
  );
}
