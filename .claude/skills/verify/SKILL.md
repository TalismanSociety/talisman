---
name: verify
description: Drive the Talisman wallet extension in the dev Chrome (CDP 9223), or in a git worktree's own browser, the way a user does and capture proof. Use to verify a UI or background change, reproduce a bug in the running wallet, test a dapp request (connect, sign, send), test a swap, test a Ledger account on the Speculos emulator, or run manual QA before a PR.
---

# Verify the Talisman extension

The user surface is the browser extension: the dashboard (`dashboard.html`), the popup (`popup.html`), and the dapp providers it injects into web pages. Every `packages/*` library reaches users through it, so verify package changes here too.

The host dev build has one instance per machine: the dev server has a fixed port (8254), the dev Chrome has a fixed CDP port (9223) and a fixed profile (`~/.talisman-dev/chrome-data`). Drive the instance that is running, or start the only one. A second instance collides with the first.

`AGENTS.md` → "Dev build" and "Verify in the browser" is the base reference. This skill adds the run discipline, the helpers, and the feature map in [`features/README.md`](features/README.md).

## 1. Launch

Run every command from the repo root.

Set the run folder first. The steps below write to it, and it does not last between agent tool calls either: keep the path and set `RUN` again in each call.

```sh
RUN=.tmp/verify/$(date +%Y%m%d-%H%M%S)-<feature>
mkdir -p "$RUN"
```

Each checkout drives the browser that serves its own build. The helpers find its CDP port in this order: `VERIFY_CDP_PORT`, then the port in `.tmp/verify/cdp-port`, then 9223 in the main checkout. In a worktree they exit with an error when they find no port or find 9223, because 9223 is the main checkout's browser. A shell variable does not last from one agent tool call to the next, so a worktree keeps its port in the file.

### In the main checkout

The main checkout drives the host dev Chrome on CDP 9223.

1. Run the doctor (step 2). When every line is `PASS`, reuse the instance and write `reused: not started by this run` in `$RUN/notes.md`. Go to step 3.
2. When nothing listens on 8254, start the dev build:

   ```sh
   nohup sh -c 'tail -f /dev/null | pnpm dev' > "$RUN/dev.log" 2>&1 &
   echo $! > "$RUN/dev.pid"; sleep 1; pgrep -P "$(cat "$RUN/dev.pid")" > "$RUN/dev.pids"
   ```

   Ready: `$RUN/dev.log` shows `Opened browser in …`, and `curl -s localhost:9223/json/version` answers. The first extension page after a start takes 10 to 40 seconds to render.
3. When the doctor fails on an instance you did not start, fix it with the matching Gotcha below, then run the doctor again.

Keep commits out of the run: a commit while `pnpm dev` runs changes the build sha, and the background rejects every page (see `AGENTS.md`).

### In a worktree

A worktree must not start `pnpm dev`: the host instance belongs to the main checkout. A worktree drives a browser of its own, which serves the worktree's build on another CDP port. Without such a browser, verify a worktree with unit tests and typecheck.

Some machines have a local Docker runner in the main checkout at `.claude/skills/verify/docker/`. It is kept out of git. It gives each worktree a container with its own dev build, Chromium and dev wallet. Set `runner` again in each tool call:

```sh
runner="$(dirname "$(git rev-parse --path-format=absolute --git-common-dir)")/.claude/skills/verify/docker/worktree.sh"
[ -x "$runner" ] || echo "no Docker runner on this machine: verify with unit tests and typecheck"
```

The helpers run on the host and import `@playwright/test` from the worktree. A new worktree has no `node_modules`: run `pnpm install` in it first, else the doctor fails with `Cannot find package '@playwright/test'`.

1. `"$runner" ls`. When it lists the container of this worktree, the run reuses it: write `reused: not started by this run` in `$RUN/notes.md`.
2. `"$runner" up` starts the container, or reuses it, and returns once the container's own doctor passes.
3. `mkdir -p .tmp/verify && "$runner" port > .tmp/verify/cdp-port`
4. Run the doctor (step 2), then go to step 3.

After each edit, run `"$runner" sync`, then the doctor. A rebuild of the background locks the wallet, and the doctor unlocks it. `sync` restarts the build when HEAD changed, so a commit during the run needs only a `sync`. The doctor compares commits: it does not see an edit that you did not sync.

## 2. Doctor

```sh
.claude/skills/verify/bin/doctor.mjs
```

Read-only apart from one dashboard tab that it opens and closes. It prints one `PASS`/`FAIL` line per check and exits non-zero on any `FAIL`:

- on CDP 9223: port 8254 belongs to `wxt` from this checkout
- CDP answers on the port from step 1
- the extension service worker runs the build of HEAD. The line shows three shas: `built` (the manifest on disk), `running` (the script that the service worker runs) and `HEAD`, then the fix:
  - a build older than HEAD: restart the build (`pnpm dev:kill && pnpm dev`, or `"$runner" sync`).
  - a running script older than the build: Chromium runs a cached background script. Reload the extension in `chrome://extensions`, or restart the browser. A runner container wipes that cache at each start: `"$runner" down`, then `up`.
- the dashboard renders (non-empty `#root`), and prints the dev-server modules that failed to load when it does not
- the wallet is onboarded and unlocked. A locked wallet makes the dashboard tab open the login popup, which stays open.

Run it first, and again whenever a page looks wrong.

## 3. Drive

Pick the feature file in [`features/`](features/README.md). Each recipe lists its preconditions, entry points, handles and end state.

Set up the run:

```sh
.claude/skills/verify/bin/tabs.sh baseline "$RUN"
ab() { .claude/skills/verify/bin/ab "$@"; }
```

`bin/ab` runs agent-browser on the browser from step 1, with session `talisman` on 9223 and `talisman-<port>` on another port. A function does not last between agent tool calls either: when `ab` is not found, define it again or call `bin/ab`.

- **Extension pages:** `ab tab new "chrome-extension://akcdepjilgckjbngkhjghfnmnnkdnmno/dashboard.html#/<route>"`, then `ab wait --text "<text you expect>"` before the first snapshot. Open each page in a new tab: a tab cannot navigate to `chrome-extension://`.
- **Handles**, in order of preference: `ab find testid <id>`, `ab find role button --name "<name>"`, `ab find placeholder "<text>"`, then `@eN` refs from `ab snapshot -i -c`. The `data-testid` values in `playwright/e2e-tests/fixtures.ts` are stable handles.
- **Popups** (connect, sign, send requests from a dapp): `.claude/skills/verify/bin/popup-url.sh` prints the popup URL. Open it with `ab tab new "<url>"` and act there. Approve or reject there completes the request and closes both tabs.
- **Background state:** `.claude/skills/verify/bin/sw-eval.mjs '<async expression>'` evaluates in the service worker and prints JSON. Use it to prove side effects, for example `chrome.storage.local.get("keyring")` for accounts, `chrome.storage.local.get("sitesAuthorized")` for dapp connections.
- **Background restart:** `.claude/skills/verify/bin/sw-restart.mjs` stops the service worker the way Chrome does when it idles, then waits until an open extension page or dapp request starts a new one. It prints the start time of both workers. With no extension page open, nothing restarts it: open one first.
- **Headless UI modals and anything agent-browser cannot see:** a Playwright script in `.tmp/` that imports `cdpPort` from `../.claude/skills/verify/bin/cdp-port.mjs` and calls ``chromium.connectOverCDP(`http://localhost:${cdpPort()}`)`` (example in `AGENTS.md`). `browser.close()` only disconnects.

Signing: sign only with an account the developer declared as a test account (see [`features/README.md`](features/README.md#test-accounts)). Read the signer in the popup before you click Approve or Sign. Runs from several worktrees share these accounts: two sends from one account on one network at the same time take the same nonce, and one fails. The setup funds one sender (`<sub1>`), so send from one run at a time.

### New or changed wallet text

1. Compare the UI and English catalogue with the PR base. For every new or modified English label, check the wording in every language in [languages.json](../../../apps/extension/public/locales/languages.json), including entries with unchanged keys. Use [translate-wallet](../translate-wallet/SKILL.md) for missing or stale translations in the same PR. Keep an existing translation if it still conveys the intended meaning. Run `pnpm check:translations` for missing entries, placeholders, component tags and plurals. It cannot tell whether a translation still means the right thing.
2. Aim for a similar **rendered width** to English in either direction. Prefer natural, accurate wording. Never pad a short label or drop important information to make a long one fit. Compare the text in the same control with the same data, including representative counts and long values. Wait for `document.fonts.ready` and measure the text in pixels using the control's actual typography. For example, measure an unconstrained, single-line copy of the label. Character counts and the width of a fixed-size button can both mislead.
3. For every translation that remains noticeably wider or narrower, switch to that language in **Settings → General → Language** and inspect the affected screen at its narrowest supported width. Check the popup and dashboard wherever the label appears. Look for clipping, overlap, awkward wrapping, excess space, misalignment and displaced controls. If the layout suffers, revise the wording or layout and check again.
4. Save English and outlier screenshots in `$RUN`. Record the labels, languages checked and any unverified screens in `$RUN/notes.md`. Restore the original language.

## 4. Evidence

Everything goes in `$RUN` (under `.tmp/`, gitignored). Cleanup keeps it.

- Screenshots: `ab screenshot "$PWD/$RUN/<nn>-<step>.png"`. Give an absolute path: agent-browser writes a relative path to its own temp folder.
- For each step, capture the user action and the resulting state: the filled form before submit, and the screen after.
- Prove the side effect from a second view: `sw-eval.mjs` output saved as `$RUN/<nn>-<what>.json`, or the same data read in a different page (Settings, Activity).
- A mutation proof includes its undo: remove what the run added, and capture that state too.
- When the change adds or changes analytics (a flow, a `track()` event, a `reportError`), also run [`features/analytics-events.md`](features/analytics-events.md) for its events and save the `trace` output as `$RUN/<nn>-events.json`.
- Write `$RUN/notes.md`: feature id, entry point used, instance reused or started, and each entry point you skipped with the reason. A skipped entry point stays unverified: do not report it as verified through another path.

## 5. Cleanup

```sh
.claude/skills/verify/bin/tabs.sh cleanup "$RUN"   # closes the page targets opened since the baseline
```

`tabs.sh cleanup` acts on the browser that `tabs.sh baseline` recorded in `$RUN/cdp-port`. It also closes a tab that a person opened in that browser during the run.

- Undo the wallet mutations of the run (accounts, connected sites, custom networks) through the UI, as each feature file says.
- If this run started the dev build: `kill $(cat "$RUN/dev.pids") "$(cat "$RUN/dev.pid")"; pnpm dev:kill`. `pnpm dev:kill` alone leaves the `tail` alive.
- If this run started the worktree container: `ab close`, then `"$runner" down`, then `rm .tmp/verify/cdp-port`. The `ab close` ends the agent-browser session of that port, which the next container can get.
- If the instance was reused, leave it running: it belongs to someone else.
- Leave `$RUN` in place and name it in your report.

On the host, `ab close` is not a cleanup step: the browser belongs to `pnpm dev`, not to agent-browser.

## Helpers

All in `.claude/skills/verify/bin/`, run from the repo root. Each finds the CDP port as step 1 says, and exits with an error when it cannot:

| Helper | Invocation | Output |
| --- | --- | --- |
| `doctor.mjs` | `doctor.mjs` | `PASS`/`FAIL` per check, exit 1 on any `FAIL` |
| `sw-eval.mjs` | `sw-eval.mjs 'chrome.storage.local.get(null).then(Object.keys)'` | JSON result of the expression in the service worker |
| `sw-restart.mjs` | `sw-restart.mjs [seconds]` | `{"before":…,"after":…}`, the start times of the stopped and the new service worker; exit 1 when the worker does not stop or nothing restarts it within 20 s by default |
| `page-eval.mjs` | `page-eval.mjs "popup.html?embedded" 'document.body.innerText'` | JSON result of the expression in the first page whose URL contains the text, including the toolbar popup that agent-browser and Playwright do not list |
| `popup-url.sh` | `popup-url.sh [seconds]` | the URL of each open `popup.html#/…` target, waits up to 20 s by default |
| `tabs.sh` | `tabs.sh baseline "$RUN"` / `tabs.sh cleanup "$RUN"` | records, then closes, page targets |
| `ab` | `ab <agent-browser command>` | agent-browser on this checkout's browser |
| `cdp-port.mjs` | `cdp-port.mjs`, or `import { cdpPort }` | the CDP port of this checkout's browser |

## Gotchas

- **Blank page, doctor says "dashboard renders: FAIL" with a 404 on `localhost:8254/src/...?t=…`**: the dev server holds a module graph from before a file rename (a pull or checkout while it ran). `touch` the files that import the missing module; if it stays blank, restart `pnpm dev` (only if you started it) or ask the user.
- **`pnpm dev` exits with `read ECONNRESET` right after `Built extension in`, on Linux**: Chromium could not open a window and quit. `~/.talisman-dev/chrome-data/chrome-err.log` shows `Failed to connect to Wayland display`. The agent shell does not inherit `WAYLAND_DISPLAY` from the desktop session. Start the build with `WAYLAND_DISPLAY=$(ls "$XDG_RUNTIME_DIR" | grep -m1 -x 'wayland-[0-9]*')` exported.
- **Blank page with no 404, or a dapp request with no popup**: the running service worker is from an older build. See `AGENTS.md` → "Dev build" (reload the extension).
- **`wait --text` is case-sensitive**; Playwright `getByText` is not. Copy the text from `ab snapshot` or `ab eval 'document.body.innerText'`.
- **A route change renders async**: after a click that navigates, `ab wait --text` for the new heading before `find`.
- **`agent-browser console` is not tab-scoped**: its buffer holds messages from earlier pages. To attribute a console message, listen with Playwright on the page you opened.
- **Service worker console**: in a Playwright script, find the worker as `sw-eval.mjs` does, then `worker.on("console", (m) => console.log(m.type(), m.text()))` for as long as you need. `context.newCDPSession(worker)` throws "page: expected Page or Frame".
- **Doctor says "wallet is unlocked: FAIL" right after the wallet locked (a fresh `pnpm dev` start, a rebuild, `Lock Wallet`), with `PASSWORD` set**: the autologin in the login popup is still running. Run the doctor again before you act on the hint. A runner container always has `PASSWORD` set.
- **A dev build reloads every web page tab when the service worker starts**: the WXT dev server answers the new worker by reloading the content scripts, and with them each `http(s)` tab. After `sw-restart.mjs`, a dapp tab has lost its `window` state and its pending requests. What a dapp sees across a background restart can only be verified in a production build. Extension pages do not reload.
- **The unlock screen was not seen with `PASSWORD` set**: the autologin fills and submits the password as soon as the login page mounts. On 2026-12-04 in a runner container, which always has `PASSWORD` set, a 50 ms poll saw neither the password field nor its animated background. Verify that screen in a dev build without `PASSWORD`.
- **Unlock**: use the password field only. Quick Unlock opens a native Touch ID prompt on the user's machine.
