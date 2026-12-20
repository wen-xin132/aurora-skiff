// Aurora Skiff hand-in program. Copies the static game and its screenshots
// into the output directory and writes the dossier the judge reads, using the
// kit library in vendor/ exactly as shipped. Deterministic: no clock, no
// randomness, sorted walks only, so both grader runs write identical bytes.

import { cpSync, mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier } from './vendor/makefun-game.ts';

const repoRoot = dirname(fileURLToPath(import.meta.url));
const outputDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

function countTree(dir: string): { files: number; bytes: number } {
  let files = 0;
  let bytes = 0;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      const inner = countTree(path);
      files += inner.files;
      bytes += inner.bytes;
    } else if (entry.isFile()) {
      files += 1;
      bytes += statSync(path).size;
    }
  }
  return { files, bytes };
}

function handIn(): void {
  mkdirSync(outputDir, { recursive: true });
  for (const part of ['game', 'screenshots']) {
    const target = join(outputDir, part);
    rmSync(target, { recursive: true, force: true });
    cpSync(join(repoRoot, part), target, { recursive: true });
  }

  const dossier = buildDossier(outputDir, {
    text_max_bytes: 163840,
    screenshots: { max: 4, max_bytes: 262144 },
    game_max_files: 993,
    game_max_bytes: 48 * 1024 * 1024,
    game_path_max_bytes: 1000,
  });
  writeFileSync(join(outputDir, 'dossier.json'), dossier);

  const game = countTree(join(outputDir, 'game'));
  const shots = readdirSync(join(outputDir, 'screenshots')).sort();
  console.log(`aurora-skiff: game ${game.files} files, ${game.bytes} bytes`);
  console.log(`aurora-skiff: screenshots ${shots.join(', ')}`);
  console.log(`aurora-skiff: dossier.json ${dossier.byteLength} bytes -> ${outputDir}`);
}

handIn();
