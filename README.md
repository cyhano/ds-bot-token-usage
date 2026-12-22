# DS-Bot Token Usage for DeepSeek Harness

Extracts the Token usage ledger and Usage page from [DS-Bot](https://github.com/Fei-Craft/DS-Bot) into a standalone DSH Web plugin. It does not load or depend on DS Bot.

## Features

- Sidebar entry **Token usage** (token 用量) that opens a full-width dashboard in the main column.
- Hourly token ledger rebuilt from DSH Session logs, persisted at `$DSH_HOME/token-usage/usage.sqlite`.
- Live metering of model calls that never reach a Session log (session titles, compaction, handoff, other auxiliary calls).
- Time ranges 1 day (today, hour by hour in the browser's time zone, compared with the same elapsed hours yesterday), 7 days, 30 days, 12 weeks, 12 months and custom date spans.
- Stacked token trend grouped by session or by model, cache hit rate, output tokens, call count and period-over-period delta.
- Overview ranks models; the token trend stacks by model, and clicking a legend entry or model row opens a drilldown (share ring, token-kind split, usage purpose and yearly activity heatmap). A model drilldown lists the sessions that used it.
- Session color legend; model color editor saved in the browser's localStorage.
- Clicking a session or model opens a drilldown with a share ring, token-kind breakdown, usage purpose list and activity heatmap, with a back button to all usage.
- Keyboard and screen-reader access: chart bars are focusable with full token breakdown labels, and the heatmap exposes a visually hidden daily table.
- Simplified Chinese and English UI following DSH locale and light/dark theme tokens.

## Data model

Each billed model call is one row keyed by Session, provider, model, usage kind and quarter-hour slot. Token counts are `input`, `cacheRead`, `cacheWrite`, `output` and `calls`. Cache writes are displayed as input, matching DS-Bot. Usage attributed to a Session shows that Session's title (or a short id when untitled). Auxiliary calls that belong to no Session appear under **Other**.

The ledger is derived from Session logs. Deleting the database is safe: the next scan rebuilds it from DSH's Session logs; only metered live calls made before the delete are lost.

## Configuration

Plugin row `ds-bot-token-usage` accepts the following optional keys under `config`:

| Key | Default | Meaning |
| --- | --- | --- |
| `usageViewWaitMs` | `2000` | How long a view request waits for an in-flight scan before answering with current data. |
| `usageRescanAfterMs` | `5000` | Minimum interval between scans triggered by view requests. |
| `usageScanParallel` | CPU-based, 4 to 8 | Concurrent Session reads during a scan. |
| `usageScanTimeoutMs` | `180000` | Budget for one scan. |
| `usageScanSliceMs` | `12` | Event-loop slice before yielding between Session reads. |

The plugin reads these keys from its row config and does not declare a schema, so omit them unless tuning a specific machine.

## HTTP surface

`GET api/token-usage/view?timeZone=<IANA zone>` returns the aggregated view as JSON. The route is registered on DSH's `webServer`, so it inherits DSH authentication and admits only the owner principal. It reads no credentials and sends no data anywhere else.

## Install

Build the browser bundle (the committed `client.js` is already up to date), then install the package from a clone of this repository:

```sh
git clone https://github.com/cyhano/ds-bot-token-usage.git
cd ds-bot-token-usage
npm install
npm run build
```

Add the directory in **Plugins → Add plugin**, or install it with the DSH plugin manager (`install_bundle` with the absolute directory path). The bundle row is named `ds-bot-token-usage`.

## Development

```sh
npm run typecheck
npm run lint
npm run build:check
npm test
```

`client.js` is generated from `src/client` by `scripts/build-client.mjs` and is committed so linked installs need no build step.

## Attribution

Derived from DS Bot (Apache-2.0). See [NOTICE](NOTICE) and [LICENSE](LICENSE).

## Verification

- `npm run check`: TypeScript checkJs over host modules, ESLint, bundle freshness, 23 node:test cases (folding, SQLite ledger slots and migrations, incremental scanning and sealing, fork title clearing, live auxiliary metering, view aggregation, HTTP route, dictionary parity and purpose labels).
- Running DSH instance (`http://127.0.0.1:3080`): installed as a linked profile bundle and exercised in a real browser across Chinese/English, light/dark, 1440/1024/390 px, time ranges, custom span, hover tooltips, model color editor, and session/model drilldowns with no console errors.
- Cross-check: the SQLite `calls` table matched an independent fold of the recent Session logs up to each Session's synced watermark.
