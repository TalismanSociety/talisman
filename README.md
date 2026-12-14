# Talisman Wallet

<img src="talisman.svg" alt="Talisman" width="15%" align="right" />

[![website-link](https://img.shields.io/website?label=talisman.xyz&style=flat-square&up_message=online&url=https%3A%2F%2Ftalisman.xyz)](https://talisman.xyz)
[![discord-link](https://img.shields.io/discord/858891448271634473?logo=discord&logoColor=white&style=flat-square)](https://discord.gg/talisman)
[![chrome-users-count](https://img.shields.io/chrome-web-store/users/fijngjgcjhjmmpcmkeiomlglpeiijkld?logo=google-chrome&logoColor=white&style=flat-square)](https://chromewebstore.google.com/detail/talisman-ethereum-and-pol/fijngjgcjhjmmpcmkeiomlglpeiijkld)  
[![chrome-web-store-link](https://img.shields.io/chrome-web-store/v/fijngjgcjhjmmpcmkeiomlglpeiijkld?logo=google-chrome&logoColor=white&style=flat-square)](https://chromewebstore.google.com/detail/talisman-ethereum-and-pol/fijngjgcjhjmmpcmkeiomlglpeiijkld)
[![firefox-addon-link](https://img.shields.io/amo/v/talisman-wallet-extension?logo=firefox&logoColor=white&style=flat-square)](https://addons.mozilla.org/en-US/firefox/addon/talisman-wallet-extension)

**Multi-Chain Made Easy** with Talisman Wallet.  
An ultra-secure Ethereum, Polkadot and Solana wallet for both beginners and pros.

## What's inside?

This repo contains the source code for Talisman Wallet.  
If you want to use Talisman, you can [install it for your browser by following this link](https://talisman.xyz/download).

If you would like to build Talisman from source, please continue reading:

## System requirements

If you haven't already, you will first need to install **[Node.js](https://nodejs.org/en/download)** on your system.  
This repo uses **[corepack](https://github.com/nodejs/corepack)** and **[pnpm](https://pnpm.io)** to manage dependencies.  
Corepack is [distributed by default with all recent Node.js versions](https://nodejs.org/api/corepack.html).

**Pnpm** is a fast, _disk space efficient_ javascript package manager.  
**Corepack** lets you use **pnpm** without having to install a specific version of it.

Once you have installed **Node.js**, run `corepack enable` to turn it on, then follow the [Getting started](#getting-started-wallet-extension-development) instructions to continue.

## Getting started (wallet extension development)

1. Install **Node.js** and enable **corepack**, as per the [System Requirements](#system-requirements) section.

1. Clone the repo.

   `git clone git@github.com:TalismanSociety/talisman.git`

1. Change to the repo directory.

   `cd talisman`

1. Install nodejs

   `nvm install`

1. Install dependencies.

   `pnpm install`

1. Start the dev server (uses WXT/Vite for fast rebuilds and HMR).

   `pnpm dev:extension`

   This opens Chrome with the extension loaded, in a persistent profile (`~/.talisman-dev/chrome-data`).
   With `NOBROWSER=1 pnpm dev:extension`, no browser opens: load `apps/extension/dist/chrome-mv3-dev` yourself with `Load unpacked` in `chrome://extensions` (turn on `Developer mode` first).

1. Change some code! The extension will hot-reload automatically.

### Firefox Development

To develop for Firefox instead:

```bash
pnpm dev:extension:firefox
```

Then load the extension from `apps/extension/dist/firefox-mv3-dev` in Firefox's `about:debugging` page. The dev build needs Firefox 147 or later, because it loads its scripts from the local dev server.

## Apps and packages

- `apps/extension`: the non-custodial Talisman Wallet browser extension (built with [WXT](https://wxt.dev/)/Vite). See [ARCHITECTURE.md](apps/extension/ARCHITECTURE.md).
- `apps/balances-bench`: benchmark harness for `@talismn/balances`
- `packages/*`: the `@talismn/*` libraries used by the extension, published to npm. Each has a README.
- `config/tsconfig`: shared `tsconfig.json`s used throughout the monorepo

AI agents: start with [AGENTS.md](AGENTS.md).

All our apps and packages are 100% [TypeScript](https://www.typescriptlang.org/).

## Writing and running tests

- Testing is carried out with [Vitest](https://vitest.dev/).
- Put tests in `*.test.ts(x)` or `*.spec.ts(x)` files, next to the code or in a `__tests__` folder.
- Follow the pattern in `apps/extension/src/core/handlers/Extension.spec.ts` or `apps/extension/src/core/domains/signing/__tests__/requestsStore.spec.ts`
- Run unit tests with `pnpm test`, or `pnpm test <path>` for one file.
- End-to-end tests use [Playwright](https://playwright.dev/) (`playwright/`). Build the extension, start the local EVM devnet with `pnpm devnet:up`, then run `pnpm test:e2e`.
- E2E tests load `apps/extension/dist/chrome-mv3`, else `chrome-mv3-dev`, and warn when the other build is newer. Set `E2E_EXTENSION_PATH=<build dir>` to choose the build.
- E2E tests read `apps/extension/.env`. Add the `E2E_GANDALF_INSTALL_ID` and `E2E_GANDALF_PRIVATE_KEY` lines that `pnpm chore:register-gandalf-e2e` prints, else the tests are slow and flaky. Some tests need internet (MetaMask test dapp).
- Visual regression snapshots are `*-chromium-linux.png`. Update them with the `Update Visual Regression Snapshots` workflow (`.github/workflows/update-snapshots.yml`), not on macOS: run it from the branch to update, e.g. `gh workflow run update-snapshots.yml --ref <branch>`. CI runs them, but they cannot fail the build. To skip them locally, add `--grep-invert "Visual Regression"`.
- HTTP API health checks live in a separate repository, [TalismanSociety/api-tests](https://github.com/TalismanSociety/api-tests).

## Code quality

We use [Biome](https://biomejs.dev/) for linting and formatting across the monorepo.

- **Format code**: `pnpm format`
- **Lint and format check**: `pnpm check` (`pnpm check:fix` applies fixes). `pnpm check` does not fail on warnings, but CI and the pre-commit hook do. To check your changes as CI does, run `pnpm biome check --error-on-warnings --changed --since=origin/dev --no-errors-on-unmatched`.
- **Pre-commit hook**: runs `biome check --staged --error-on-warnings` on the staged files. It only checks: it does not change or stage files. Run `pnpm check:fix`, then stage the fixes.

If you're using VS Code, install the [Biome extension](https://marketplace.visualstudio.com/items?itemName=biomejs.biome) for automatic formatting on save.

## i18n (wallet extension development)

We use i18next in the wallet to make it available in a bunch of languages.

When building UI features, please follow the following spec to ensure they're translatable:

1. Import the `useTranslation` hook into your React components:

   ```tsx
   import { useTranslation } from "react-i18next";
   ```

1. Use the hook in your component to get access to the `t` function:

   ```tsx
   const { t } = useTranslation();
   ```

1. Wrap any user-visible language in your component with the `t` function:

   ```tsx
   return (
     <div className="flex flex-col items-start">
       <div className="text-base">{t("Account Assets")}</div>
       <div className="text-sm">
         {t("Account has {{assetCount}} assets", { assetCount: assets.length })}
       </div>
     </div>
   );
   ```

1. If you want to include any react components in your translation, you will need to use the `Trans` component:

   ```tsx
   import { useTranslation, Trans } from "react-i18next"

   const { t } = useTranslation()
   return (
     <Trans
       {/* DO NOT FORGET THIS `t` PROP! */}
       t={t}
       defaults="Your <Highlight>{{name}} <Tooltip /></Highlight> address"
       values={{ name: chain.name }}
       components={{
         Highlight: <span className="text-body" />,
         Tooltip: (
           <Tooltip>
             <TooltipTrigger>
               <InfoIcon className="hover:text-body inline align-middle text-xs" />
             </TooltipTrigger>
             <TooltipContent>
               {t(
                 "Only use this address for receiving assets on the {{name}} network.",
                 {
                   name: chain.name,
                 }
               )}
             </TooltipContent>
           </Tooltip>
         ),
       }}
   )
   ```

1. Update `common.json` for English and every other language listed in [languages.json](apps/extension/public/locales/languages.json) in the same PR as the copy. The wallet bundles these files directly. Keep placeholders, links and component tags intact. Use the plural forms for each language, for example `_pluralSeparator_few` for Russian. Check for remaining callers before removing an old key.

1. Run `pnpm check:translations` to list missing translations and check changes since your branch diverged from `origin/dev`. Set `TRANSLATIONS_BASE` to compare with another Git revision. Review the meaning in every language. Aim for a similar display width to English and [check noticeably longer or shorter labels on screen](.claude/skills/verify/SKILL.md#new-or-changed-wallet-text).

### Scripts

- `chore:update-translations` extracts English strings to `apps/extension/.i18next-parser/locales/` for reference. It leaves the bundled translations untouched.

#### Development

- `dev` : starts the extension dev server (alias for `dev:extension`)
- `dev:extension` : starts WXT dev server with hot module replacement for Chrome
- `dev:extension:firefox` : starts WXT dev server for Firefox

#### Production Builds

- `build:extension` : builds the extension for Chrome (outputs to `dist/chrome-mv3`)
- `build:extension:firefox` : builds the extension for Firefox (outputs to `dist/firefox-mv3`)
- `build:extension:prod` : production Chrome build, with source map upload to PostHog
- `build:extension:prod:firefox` : production Firefox build via Docker (reproducible)
- `build:extension:canary` : canary Chrome build for internal testing
- `build:extension:canary:firefox` : canary Firefox build for internal testing

### Firefox Production Builds

Firefox production builds use a **two-pass Docker build** to ensure reproducibility:

1. **Pass 1**: Build from repo → generates `sources.zip`
2. **Pass 2**: Rebuild from `sources.zip` → produces final deliverables

This guarantees that the shipped extension is built from the exact sources that are shipped, which is what Firefox Add-on reviewers will do. The build produces byte-identical output with matching SHA-256 checksums.

```bash
# Build Firefox production extension (requires Docker with network access)
pnpm build:extension:prod:firefox

# Verify the build is reproducible
./scripts/verify-reproducible-build.sh
```

See [FIREFOX_SOURCE_CODE_REVIEW.md](FIREFOX_SOURCE_CODE_REVIEW.md) for reviewer instructions.

### Update packages

```bash
# Make changes, and then run:
pnpm changeset
# Select the packages which have been modified and write a commit message
```

## Security disclosures

If you find a security issue or exploit, please email us at **security@talisman.xyz**. Please _DO NOT_ create an issue or PR in this repo for security issues.

## License

The source code in this repository is licensed under the [Talisman License](LICENSE), a source-available license which permits use, copying, and modification for non-commercial purposes only. Commercial use requires a separate license from the [Paraverse Foundation](https://talisman.xyz).

Exceptions: [`packages/orb`](packages/orb) and [`packages/substrate-vrf`](packages/substrate-vrf) are licensed under MIT (see the LICENSE file in each package).

This license applies to this repository only; other repositories in the [TalismanSociety](https://github.com/TalismanSociety) organization are licensed under their own terms.

By contributing to this repository, you agree to the contribution terms set out in the [Contribution Guidelines](CONTRIBUTING.md).
