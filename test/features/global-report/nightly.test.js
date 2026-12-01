import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readSrc, sliceFunction } from '../../helpers/repo.js';
import { nightlyDue } from '../../../src/features/global-report/globalReport.js';

const src = readSrc('features/global-report/globalReport.js');

const at = (iso) => new Date(iso);

test('до години збірки сайт не перезбирається, навіть якщо вчорашнього дня на ньому ще немає', () => {
  assert.equal(nightlyDue(at('2026-12-01T00:30:00.000Z'), '2026-11-29', 3), false);
});

test('після години збірки сайт перезбирається, якщо на ньому ще не вчорашній день', () => {
  assert.equal(nightlyDue(at('2026-12-01T01:05:00.000Z'), '2026-11-29', 3), true);
});

test('якщо бот лежав о третій, збірка відбудеться, щойно він підніметься вдень', () => {
  assert.equal(nightlyDue(at('2026-12-01T12:00:00.000Z'), '2026-11-29', 3), true);
});

test('сайт, уже зібраний до вчора, удруге за добу не перезбирається', () => {
  assert.equal(nightlyDue(at('2026-12-01T12:00:00.000Z'), '2026-11-30', 3), false);
});

test('сайт, який ще ніколи не збирався, теж підхоплюється', () => {
  assert.equal(nightlyDue(at('2026-12-01T12:00:00.000Z'), null, 3), true);
});

function recordBuildWith({ hourNow }) {
  const marked = [];
  const alerts = [];
  const fn = new Function(
    'markSiteBuiltThrough', 'alertOnce', 'settledAt', 'NOTICES', 'ALERT_KEY',
    `return (${sliceFunction(src, 'async function recordBuild(')});`
  )(
    async (day) => marked.push(day),
    async (key, opts) => alerts.push({ key, active: opts.active }),
    () => hourNow >= 3,
    { reportSiteRecovered: 'ok' },
    'report_site'
  );
  return { fn, marked, alerts };
}

const report = (partial) => ({ period: { through: '2026-11-30' }, managers: [{ partial: false }, { partial }] });

test('повна збірка після години збірки позначає сайт зібраним до вчора і знімає алерт', async () => {
  const { fn, marked, alerts } = recordBuildWith({ hourNow: 10 });
  assert.equal(await fn(report(false), new Date()), true);
  assert.deepEqual(marked, ['2026-11-30']);
  assert.deepEqual(alerts, [{ key: 'report_site', active: false }]);
});

test('неповна збірка не позначається — нічна дорахує пропущені дні', async () => {
  const { fn, marked } = recordBuildWith({ hourNow: 10 });
  assert.equal(await fn(report(true), new Date()), false);
  assert.deepEqual(marked, []);
});

test('ручна збірка до години збірки не скасовує нічну: пізні дзвінки вчорашнього дня ще доїжджають', async () => {
  const { fn, marked } = recordBuildWith({ hourNow: 1 });
  assert.equal(await fn(report(false), new Date()), true);
  assert.deepEqual(marked, []);
});

test('нічна збірка йде без обмеження в дві хвилини, а ручна — з ним', () => {
  assert.match(sliceFunction(src, 'async function rebuildNightly('), /rebuildSite\(\{ analyze: true, budgetMs: 0 \}\)/);
  assert.match(sliceFunction(src, 'async function sendGlobalReport('), /rebuildSite\(\{ analyze: true \}\)/);
});

test('нічна, ручна і серверна збірки йдуть через один замок — день не аналізується двічі одночасно', () => {
  assert.match(sliceFunction(src, 'function rebuildSite('), /if \(inFlight\) return inFlight;/);
  assert.match(readSrc('scripts/buildReportSite.js'), /rebuildSite\(/);
});

test('збій нічної збірки потрапляє і в журнал, і в алерт', () => {
  const body = sliceFunction(src, 'async function noteNightlyFailure(');
  assert.match(body, /recordError\(/);
  assert.match(body, /alertOnce\(ALERT_KEY, \{\s*active: true/);
});

test('після збою наступна спроба не раніше ніж за годину, а не кожні п’ять хвилин', () => {
  const body = sliceFunction(src, 'async function rebuildNightly(');
  assert.ok(body.indexOf('nextNightlyAttempt =') < body.indexOf('await rebuildSite('));
});

test('бот запускає нічну збірку на старті', () => {
  assert.match(readSrc('apps/bot/index.js'), /startNightlySiteRebuild\(\);/);
});
