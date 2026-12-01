// Galeborne's hand-in program (Node 22, standard library only).
//
// Galeborne is a 3D pirate game for the desktop browser, built on a vendored Three.js r169: sail a
// brigantine across the Ironwind Reach, read the wind's points of sail, staff sails, guns and
// repairs from a limited crew, weigh a heavy hold against speed, trade between three ports, and
// fight rolling broadsides with round, chain and grape shot against corsairs, merchants and the
// Royal Navy. The game is game/ (static files, no build step, no network request); its four
// screenshots are in screenshots/.
//
// This program copies game/ and screenshots/ to the output directory (/output in the grader,
// MAKEFUN_OUTPUT_DIR elsewhere) and writes dossier.json there with buildDossier from the kit's
// vendor/makefun-game.ts, which stays byte for byte as the kit ships it. Two runs write the same
// bytes: nothing here depends on the clock, the machine or the order a directory lists in.
//
//   MAKEFUN_OUTPUT_DIR=out node main.ts

import { cpSync, existsSync, lstatSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier, DossierError, type DossierCaps } from './vendor/makefun-game.ts';

const repoRoot = fileURLToPath(new URL('.', import.meta.url));
const outputDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

/** The scorer's caps: the dossier text budget, the screenshot limits and the game/ tree limits. */
const SCORER_CAPS: DossierCaps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

/** Copies `name` (a directory beside this file) into the output directory, if it exists. */
function copyIntoOutput(name: string): void {
  const from = join(repoRoot, name);
  const to = join(outputDir, name);
  mkdirSync(to, { recursive: true });
  if (existsSync(from)) cpSync(from, to, { recursive: true });
}

/** Counts every file and directory under `dir` and sums the files' bytes, for a refusal message. */
function measureTree(dir: string): { entries: number; bytes: number } {
  let entries = 0;
  let bytes = 0;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    entries += 1;
    if (entry.isDirectory()) {
      const inner = measureTree(path);
      entries += inner.entries;
      bytes += inner.bytes;
    } else bytes += lstatSync(path).size;
  }
  return { entries, bytes };
}

mkdirSync(outputDir, { recursive: true });
copyIntoOutput('game');
copyIntoOutput('screenshots');

try {
  writeFileSync(join(outputDir, 'dossier.json'), buildDossier(outputDir, SCORER_CAPS));
} catch (error) {
  if (!(error instanceof DossierError)) throw error;
  const game = measureTree(join(outputDir, 'game'));
  console.error(`main.ts: no dossier.json written: ${error.message}`);
  console.error(`main.ts: game/ holds ${game.entries} entries and ${game.bytes} bytes (caps ${SCORER_CAPS.game_max_files} and ${SCORER_CAPS.game_max_bytes}).`);
  process.exitCode = 1;
}
