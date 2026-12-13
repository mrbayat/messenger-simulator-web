# messenger-simulator-web

شبیه‌ساز بار برای کلاینت وب پیام‌رسان E2EE. به‌جای بازنویسی پروتکل، **خود کلاینت وب واقعی** را در Chromium بدون UI (با Playwright) به تعداد دلخواه بالا می‌آورد؛ هر کاربر شبیه‌سازی‌شده کلیدهای خودش را دارد و پیام را واقعاً رمز و ارسال می‌کند.

```
provision  → یک بار: لاگین QR هر کاربر و ذخیرهٔ وضعیت مرورگر (کلیدها)
start      → اجرای بار: N کاربر آنلاین می‌شوند و به TARGET پیام می‌دهند
analyze    → تطبیق با لاگ گیرنده: تأخیر end-to-end، پیام گم‌شده و تکراری
```

## نصب

```bash
npm install
```

```bash
npx playwright install --with-deps chromium
```

## تنظیم

### ۱. `app.config.json`

از روی `app.config.example.json` بسازید. این فایل کلاینت وب را توصیف می‌کند:

| کلید | توضیح |
|------|-------|
| `baseUrl` | آدرس کلاینت وب |
| `chatUrlTemplate` | اگر چت با URL مستقیم باز می‌شود (مثلاً `/chat/{target}`)؛ وگرنه `null` و از جست‌وجو استفاده می‌شود |
| `qr.requestUrlPattern` | بخشی از URL درخواست QR که وب می‌فرستد (پیش‌فرض `/api/auth/v1/qr/request`) |
| `selectors.loggedIn` | عنصری که فقط بعد از لاگین دیده می‌شود |
| `selectors.searchInput` / `searchResult` | جست‌وجوی مخاطب؛ `{target}` با مقدار `TARGET` پر می‌شود |
| `selectors.composer` | ورودی متن پیام |
| `selectors.sendButton` | دکمهٔ ارسال؛ اگر `null` باشد Enter زده می‌شود |
| `selectors.sentMessage` | حباب پیام خروجی؛ `{text}` با متن پیام پر می‌شود |
| `selectors.ackedMessage` | (اختیاری) همان حباب وقتی تیک «ارسال شد» گرفته |

selectorهای فایل نمونه فرضی‌اند و باید با DOM واقعی کلاینت وب جایگزین شوند.

### ۲. `hooks/approve-qr.js`

از روی `hooks/approve-qr.example.js` بسازید. این تابع نقش اندروید primary را بازی می‌کند: برای کاربر شمارهٔ `userIndex` لاگین موبایل را شبیه‌سازی و QR را تأیید می‌کند. پاسخ درخواست QR وب در `qrResponse.body` به آن داده می‌شود.

## اجرا

```bash
USER_COUNT=200 npm run provision
```

```bash
USER_COUNT=200 TARGET="نام یا شمارهٔ گیرنده" MESSAGES=20 INTERVAL_MS=5000 RAMP_SECONDS=120 npm start
```

خروجی در `results/<runId>/` نوشته می‌شود: `messages.jsonl` (هر پیام یک خط) و `summary.json`.

| متغیر | پیش‌فرض | توضیح |
|-------|---------|-------|
| `USER_START` / `USER_COUNT` | `0` / `10` | بازهٔ کاربران این ماشین (برای تقسیم بین چند ماشین) |
| `TARGET` | – | گیرندهٔ پیام‌ها |
| `MESSAGES` | `10` | تعداد پیام هر کاربر |
| `INTERVAL_MS` | `5000` | فاصلهٔ پیام‌های هر کاربر |
| `RAMP_SECONDS` | `60` | مدت آنلاین شدن تدریجی کاربران |
| `BURST` | – | با `1` پیام اول همهٔ کاربران هم‌زمان ارسال می‌شود |
| `STATE_MODE` | `profile` | `profile` یا `storage` (پایین را ببینید) |
| `USERS_PER_BROWSER` | `25` | فقط در حالت `storage` |
| `PROVISION_CONCURRENCY` | `5` | تعداد لاگین هم‌زمان در provision |
| `TIMEOUT_MS` | `30000` | مهلت هر مرحله |
| `FORCE` | – | با `1` کاربران provision‌شده دوباره ساخته می‌شوند |
| `HEADFUL` | – | با `1` مرورگرها دیده می‌شوند (برای دیباگ selectorها) |
| `IGNORE_HTTPS_ERRORS` | – | با `1` برای گواهی self-signed |
| `BASE_URL`, `APP_CONFIG`, `APPROVE_HOOK`, `STATE_DIR`, `RESULTS_DIR`, `RUN_ID` | | بازنویسی مسیرها و آدرس |

### حالت ذخیرهٔ وضعیت

- **`profile`** (پیش‌فرض): برای هر کاربر یک پروفایل Chromium جدا. همه‌چیز از جمله `CryptoKey`های non-extractable حفظ می‌شود، ولی هر کاربر یک پروسهٔ مرورگر کامل است و RAM بیشتری می‌خواهد.
- **`storage`**: برای هر کاربر یک فایل JSON (cookie، localStorage، IndexedDB) و چند کاربر در یک مرورگر. سبک‌تر است، ولی فقط وقتی کار می‌کند که کلیدهای کلاینت در IndexedDB قابل serialize باشند. اگر بعد از provision کاربر در `npm start` لاگین نبود، از `profile` استفاده کنید.

مصرف واقعی RAM و CPU به ازای هر کاربر به کلاینت وب بستگی دارد؛ اول با ۱۰ تا ۲۰ کاربر اندازه بگیرید و بعد تعداد ماشین‌ها را حساب کنید.

### چند ماشین

پوشهٔ وضعیت روی همان ماشینی ساخته می‌شود که provision اجرا شده، پس روی هر ماشین بازهٔ خودش را provision و اجرا کنید:

```bash
USER_START=0 USER_COUNT=50 npm run provision
```

```bash
USER_START=50 USER_COUNT=50 npm run provision
```

برای `npm start` روی همهٔ ماشین‌ها یک `RUN_ID` مشترک بدهید.

## اندازه‌گیری سمت گیرنده

متن هر پیام این شکل را دارد: `LT|<runId>|<user>|<seq>|<sentAtEpochMs>`. بیلد دیباگ اندروید باید متن هر پیام را بعد از decrypt لاگ کند. سپس:

```bash
adb logcat -v epoch > receiver.log
```

```bash
npm run analyze -- results/<runId>/messages.jsonl receiver.log
```

خروجی: تعداد دریافت‌شده، گم‌شده، تکراری و صدک‌های تأخیر end-to-end. ساعت گوشی و ماشین‌های بار باید هماهنگ باشد؛ اختلاف را با `OFFSET_MS` اصلاح کنید.

## معنی متریک‌ها در `summary.json`

- `connect.onlineMs`: از باز شدن صفحه تا لاگین بودن کلاینت.
- `messages.uiEchoMs`: از ارسال تا نمایش پیام به‌عنوان خروجی (رمزنگاری سمت کلاینت).
- `messages.ackMs`: از ارسال تا تیک «ارسال شد» (فقط با `ackedMessage`).
- `transport.wsClosedDuringRun`: WebSocketهایی که حین تست بسته شدند (قطعی یا reconnect).
- `transport.httpErrors`: پاسخ‌های 429 و 5xx به تفکیک مسیر. 429 یعنی به rate limit gateway خورده‌اید.

## نکته‌های تست

- **Rate limit gateway**: محدودیت‌های APISIX به ازای کاربر است، ولی محدودیت‌های مبتنی بر IP (مثل OTP در provision) با تعداد زیاد کاربر از یک IP فعال می‌شوند.
- **One-time prekey**: هر فرستندهٔ جدید یک prekey از گیرنده مصرف می‌کند؛ با ۲۰۰ فرستنده تمام شدن و آپلود مجدد prekeyها را زیر نظر بگیرید.
- **فقط محیط غیر production**، با کاربران تستی.

## تست خود شبیه‌ساز

```bash
npm run smoke
```

شبیه‌ساز را در هر دو حالت روی یک اپ ساختگی (`test/mock-app.js`) اجرا می‌کند و بررسی می‌کند هیچ پیامی گم نشده باشد. این تست ربطی به پیام‌رسان واقعی ندارد.
