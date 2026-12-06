/**
 * Starlight Salvage — make.fun entry point (Node 22, standard library only).
 *
 * The grader runs `node main.ts` with no network, a read-only copy of this
 * repository, and an empty writable output directory at $MAKEFUN_OUTPUT_DIR
 * (/output inside the grader). This program hands the game in:
 *
 *   1. Copies game/ and screenshots/ from beside this file into the output
 *      directory.
 *   2. Writes dossier.json with buildDossier from vendor/makefun-game.ts
 *      (the kit's library, copied unchanged), under the scorer's caps, so
 *      the dossier is byte for byte what the gate rebuilds.
 *
 * The run is deterministic: the same repository files always produce the
 * same output bytes. Run locally with:
 *
 *   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
 *
 * then open game/index.html in a desktop browser to play (fully offline).
 */
import { chmodSync, cpSync, existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { buildDossier, DossierError, type DossierCaps } from "./vendor/makefun-game.ts";

const ROOT = fileURLToPath(new URL(".", import.meta.url));
const OUT = process.env.MAKEFUN_OUTPUT_DIR ?? "/output";

// The scorer's caps (gate.json): text_max_bytes shapes the dossier bytes;
// the rest refuse an entry the scorer would refuse — more than 4 screenshots
// or one over 256 KiB, more than 993 entries in game/, more than 48 MiB of
// game files, or a game/ path over 1,000 bytes.
const CAPS: DossierCaps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

function listFiles(dir: string, prefix = ""): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir).sort()) {
    const rel = prefix === "" ? name : `${prefix}/${name}`;
    if (statSync(join(dir, name)).isDirectory()) out.push(...listFiles(join(dir, name), rel));
    else out.push(rel);
  }
  return out;
}

// When buildDossier refuses, name every problem a maker can fix locally —
// screenshot count/size/format and the game tree's size — instead of only
// the first refusal the library stopped at.
function refusalLines(err: Error): string[] {
  const lines: string[] = [`main.ts: no dossier.json written: ${err.message}`];
  const shotsDir = join(OUT, "screenshots");
  if (existsSync(shotsDir)) {
    const shots = readdirSync(shotsDir).filter((f) => !f.startsWith(".")).sort();
    if (shots.length < 3 || shots.length > 4)
      lines.push(`  screenshots/: ${shots.length} images (the bounty takes 3 or 4)`);
    for (const name of shots) {
      const bytes = statSync(join(shotsDir, name)).size;
      if (bytes > 262144) lines.push(`  screenshots/${name}: ${bytes} bytes (max 262144)`);
      if (!/\.(png|jpe?g)$/i.test(name)) lines.push(`  screenshots/${name}: not a .png or .jpg name`);
    }
  } else {
    lines.push("  screenshots/: missing (the bounty takes 3 or 4 PNG or JPEG renders)");
  }
  const gameDir = join(OUT, "game");
  if (existsSync(gameDir)) {
    const files = listFiles(gameDir);
    const total = files.reduce((sum, f) => sum + statSync(join(gameDir, f)).size, 0);
    if (!files.includes("index.html")) lines.push("  game/index.html: missing");
    if (total > 50331648) lines.push(`  game/: ${total} bytes in all (max 50331648)`);
  } else {
    lines.push("  game/: missing");
  }
  return lines;
}

function main(): void {
  mkdirSync(OUT, { recursive: true });
  cpSync(join(ROOT, "game"), join(OUT, "game"), { recursive: true });
  mkdirSync(join(OUT, "screenshots"), { recursive: true });
  if (existsSync(join(ROOT, "screenshots")))
    cpSync(join(ROOT, "screenshots"), join(OUT, "screenshots"), { recursive: true });

  let dossier: Uint8Array;
  try {
    dossier = buildDossier(OUT, CAPS);
  } catch (err) {
    if (!(err instanceof DossierError)) throw err;
    for (const line of refusalLines(err)) console.error(line);
    process.exit(1);
  }
  writeFileSync(join(OUT, "dossier.json"), dossier);

  // The grader reads /output as another user: keep every output readable.
  for (const rel of [...listFiles(join(OUT, "game")).map((f) => join("game", f)),
                     ...listFiles(join(OUT, "screenshots")).map((f) => join("screenshots", f)),
                     "dossier.json"]) {
    chmodSync(join(OUT, rel), 0o644);
  }

  const gameFiles = listFiles(join(OUT, "game"));
  const shots = listFiles(join(OUT, "screenshots"));
  console.log(`Starlight Salvage dossier written to ${OUT}`);
  console.log(`  game files: ${gameFiles.length} (${gameFiles.join(", ")})`);
  console.log(`  screenshots: ${shots.length} (${shots.join(", ")})`);
  console.log(`  dossier: dossier.json (${dossier.length} bytes)`);
}

main();
