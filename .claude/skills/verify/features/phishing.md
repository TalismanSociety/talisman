# Phishing warning

A user opens a site that a phishing list reports. Talisman replaces the tab with a warning page. "Get me out of here" leaves for the Talisman web app, and "I trust this site" goes back to the site and stops warning about it until the browser restarts.

## Sub-features

- `phishing-block-host` redirects a tab whose host is on the Polkadot deny list or the MetaMask blocklist.
- `phishing-block-fuzzy` redirects a lookalike of a MetaMask fuzzylist host, such as `etherscan.net` for `etherscan.io`.
- `phishing-block-path` redirects a path that the MetaMask `blocklistPaths` list names, and the paths under it, but not the rest of its host. From source, not driven: see the gotchas.
- `phishing-leave` sends the tab to `https://app.talisman.xyz`.
- `phishing-trust` adds an exception and loads the site again. The exception is the host, or only the URL when a path entry matched.

## How to get to it (user POV)

- Open a reported site in any tab. The check runs when the page loads, and on every dapp request. The tab moves to `dashboard.html#/phishing-page-detected/<encoded URL>?source=lists`.
- `source=blockaid` instead: a Blockaid site scan flagged the origin, and the page reads "Blockaid has flagged this website as malicious." From source, not driven.

## Driving it with agent-browser

Preconditions:

- The doctor passes. An extension page is open, so that `sw-restart.mjs` can restart the background at the undo.
- `mmpns.pages.dev` is not an exception yet: `.claude/skills/verify/bin/sw-eval.mjs 'chrome.storage.session.get("phishingExceptions")'` prints `{}`, or `hosts` without it.

- **Mark the time.** `.claude/skills/verify/bin/sw-eval.mjs 'Date.now()' > "$RUN/phishing-t0"`. A shell variable does not last until the read below.
- **Open a reported host.** `ab tab new "https://mmpns.pages.dev/"`, `ab wait --text "has been reported as a"`. The host is on the Polkadot list, and serves a harmless Cloudflare "Suspected Phishing" page if a check lets it through. `ab eval 'location.href'` is `$EXT/dashboard.html#/phishing-page-detected/https%3A%2F%2Fmmpns.pages.dev%2F?source=lists`. The page reads "Warning", "https://mmpns.pages.dev has been reported as a malicious site", "This URL has been reported as a known phishing site on a community maintained list.", `Get me out of here` and `I trust this site`. Screenshot.
- **Trust it.** `ab find role button click --name "I trust this site"`. The tab loads `https://mmpns.pages.dev/` and stays there. `.claude/skills/verify/bin/sw-eval.mjs 'chrome.storage.session.get("phishingExceptions")'` lists `mmpns.pages.dev` in `hosts`, after `app.talisman.xyz` and `talisman.xyz`. Save it in `$RUN`.
- **Prove the events.** `.claude/skills/verify/bin/sw-eval.mjs "globalThis.talismanAnalytics.log().then((log) => log.filter((e) => e.capturedAt > $(cat "$RUN/phishing-t0") && /^phishing_site_/.test(e.name)).map((e) => ({ name: e.name, disposition: e.disposition })))"` lists `phishing_site_blocked`, then `phishing_site_trusted`. With usage analytics off, both read `dropped_consent`.
- **A lookalike.** `ab tab new "https://etherscan.net/"`, `ab wait --text "has been reported as a"`. Then `ab find role button click --name "Get me out of here"`: `ab eval 'location.origin'` is `https://app.talisman.xyz`.
- **A site that is not reported.** `ab tab new "https://example.com/"`. After a few seconds, `ab eval 'location.href'` is still `https://example.com/`.
- **Undo.** Remove the host from the exceptions, then restart the background, which keeps the exceptions in memory too:

  ```sh
  .claude/skills/verify/bin/sw-eval.mjs 'chrome.storage.session.get("phishingExceptions").then(({ phishingExceptions: e }) => chrome.storage.session.set({ phishingExceptions: { hosts: e.hosts.filter((h) => h !== "mmpns.pages.dev"), urls: e.urls } }))'
  .claude/skills/verify/bin/sw-restart.mjs
  ```

  A dev build reloads every web page tab when the background starts, so the `mmpns.pages.dev` tab moves to the warning page again: that is the proof. List the targets with `curl -s "localhost:$(.claude/skills/verify/bin/cdp-port.mjs)/json/list"`. Do not clear all of `chrome.storage.session`: it holds the wallet's session.

## Gotchas

- A site that does not load never warns. The check runs in the page, so a host that does not resolve, or a URL that redirects before a document loads, opens no warning page even when it is on a list.
- `ab tab list` keeps the URL a tab opened with, not the warning page it moved to. Read `location.href` in the tab.
- An exception lives in `chrome.storage.session` and in the background's memory. It lasts across a background restart and ends when the browser restarts.
- The lists come from MetaMask and Polkadot, are cached in the `blobs` table of the `Talisman` IndexedDB, and refresh every 5 minutes. A host can leave a list: when `mmpns.pages.dev` no longer warns, pick another host from the lists.
- From source, not driven: a path entry. On 2026-12-03 the only `blocklistPaths` entry that loads as a page was a live scam page, and the other entries were on `sites.google.com`, which redirects to a Google login first. The unit tests in `core/domains/app/protector/` cover path matching.
