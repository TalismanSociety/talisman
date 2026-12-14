# Phishing warning

A user opens a site that a phishing list reports. Talisman replaces the tab with a warning page. "Get me out of here" leaves for `https://talisman.xyz`. "I trust this site" swaps the card to "Trust this site?": "Continue to site" with "Just this session" goes back to the site and stops warning about it until the browser restarts, and with "Always trust this site" it also keeps the exception across browser restarts, until the user removes it in Settings → Security and Privacy → Trusted sites.

## Sub-features

- `phishing-block-host` redirects a tab whose host is on the Polkadot deny list or the MetaMask blocklist.
- `phishing-block-fuzzy` redirects a lookalike of a MetaMask fuzzylist host, such as `etherscan.net` for `etherscan.io`.
- `phishing-block-path` redirects a path that the MetaMask `blocklistPaths` list names, and the paths under it, but not the rest of its host. From source, not driven: see the gotchas.
- `phishing-leave` sends the tab to `https://talisman.xyz`, from "Get me out of here" or the close button.
- `phishing-trust` adds an exception and loads the site again. The exception is the host, or only the URL when a path entry matched: the choice then reads "Trust this page?" and the headline shows that URL.
- `phishing-remember` keeps the exception in `chrome.storage.local` (`phishingExceptions`) instead of session storage, so it survives a browser restart.
- `trusted-sites` lists the remembered exceptions at `#/settings/security-privacy-settings/trusted-sites`, with a search field and a remove button per entry. Removing one drops the session exception too, so the site warns again at once.

## How to get to it (user POV)

- Open a reported site in any tab. The check runs when the page loads, and on every dapp request. The tab moves to `dashboard.html#/phishing-page-detected/<encoded URL>?source=lists`.
- `source=blockaid` instead: a Blockaid site scan flagged the origin, and the page reads "Blockaid has flagged this website as malicious." From source, not driven.

## Driving it with agent-browser

Preconditions:

- The doctor passes. An extension page is open, so that `sw-restart.mjs` can restart the background at the undo.
- `mmpns.pages.dev` is not an exception yet: `.claude/skills/verify/bin/sw-eval.mjs 'Promise.all([chrome.storage.session.get("phishingExceptions"), chrome.storage.local.get("phishingExceptions")])'` prints `{}` or `hosts` without it, for both.

- **Mark the time.** `.claude/skills/verify/bin/sw-eval.mjs 'Date.now()' > "$RUN/phishing-t0"`. A shell variable does not last until the read below.
- **Open a reported host.** `ab tab new "https://mmpns.pages.dev/"`, `ab wait --text "has been reported as a"`. The host is on the Polkadot list, and serves a harmless Cloudflare "Suspected Phishing" page if a check lets it through. `ab eval 'location.href'` is `$EXT/dashboard.html#/phishing-page-detected/https%3A%2F%2Fmmpns.pages.dev%2F?source=lists`. The page reads "Warning", "https://mmpns.pages.dev has been reported as a malicious site", "This URL has been reported as a known phishing site on a community maintained list.", `Get me out of here` and `I trust this site`. Screenshot.
- **Trust it, remembered.** `ab find role button click --name "I trust this site"`, `ab wait --text "Trust this site?"`: the card swaps to the choice at the same height. Screenshot, then `ab find role radio click --name "Always trust this site"` and `ab find role button click --name "Continue to site"`. The tab loads `https://mmpns.pages.dev/` and stays there. The `Promise.all` read from the preconditions lists `mmpns.pages.dev` in `hosts` in local storage only. Save it in `$RUN`. With "Just this session", the default, only session storage lists it. Back or Escape returns to the warning without saving.
- **Survive a browser restart.** Clear the session exceptions and restart the background: `.claude/skills/verify/bin/sw-eval.mjs 'chrome.storage.session.remove("phishingExceptions")'`, then `.claude/skills/verify/bin/sw-restart.mjs`. `ab tab new "https://mmpns.pages.dev/"`: after a few seconds `ab eval 'location.href'` is still `https://mmpns.pages.dev/`.
- **Trusted sites.** `ab tab new "chrome-extension://akcdepjilgckjbngkhjghfnmnnkdnmno/dashboard.html#/settings/security-privacy-settings/trusted-sites"`, `ab wait --text "mmpns.pages.dev"`. Type a word that matches nothing in `ab find placeholder "Search sites"`: the page reads "No sites match your search.". Clear it, then `ab find role button click --name "Remove mmpns.pages.dev"`: a "Remove trusted site" dialog asks first, and Cancel keeps the site. Open it again and `ab find role button click --name "Remove" --exact`: the page reads "No trusted sites yet." and both storage areas list no `mmpns.pages.dev`. With several sites listed, "Remove all" under the search field asks the same way and empties the list. Confirm it only when every listed site is one the run added: it also removes the sites a person trusted. Otherwise click `Cancel`. From source: while its dialog is open, the page has two `Remove all` buttons, so click the dialog's by its ref. `ab tab new "https://mmpns.pages.dev/"` moves to the warning page again. Screenshot each state.
- **Prove the events.** `.claude/skills/verify/bin/sw-eval.mjs "globalThis.talismanAnalytics.log().then((log) => log.filter((e) => e.capturedAt > $(cat "$RUN/phishing-t0") && /^phishing_sites?_/.test(e.name)).map((e) => ({ name: e.name, disposition: e.disposition })))"` lists `phishing_site_blocked`, `phishing_site_trusted`, then `phishing_site_untrusted` after a removal. With usage analytics off, all of them read `dropped_consent`.
- **A lookalike.** `ab tab new "https://etherscan.net/"`, `ab wait --text "has been reported as a"`. Then `ab find role button click --name "Get me out of here"`: `ab eval 'location.origin'` is `https://talisman.xyz`.
- **A site that is not reported.** `ab tab new "https://example.com/"`. After a few seconds, `ab eval 'location.href'` is still `https://example.com/`.
- **Undo.** Remove `mmpns.pages.dev` in Trusted sites, as above. It clears both storage areas and the background's memory. Do not clear all of `chrome.storage.session`: it holds the wallet's session.

## Gotchas

- A site that does not load never warns. The check runs in the page, so a host that does not resolve, or a URL that redirects before a document loads, opens no warning page even when it is on a list.
- `ab tab list` keeps the URL a tab opened with, not the warning page it moved to. Read `location.href` in the tab.
- An exception lives in the background's memory and in `chrome.storage.session`, or in `chrome.storage.local` when it is remembered. A session exception lasts across a background restart and ends when the browser restarts. A remembered one ends only when it is removed in Trusted sites.
- The lists come from MetaMask and Polkadot, are cached in the `blobs` table of the `Talisman` IndexedDB, and refresh every 5 minutes. A host can leave a list: when `mmpns.pages.dev` no longer warns, pick another host from the lists.
- From source, not driven: a path entry. On 2026-12-03 the only `blocklistPaths` entry that loads as a page was a live scam page, and the other entries were on `sites.google.com`, which redirects to a Google login first. The unit tests in `core/domains/app/protector/` cover path matching.
