# Деплой на VPS (AlmaLinux) — покрокова інструкція

Хостинг — власний VPS на **AlmaLinux 10**. Два процеси з одного репо тримає **pm2**:

| Процес       | Команда                                           | Режим                                                                                                                     |
| ------------ | ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `obv-bot`    | `node src/apps/bot/index.js`                      | Постійно онлайн 24/7 (long-polling) — бот звітності + авто-звіти 13:00/19:30 (Kyiv)                                       |
| `obv-poller` | `node src/apps/poller/index.js` (`JOB_TYPE=poll`) | Разова задача кожні 15 хв: тягне нові дзвінки з Binotel → транскрибує → класифікує → визначає менеджера → пише в Postgres |

Обидва читають один `.env` з кореня проєкту (кожен entrypoint робить `import 'dotenv/config'`). Розклад поллера й тримання бота живим — усе через pm2 (`ecosystem.config.cjs` у репо), окремий system-cron чи Docker не потрібні.

Схема БД створюється сама при першому старті (`migrate()` / `migrateKb()`) — **ніяких ручних seed-кроків немає**. `migrate()` застосовує пронумеровані файли з `src/platform/db/migrations/` і записує їх у таблицю `schema_migrations`; на вже наповненій базі перший запуск просто проставить усі дев'ять як застосовані, схему не змінюючи (перевірено на копії робочої бази).

## Крок 1 — Node.js 20+, git і ffmpeg

Підключись по SSH (PuTTY: Host = IP, Port 22, логін+пароль). Перевір, що є:

```bash
node -v; git --version; ffmpeg -version | head -1
```

Якщо Node немає або версія < 20 — постав Node 20 з NodeSource:

```bash
curl -fsSL https://rpm.nodesource.com/setup_20.x | sudo bash -
sudo dnf install -y nodejs git
node -v   # має бути v20.x
```

**ffmpeg** потрібен для нарізки аудіо-фрагментів у доказовому звіті бота (кліпи навколо цитат). На AlmaLinux він у RPM Fusion:

```bash
sudo dnf install -y epel-release
sudo dnf install -y "https://mirrors.rpmfusion.org/free/el/rpmfusion-free-release-$(rpm -E %rhel).noarch.rpm"
sudo dnf install -y ffmpeg
ffmpeg -version | head -1
```

> Без ffmpeg бот НЕ падає — доказовий звіт просто йде текстом без аудіо-кліпів (preflight-перевірка в `src/features/reporting/audioClip.js`). Якщо ffmpeg не на PATH — вкажи шлях у `.env`: `FFMPEG_PATH=/usr/bin/ffmpeg`.

## Крок 2 — Клонувати репо і поставити залежності

```bash
cd ~
git clone https://github.com/TimohaVysochynskyi/OBVCarService.Bot.git
cd OBVCarService.Bot
npm install --omit=dev
```

## Крок 3 — Файл `.env`

Створи `.env` у корені (`nano .env`) з реальними значеннями. Повний список і коментарі — `.env.example`. Ключове:

```ini
DATABASE_URL=postgres://obvbot:password@localhost:5432/obvbot   # local PG18; SSL auto-off for localhost
BINOTEL_API_KEY=...
BINOTEL_API_SECRET=...
BINOTEL_BASE_URL=https://api.binotel.com/api/4.0
OPENAI_API_KEY=...
OPENAI_TRANSCRIBE_MODEL=gpt-4o-mini-transcribe
OPENAI_ANALYZE_MODEL=gpt-4o-mini  # classification + per-call behavior MAP
OPENAI_REPORT_MODEL=gpt-4o        # report REDUCE (aggregation into findings); rare, so a stronger tier
OPENAI_EMBED_MODEL=text-embedding-3-small
CALL_LANGUAGE=
ELEVENLABS_API_KEY=...            # primary transcriber (STT + diarization/multichannel + timecodes); empty = OpenAI fallback
ELEVENLABS_STT_MODEL=scribe_v1
ELEVENLABS_NUM_SPEAKERS=2
ELEVENLABS_MIN_BALANCE_USD=2      # low-balance alert threshold (needs `user_read` permission on the key)
ELEVENLABS_USD_PER_1000_CREDITS=0.22  # credits→USD estimate; calibrate to your ElevenLabs dashboard
FFMPEG_PATH=ffmpeg                # audio-clip cutter for the evidence report (see Крок 1)
FFPROBE_PATH=ffprobe              # stereo/mono detection for multichannel STT (ships with ffmpeg)
AUDIO_STORAGE_DIR=                # local archive of call recordings; empty = <repo>/data/recordings
AUDIO_MIN_FREE_MB=1024            # one-time alert threshold for free disk space
AUDIO_CLIP_PAD_SEC=3
BACKFILL_LIMIT=30
JOB_TYPE=poll
POLL_WINDOW_MINUTES=20
SHARED_EXTENSIONS=901,902
MAX_PENDING_ATTEMPTS=20
TELEGRAM_BOT_TOKEN=...
TELEGRAM_BOOTSTRAP_CHAT_IDS=... # bootstrap: user ids seeded as directors (only Telegram id in env)
OPERATOR_ALIASES=
```

> Куди слати алерти/звіти ТА о котрій — більше НЕ в env, а в БД, кероване в боті: `/settings` → «Сповіщення про поломки» / «Щоденні звіти» / «Час звітів». На чистій БД списки отримувачів порожні; після старту зайдіть у бот і додайте їх (для групи-алертів — опція «числовий ID чату»). Час звітів до редагування = дефолт 13:00/19:30. Прибрані env-змінні: `TELEGRAM_CHAT_ID`, `BOT_REPORT_CHAT_ID`, `BOT_REPORT_TIMES`. `BOT_ALLOWED_CHAT_IDS` → `TELEGRAM_BOOTSTRAP_CHAT_IDS`.

> **Алерт про низький баланс ElevenLabs** іде тим самим отримувачам «Сповіщення про поломки». Щоб він працював, у самому ElevenLabs дай API-ключу дозвіл **`user_read`** (Developers → API Keys → права ключа), інакше бот один раз попередить, що не може читати баланс. Поріг — `ELEVENLABS_MIN_BALANCE_USD` (дефолт $2); долар оцінюється з кредитів за `ELEVENLABS_USD_PER_1000_CREDITS` — підкрутіть під суму, яку показує ваш дашборд.

> Якщо був період без коштів на ElevenLabs (дзвінки пішли через OpenAI, без діаризації/таймкодів) — після поповнення прожени `npm run retranscribe:last` (останні 7 дзвінків форсовано через ElevenLabs).

Транскрипція йде через **ElevenLabs STT (Scribe)** — транскрипція + розділення мовців в одному виклику, готовий діалог зберігається одразу. Для ~50 дзвінків/день потрібен план **Scale** (~$330/міс; STT = 330 кредитів/хв). Без `ELEVENLABS_API_KEY` (або якщо API впав) — автоматичний fallback на OpenAI-транскрипцію (без розділення мовців), дзвінок не губиться.

База знань бота потребує **pgvector** — `migrateKb()` створює розширення сам (`CREATE EXTENSION IF NOT EXISTS vector`). На локальному PG18 його треба спершу поставити пакетом (`sudo dnf install -y pgvector_18` або збірка з джерел) і перезапустити Postgres. Нема розширення → база знань просто вимкнеться, решта бота живе.

Бот і поллер використовують **один** `TELEGRAM_BOT_TOKEN` (`@OBVCarServiceWork_bot`): поллер шле ним лише вихідні алерти, бот — інтерактив + звіти; конфлікту `getUpdates` немає.

## Крок 4 — pm2: запуск обох процесів

```bash
sudo npm install -g pm2
pm2 start ecosystem.config.cjs
pm2 status
```

`ecosystem.config.cjs` уже в репо: `obv-bot` (autorestart, тримається online) і `obv-poller` (`autorestart:false` + `cron_restart: */15 * * * *` — pm2 перезапускає його кожні 15 хв; між запусками статус `stopped` — це нормально).

## Крок 5 — Автозапуск після ребуту

```bash
pm2 save
pm2 startup
```

`pm2 startup` виведе готовий рядок `sudo env PATH=... pm2 startup systemd -u <user> ...` — скопіюй і виконай його. Після цього pm2 підніме обидва процеси після будь-якого перезавантаження VPS.

> Самому боту вхідні порти не потрібні: він працює на long-polling (лише вихідні з'єднання). Порти 80/443 відкриваються тільки під сайт звіту (Крок 9).

## Крок 6 — Перевірка

```bash
pm2 logs obv-bot --lines 30      # старт grammy без помилок
pm2 logs obv-poller --lines 30   # [poll], [binotel], [processCalls]
```

У Telegram відкрий `@OBVCarServiceWork_bot` → `/start` → `/menu`.

## Крок 7 — одноразовий беклог доказового звіту

Нові дзвінки одразу зберігають таймкоди (`segments`) і per-call аналіз (`behaviors`). Щоб доказовий звіт з аудіо працював і на вже наявних дзвінках, прожени беклог (останні 30 дзвінків кожного оператора-людини перетранскрибуються через ElevenLabs заради таймкодів + per-call map). Ідемпотентно — дзвінки, що вже мають `segments`, пропускаються.

```bash
cd ~/OBVCarService.Bot
npm run backfill:analysis        # BACKFILL_LIMIT (дефолт 30) керує глибиною
```

> Потребує `ELEVENLABS_API_KEY` + `OPENAI_API_KEY` (кредити) і записів (локальний архів або Binotel). Дзвінки, запису яких немає ні локально, ні в Binotel, пропускаються з попередженням.

## Крок 8 — одноразовий беклог АУДІО (локальний архів записів)

Нові дзвінки з моменту деплою зберігають свій mp3 на диск автоматично (`src/platform/audio/store.js`, папка `data/recordings/YYYY-MM/`). Щоб архів не починався з дня деплою, стягни записи всіх дзвінків, які вже є в БД:

```bash
cd ~/OBVCarService.Bot
nohup npm run backfill:audio > backfill_audio.log 2>&1 &
tail -f backfill_audio.log
```

- Найстаріші дзвінки йдуть першими (їх Binotel видалить першими), пауза 1.5 с між дзвінками (rate-limit Binotel), тож ~800 дзвінків ≈ 45-50 хв.
- **Ідемпотентно й безпечно повторювати:** уже заархівовані пропускаються, файл, що є на диску, не перезавантажується. Прогін із помилками віддає non-zero exit — просто запусти команду ще раз, вона продовжить.
- Обʼєм: Binotel віддає mp3 32 kbps моно (~4 КБ/с) → ~270 КБ на дзвінок, ~150 МБ/міс приросту. Перевір вільне місце: `df -h /`.
- Записи зберігаються **назавжди** (вимога клієнта), тому поллер шле один алерт, коли вільного місця стає менше `AUDIO_MIN_FREE_MB` (деф. 1024 МБ).
- ⚠️ Папка `data/` **не в git** і **не бекапиться** — при переїзді на інший сервер її треба перенести вручну (`rsync`).

## Крок 9 — сайт «Звіту за весь період» на `report.obvcarservice.com.ua`

`/globalreport` збирає статичний сайт у `REPORT_SITE_DIR` і надсилає в Telegram посилання на нього. Роздає сайт **nginx**, а не бот: перезапуск чи падіння бота сайт не кладе. Конфіг лежить у репо — `deploy/nginx/obv-report.conf`.

Порядок кроків важливий: конфіг посилається на сертифікат, тож спершу сертифікат, потім конфіг.

**1. DNS.** A-запис `report.obvcarservice.com.ua` має вказувати на IP цього VPS: `dig +short report.obvcarservice.com.ua`.

**2. Пакети й порти.**

```bash
sudo dnf install -y epel-release
sudo dnf install -y nginx certbot python3-certbot-nginx httpd-tools
sudo systemctl enable --now nginx
sudo firewall-cmd --permanent --add-service=http --add-service=https && sudo firewall-cmd --reload
```

**3. Сертифікат** (Let's Encrypt, безкоштовний, продовжується сам; після продовження nginx перечитує його через `--deploy-hook`):

```bash
sudo certbot certonly --nginx -d report.obvcarservice.com.ua   --agree-tos --register-unsafely-without-email --deploy-hook "systemctl reload nginx"
sudo systemctl enable --now certbot-renew.timer
systemctl list-timers certbot-renew.timer    # у колонці NEXT має стояти дата, а не «-»
```

⚠️ Саме `--now`: на цьому VPS таймер був `enabled`, але не запущений, і через це сертифікат сусіднього сайту на тому ж nginx тихо прострочився.

**4. Тека сайту — поза `/root`.** До `/root` nginx не дістанеться ні правами, ні під SELinux, тому сайт живе в `/var/www/obv-report`. Наявні аудіо-фрагменти варто перенести — інакше перша збірка наріже їх заново:

```bash
sudo mkdir -p /var/www/obv-report
cp -r ~/OBVCarService.Bot/data/report-site/. /var/www/obv-report/ 2>/dev/null || true
sudo restorecon -R /var/www
```

⚠️ Саме `cp -r`, а не `cp -a`: `-a` переносить SELinux-мітку `/root`, і nginx отримає `403` на кожен файл. `restorecon` виправляє мітки в будь-якому разі.

**5. Пароль.** Без файлу паролів nginx віддає `500` на кожен запит — сайт закритий, а не відкритий, тож забутий крок не опублікує записи розмов:

```bash
sudo htpasswd -c -B /etc/nginx/obv-report.htpasswd <логін>
```

Додати ще одну людину — та сама команда без `-c` (з `-c` файл створюється наново і попередні логіни зникають).

**6. Конфіг nginx:**

```bash
sudo cp ~/OBVCarService.Bot/deploy/nginx/obv-report.conf /etc/nginx/conf.d/
sudo nginx -t && sudo systemctl reload nginx
```

**7. `.env` бота** і перезапуск:

```ini
REPORT_SITE_DIR=/var/www/obv-report
REPORT_SITE_URL=https://report.obvcarservice.com.ua/
```

```bash
pm2 reload ecosystem.config.cjs
```

**8. Перевірка:**

```bash
curl -sI https://report.obvcarservice.com.ua/ | head -1               # 401 — без пароля не пускає
curl -sI -u <логін> https://report.obvcarservice.com.ua/ | head -1    # 200
curl -sI http://report.obvcarservice.com.ua/ | head -1                # 301 на https
```

Далі в Telegram: `/globalreport` → повідомлення з кнопкою «📊 Відкрити звіт». Перезібрати без Telegram — `npm run build:site` (той самий результат у тій самій теці).

- **Кешування:** сторінка, стилі й скрипт перевіряються браузером щоразу (`no-cache`, у відповідь іде дешевий `304`), тож після деплою нова верстка не змішується зі старим `app.css`. Аудіо-фрагменти кешуються на 30 днів — їхні імена залежать від вмісту.
- **Атомарність:** збірка пише кожен файл у `*.part` і перейменовує, тож браузер ніколи не отримає недописаної сторінки. `*.part` назовні не віддаються.
- Пошуковики сторінку не індексують (`X-Robots-Tag: noindex`), навіть якщо пароль колись знімуть.

## Оновлення коду

```bash
cd ~/OBVCarService.Bot
git pull
npm install --omit=dev
pm2 reload ecosystem.config.cjs
```

Якщо в диффі змінився `deploy/nginx/obv-report.conf` — скопіювати його ще раз (Крок 9.6) і `sudo nginx -t && sudo systemctl reload nginx`.

## Корисні команди pm2

- `pm2 status` — стан процесів
- `pm2 logs` — живі логи обох
- `pm2 restart obv-bot` / `pm2 restart obv-poller`
- `pm2 reload ecosystem.config.cjs` — застосувати оновлення без простою

## Вартість

VPS (постійний, бо бот живе 24/7) + змінна частина OpenAI + ElevenLabs (Scale). Postgres — локальний на тому ж VPS (без окремого хостингу). ffmpeg, nginx і сертифікат Let's Encrypt — безкоштовні.
