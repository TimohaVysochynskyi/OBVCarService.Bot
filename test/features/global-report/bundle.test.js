import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm, writeFile, link } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readSrc } from '../../helpers/repo.js';
import { report } from './fixture.js';
import { buildSite } from '../../../src/features/global-report/globalReportBundle.js';
import { renderGlobalReport } from '../../../src/features/global-report/globalReportHtml.js';

function withoutTimecodes(source) {
  const copy = structuredClone(source);
  for (const manager of copy.managers) {
    for (const kind of ['strengths', 'weaknesses']) {
      for (const finding of manager[kind] || []) {
        for (const example of finding.examples || []) {
          example.start = null;
          example.end = null;
          delete example.audio;
        }
      }
    }
  }
  return copy;
}

async function inTempDir(fn) {
  const dir = await mkdtemp(join(tmpdir(), 'obv-bundle-test-'));
  try {
    return await fn(dir);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

test('збірка кладе в теку сторінку і обидва статичні файли', () =>
  inTempDir(async (dir) => {
    const offline = withoutTimecodes(report);
    await buildSite(offline, { dir });
    assert.equal(await readFile(join(dir, 'index.html'), 'utf8'), renderGlobalReport(offline));
    assert.equal(await readFile(join(dir, 'assets', 'app.css'), 'utf8'), readSrc('features/global-report/site/app.css'));
    assert.equal(await readFile(join(dir, 'assets', 'app.js'), 'utf8'), readSrc('features/global-report/site/app.js'));
  }));

test('після збірки в теці не лишається недописаних .part', () =>
  inTempDir(async (dir) => {
    await buildSite(withoutTimecodes(report), { dir });
    const leftovers = [...(await readdir(dir)), ...(await readdir(join(dir, 'assets')))].filter((f) => f.endsWith('.part'));
    assert.deepEqual(leftovers, []);
  }));

test('перезбирання підміняє сторінку цілком, а не переписує файл, який зараз читає вебсервер', () =>
  inTempDir(async (dir) => {
    const old = '<!doctype html><p>попередня збірка</p>';
    await writeFile(join(dir, 'index.html'), old, 'utf8');
    await link(join(dir, 'index.html'), join(dir, 'reader-holds-this.html'));

    await buildSite(withoutTimecodes(report), { dir });

    assert.equal(await readFile(join(dir, 'reader-holds-this.html'), 'utf8'), old);
    assert.notEqual(await readFile(join(dir, 'index.html'), 'utf8'), old);
  }));

test('/globalreport більше не пакує архів, а надсилає посилання на сайт', () => {
  const src = readSrc('features/global-report/globalReport.js');
  assert.ok(!/zip|sendDocument|InputFile/i.test(src));
  assert.match(src, /config\.report\.siteUrl/);
  assert.match(src, /InlineKeyboard\(\)\.url\(/);
  assert.match(src, /NOTICES\.reportSiteUrlMissing/);
});

test('у бандлі не лишилось виклику системного zip', () => {
  for (const file of ['features/global-report/globalReportBundle.js', 'scripts/buildReportSite.js']) {
    assert.ok(!/zip/i.test(readSrc(file)), `${file} досі згадує zip`);
  }
});
