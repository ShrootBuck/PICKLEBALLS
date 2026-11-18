import { cpSync, existsSync, readFileSync, realpathSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, relative } from "node:path";
import { pathToFileURL } from "node:url";

// The standalone web image carries only Next's traced server files. Its
// startup still runs the Prisma migration CLI and the deployment lease, so copy
// those packages and every installed transitive dependency, nothing else.
export function packageClosure(directory, names) {
  const root = realpathSync(directory);
  const seen = new Map();
  function visit(name, from) {
    let manifest;
    try {
      manifest = createRequire(join(from, "noop.js")).resolve(
        `${name}/package.json`,
      );
    } catch {
      // Fall back to a directory walk for packages whose exports hide
      // package.json, then accept absent optional dependencies.
      for (let dir = from; ; dir = dirname(dir)) {
        const candidate = join(dir, "node_modules", name, "package.json");
        if (existsSync(candidate)) {
          manifest = candidate;
          break;
        }
        if (dir === dirname(dir) || !dir.startsWith(root)) return;
      }
    }
    const dir = realpathSync(dirname(manifest));
    if (seen.has(dir)) return;
    seen.set(dir, name);
    const pkg = JSON.parse(readFileSync(manifest, "utf8"));
    for (const dependency of Object.keys({
      ...pkg.dependencies,
      ...pkg.optionalDependencies,
    }))
      visit(dependency, dir);
  }
  for (const name of names) visit(name, root);
  return [...seen.keys()].map((dir) => relative(root, dir)).sort();
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const [source, target, ...names] = process.argv.slice(2);
  if (!source || !target || !names.length)
    throw new Error(
      "Usage: node collect-runtime-modules.mjs <app> <target> <package...>",
    );
  const packages = packageClosure(source, names);
  for (const path of packages)
    cpSync(join(source, path), join(target, path), {
      recursive: true,
      verbatimSymlinks: true,
    });
  console.log(`Collected ${packages.length} runtime packages.`);
}
