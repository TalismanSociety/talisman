---
name: translate-wallet
description: Translate new or changed Talisman extension text in context across all supported languages, including labels, plural forms and rich text.
---

# Translate wallet text

Group related changes by screen or flow. Compare the UI and English catalogue with the PR base, including changed defaults under existing keys. Check where else each key appears.

## Brief the translator

For each group, delegate the translations to one Opus or Sol subagent at **medium** effort. Give it the relevant source locations and ask it to inspect the callers. Include the following in the brief.

- Previous and new English text, what changed and why, and the languages in [languages.json](../../../apps/extension/public/locales/languages.json).
- The screen, the user's goal, what the control does, nearby labels and the terms used elsewhere in this flow. Include a screenshot when useful.
- Example values for placeholders, plural counts, links and component tags. Describe space constraints such as a single-line popup button.

For example, “Stake” on the Bittensor subnet review screen starts a staking transaction. It sits below the estimated fees and pairs with “Unstake”. A translation for an amount already staked would convey the wrong meaning. Check shared uses in menus and other staking flows before choosing wording specific to one token.

Ask for a translation of each new label in every other supported language and a review of each changed label in all of them. Aim for natural, concise wording close to the English display width. Preserve meaning first. Request proposed wording by language, flagging any existing translation that still fits, conflicting uses of a shared key and likely width problems. The translator returns its work to the caller without further delegation.

## Apply and check

Update English and all affected `common.json` files in the same PR as the UI text. Preserve placeholders, links, component tags and each language's plural forms. Write plural keys as `<English text>_pluralSeparator_<category>`, for example `{{count}} files_pluralSeparator_few` in Russian. Give translators a complete phrase with placeholders so they can change word order. Remove obsolete keys only after checking for remaining callers.

Run `pnpm check:translations`, then [verify the labels on screen](../verify/SKILL.md#new-or-changed-wallet-text). If wording needs revision, send the translator the affected language, screenshot and available space.
