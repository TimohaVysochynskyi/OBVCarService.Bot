import { copyFile, mkdir, readdir, rename, writeFile, stat } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { renderGlobalReport } from './globalReportHtml.js';
import { attachClips, siteDir, AUDIO_DIR } from './globalReportAudio.js';


const HERE = dirname(fileURLToPath(import.meta.url));
const STATIC_DIR = join(HERE, 'site');
const STATIC_FILES = ['app.css', 'app.js'];
const ASSETS_DIR = 'assets';

const partOf = (path) => `${path}.${process.pid}.part`;

async function publish(path, write) {
  const part = partOf(path);
  await write(part);
  await rename(part, path);
}

async function copyStatic(dir) {
  const out = join(dir, ASSETS_DIR);
  await mkdir(out, { recursive: true });
  for (const name of STATIC_FILES) {
    const from = join(STATIC_DIR, name);
    try {
      await publish(join(out, name), (part) => copyFile(from, part));
    } catch (err) {
      const hint = name === 'app.css' ? ' — зібрати його: npm run build:css' : '';
      throw new Error(`не знайдено ${from}${hint}: ${err.message}`);
    }
  }
}

async function audioStats(dir) {
  try {
    const files = await readdir(join(dir, AUDIO_DIR));
    let bytes = 0;
    for (const f of files) {
      if (!f.endsWith('.mp3')) continue;
      bytes += (await stat(join(dir, AUDIO_DIR, f))).size;
    }
    return { files: files.filter((f) => f.endsWith('.mp3')).length, bytes };
  } catch {
    return { files: 0, bytes: 0 };
  }
}

async function buildSite(report, { dir = siteDir() } = {}) {
  await mkdir(dir, { recursive: true });
  const clips = await attachClips(report, { dir });
  await copyStatic(dir);
  const html = renderGlobalReport(report);
  await publish(join(dir, 'index.html'), (part) => writeFile(part, html, 'utf8'));
  return { dir, clips, audio: await audioStats(dir) };
}

export { buildSite };
