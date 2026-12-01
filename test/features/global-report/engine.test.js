import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { SRC, readRepo, readSrc, orphanClasses } from '../../helpers/repo.js';
import { engineSection } from '../../../src/features/global-report/html/engine.js';
import { report } from './fixture.js';

const HTML_DIR = path.join(SRC, 'features/global-report/html');
const css = readSrc('features/global-report/site/app.css');
const appJs = readSrc('features/global-report/site/app.js');

const month = (key, title, count, total, booked) => ({ key, title, count, total, booked });
const real = {
  ...report,
  engine: {
    ...report.engine,
    total: 197,
    months: [
      month('2026-06', 'червень 2026', 14, 257, 3),
      month('2026-07', 'липень 2026', 38, 644, 3),
      month('2026-08', 'серпень 2026', 42, 568, 7),
      month('2026-09', 'вересень 2026', 37, 588, 6),
      month('2026-10', 'жовтень 2026', 36, 571, 5),
      month('2026-11', 'листопад 2026', 30, 385, 1),
    ],
  },
};
const html = engineSection(real);

test('жодна таблиця звіту не має класу grid — у Tailwind це display:grid, і таблиця розсипається', () => {
  const offenders = [];
  for (const file of fs.readdirSync(HTML_DIR).filter((f) => f.endsWith('.js'))) {
    const src = fs.readFileSync(path.join(HTML_DIR, file), 'utf8');
    for (const m of src.matchAll(/<table class="([^"]*)"/g)) {
      if (m[1].split(/\s+/).includes('grid')) offenders.push(file);
    }
  }
  assert.deepEqual(offenders, []);
});

test('таблиця «По місяцях» має рамки й відступи комірок, як таблиця категорій', () => {
  const table = html.slice(html.indexOf('<table'), html.indexOf('</table>'));
  assert.match(table, /border-collapse/);
  assert.match(table, /border-l border-line px-1\.5 py-2 text-right/);
});

test('у таблиці є підсумковий рядок, і частка в ньому рахується від усіх розмов, а не середнім відсотків', () => {
  const foot = html.slice(html.indexOf('<tfoot>'), html.indexOf('</tfoot>'));
  assert.match(foot, />Разом</);
  assert.match(foot, />197</);
  assert.match(foot, />6\.5%</);
  assert.match(foot, />25</);
});

test('на телефоні місяць коротший (чер\'26), на ширшому екрані — повна назва', () => {
  assert.match(html, /<span class="sm:hidden">чер'26<\/span><span class="hidden sm:inline">червень 2026<\/span>/);
});

test('графік не розтягується на всю картку: поруч із таблицею на десктопі й обмежений на планшеті', () => {
  assert.match(html, /<div class="grid gap-x-4 lg:grid-cols-2 lg:items-start">\s*<div class="w-full max-w-xl lg:max-w-none">\s*<figure/);
});

test('вісь кількості звернень підписана цілими числами — півзвернення не буває', () => {
  const ticks = [...html.matchAll(/class="chart-axis">([^<]+)</g)].map((m) => m[1]).filter((t) => /^\d/.test(t));
  assert.deepEqual(ticks, ['0', '11', '22', '33', '44']);
});

test('кожен клас секції має правило в зібраному CSS', () => {
  const { orphans } = orphanClasses(html, css, appJs);
  assert.deepEqual(orphans, [], `класи без правила: ${orphans.join(', ')}`);
});

test('на вузькому екрані підписи осей графіків більші — SVG там стискається нижче масштабу 1', () => {
  assert.match(readRepo('tailwind/input.css'), /@media \(max-width: 639px\) \{\s*\.chart-axis \{\s*font-size: 13px;/);
});
