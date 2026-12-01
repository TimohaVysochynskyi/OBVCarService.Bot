import 'dotenv/config';
import { migrate } from '../platform/db/pool.js';
import { buildGlobalReport } from '../features/global-report/globalReportData.js';
import { buildSite } from '../features/global-report/globalReportBundle.js';
import { usageLine } from '../platform/openai/client.js';
import { config } from '../shared/config.js';

async function main() {
  const analyze = !process.argv.includes('--no-analyze');

  await migrate();
  const started = Date.now();

  const report = await buildGlobalReport({ analyze, budgetMs: 0 });
  const built = await buildSite(report);
  const seconds = ((Date.now() - started) / 1000).toFixed(1);

  const c = built.clips;
  console.log(`\n[buildReportSite] ${built.dir}`);
  console.log(`  період:      ${report.period.start.slice(0, 10)} — ${report.period.end.slice(0, 10)}`);
  console.log(`  дзвінків:    ${report.totals.calls}, менеджерів: ${report.managers.length}`);
  console.log(`  фрагментів:  вирізано ${c.cut}, узято готовими ${c.reused}, без таймкоду ${c.noTimecode}, без запису ${c.noRecording}, не вдалось ${c.failed}`);
  console.log(`  аудіо:       ${built.audio.files} файлів, ${(built.audio.bytes / 1048576).toFixed(1)} МБ`);
  console.log(`  зібрано за:  ${seconds}с`);
  console.log(`  витрачено:   ${usageLine()}`);
  console.log(`  адреса:      ${config.report.siteUrl || 'REPORT_SITE_URL не задано'}`);

  const incomplete = report.managers.filter((m) => m.partial).map((m) => m.display);
  if (incomplete.length) {
    console.log(`  ⚠️ неповне покриття аналізу: ${incomplete.join(', ')} — повтори прогін, він продовжить звідти, де кеш уже є`);
    process.exitCode = 1;
  }
  if (c.failed) {
    console.log('  ⚠️ частина фрагментів не вирізалась — у звіті там лишився лише текст цитати');
    process.exitCode = 1;
  }
}

main()
  .then(() => process.exit(process.exitCode || 0))
  .catch((err) => {
    console.error('[buildReportSite] впав:', err);
    process.exit(1);
  });
