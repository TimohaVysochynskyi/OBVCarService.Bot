import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readRepo } from '../helpers/repo.js';

const conf = readRepo('deploy/nginx/obv-report.conf');
const SITE_ROOT = '/var/www/obv-report';

function serverBlocks(text) {
  const blocks = [];
  let at = text.indexOf('server {');
  while (at !== -1) {
    let depth = 0;
    let end = at;
    for (; end < text.length; end += 1) {
      if (text[end] === '{') depth += 1;
      if (text[end] === '}' && --depth === 0) break;
    }
    blocks.push(text.slice(at, end + 1));
    at = text.indexOf('server {', end);
  }
  return blocks;
}

const [plain, secure] = serverBlocks(conf);

test('конфіг має рівно два сервери: перенаправлення з http і сам сайт на https', () => {
  assert.equal(serverBlocks(conf).length, 2);
  assert.match(plain, /listen 80;/);
  assert.match(secure, /listen 443 ssl;/);
});

test('по http не віддається жодного файлу — лише перенаправлення на https', () => {
  assert.match(plain, /return 301 https:\/\/\$host\$request_uri;/);
  assert.ok(!/\broot\b/.test(plain));
  assert.ok(!/location/.test(plain));
});

test('сайт із записами розмов не віддається без пароля', () => {
  assert.match(secure, /auth_basic "[^"]+";/);
  assert.match(secure, /auth_basic_user_file \/etc\/nginx\/obv-report\.htpasswd;/);
  assert.ok(!/auth_basic\s+off/.test(conf));
});

test('nginx дивиться в ту саму теку, яку радять ставити в REPORT_SITE_DIR', () => {
  assert.match(secure, new RegExp(`root ${SITE_ROOT};`));
  assert.ok(readRepo('.env.example').includes(SITE_ROOT));
  assert.ok(readRepo('DEPLOY.md').includes(`REPORT_SITE_DIR=${SITE_ROOT}`));
});

test('недописані .part і службові файли назовні не віддаються', () => {
  assert.match(secure, /location ~ \\\.part\$ \{\s*return 404;/);
  assert.match(secure, /location ~ \/\\\. \{\s*return 404;/);
});

test('сторінка, стилі й скрипт перевіряються щоразу, а аудіо кешується надовго', () => {
  assert.match(conf, /~\^\/audio\/\s+"private, max-age=\d+";/);
  assert.match(conf, /default\s+"no-cache";/);
  assert.match(secure, /add_header Cache-Control \$obv_report_cache always;/);
});

test('пошуковики не індексують сторінку, навіть якщо пароль колись знімуть', () => {
  assert.match(secure, /add_header X-Robots-Tag "noindex, nofollow" always;/);
});

test('заголовки стоять на рівні сервера, а не в location — інакше nginx мовчки скинув би решту', () => {
  const locations = [...secure.matchAll(/location[^{]*\{([^}]*)\}/g)].map((m) => m[1]);
  assert.ok(locations.length > 0);
  for (const body of locations) assert.ok(!/add_header/.test(body), `add_header у location: ${body.trim()}`);
});
