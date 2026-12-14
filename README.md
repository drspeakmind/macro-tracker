# Macro tracker

A personal calorie, macro and weight tracker that lives on the iPhone Home Screen and stores everything in a Google Sheet you own. No paid APIs: packaged food is looked up by barcode in [Open Food Facts](https://world.openfoodfacts.org/), and the backend is a Google Apps Script attached to the Sheet.

Phase 1 includes:

- **Today screen:** rings for kcal, protein, carbs and fat showing what's left, a week budget bar, and entries by meal with delete.
- **Add food:** scan a barcode (or type the number), pick a portion (serving, 100 g, whole or half pack, or grams), or type values in by hand. Scanned foods are saved and listed for one-tap re-use.
- **Weight:** log in kg or stones and pounds, with a 7-day average, distance to goal and a 90-day chart.
- **Targets:** 1,790 kcal Monday to Friday and 2,700 kcal Saturday and Sunday (weekly budget 14,350), with 160 g protein every day. Edit them in the Sheet's Settings tab.

## Setup (about 15 minutes, once)

### 1. Create the Sheet and backend

1. Create a new Google Sheet called **Macro tracker**.
2. Open **Extensions > Apps Script**, delete what's there, and paste in everything from [`apps-script/Code.gs`](apps-script/Code.gs). The quickest way to copy it is the [plain-text version](https://raw.githubusercontent.com/drspeakmind/macro-tracker/main/apps-script/Code.gs): Select All, Copy. Save.
3. Back in the Sheet, reload the page. A **Tracker** menu appears. Choose **Tracker > Set up / show passcode** and approve the permission prompt (it only asks for access to this spreadsheet).
4. Copy the **passcode** it shows.
5. In Apps Script, click **Deploy > New deployment**, choose type **Web app**, set *Execute as* **Me** and *Who has access* **Anyone**, then **Deploy**. Copy the **Web app URL** (it ends in `/exec`).

"Anyone" means the URL is reachable without a Google sign-in. Every request still needs your passcode, and the script can only touch this one Sheet.

### 2. Host the app

The `app/` folder is a static site. Publish it with GitHub Pages: in the repo, go to **Settings > Pages**, choose **Deploy from a branch**, branch `main`, folder `/ (root)`. The app is then at `https://<your-username>.github.io/macro-tracker/app/`.

GitHub Pages on a private repo needs a paid GitHub plan. On a free plan, either make the repo public (the code has no personal data, URL or passcode in it) or host `app/` on another free static host such as Cloudflare Pages.

### 3. Install on your iPhone

1. Open the app's URL in **Safari**.
2. Tap **Share > Add to Home Screen**.
3. Open **Macros** from the Home Screen, go to **Settings**, paste the Web app URL and passcode, and tap **Save and test**. You should see "Connected to your Sheet".
4. The first time you tap **Scan barcode**, allow camera access.

## Updating the backend

After changing `Code.gs`, use **Deploy > Manage deployments > Edit > Version: New version > Deploy**, so the URL stays the same.

## Tests

```
npm install
npx playwright install chromium
npm test
```

`tests/backend.test.js` runs `Code.gs` against fake Apps Script services. `tests/ui.test.js` drives the app in headless Chromium against that fake backend and a stubbed Open Food Facts.

## Claude app Shortcuts (Phase 2)

[`docs/shortcuts.md`](docs/shortcuts.md) shows how to build three Shortcuts. Each uses the Claude app you already have, so you don't need an API key:

- **Log food:** type or say what you ate. Claude works out the macros and the Shortcut logs them.
- **Snap meal:** take a photo of a plate and get an estimate with a range. If the Shortcut can't send the photo, use the Claude app and then **+ > Paste from Claude** in the tracker.
- **How am I doing?:** a short update from Claude on today and the week, with a suggestion for what to eat next.

The guide also covers optional 8 PM and morning reminder automations.

In the app you can also:

- tap an entry to edit it
- tap ↻ to log the same food again today
- see your logging and protein streaks under the week budget

## Coming next

- **Phase 3:** a weekly review, a history calendar and a weight chart range picker.

See the plan doc for details.

Barcode scanning uses [ZXing for JS](https://github.com/zxing-js/browser) (MIT), vendored in `app/vendor/`.
