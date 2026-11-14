import { cpSync, mkdirSync } from "node:fs";

mkdirSync(".next/static/expo", { recursive: true });
for (const name of ["_expo", "assets"])
  cpSync(`public/expo/${name}`, `.next/static/expo/${name}`, {
    recursive: true,
  });
