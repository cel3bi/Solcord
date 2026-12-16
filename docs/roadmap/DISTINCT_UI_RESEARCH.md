# Distinct UI research

Research branch `research/distinct-ui`, started after 2.0.6. The goal is a Solcord that reads as its own product at a glance, without giving back any of 2.0.6's performance, clipping or privacy work.

## Why this branch exists

The owner's verdict on 2.0.6: the interface is not distinct enough from Discord, especially next to other open-source Discord UI projects. A live check on the owner's PC agreed:

- With the Default theme on, Solcord changes accents, selection tint, motion and the Control Center, but keeps Discord's silhouette, typeface use, surfaces and layout. At a glance it is Discord with an ember highlight.
- The V2 themes ([theme system](../V2_THEME_SYSTEM.md)) vary geometry and rails, but every one of them deliberately preserves Discord's shell so that selector drift falls back safely. That restraint is right for safety and wrong for identity.
- 2.0.6 fixed the clipping that earlier attempts at stronger theming caused (row boxes on outer rows, borders on the 72px rail, margins inside fixed-height lists). A new direction must not reintroduce it.

## What distinctive projects do

A survey of 15 actively maintained projects (December 2026; sources below) found eight strategies:

| Strategy | Examples | Runtime cost | Fragility |
| --- | --- | --- | --- |
| Recolor through tokens | Catppuccin, DiscordRecolor, Vencord ClientTheme | None | Low; Discord's token set changes only at refreshes |
| Separate panels on a backdrop | midnight, system24, Discord+ | Low with flat fills and borders | Medium: every region container is listed; gaps push badges toward clip edges |
| Wallpaper and translucency | ClearVision (alpha fills), Frosted Glass and Translucence (heavy `backdrop-filter`) | Low with alpha fills; high with blur | Medium to high |
| Transplant a design language | Material Discord, Fluent, system24 | Medium to high (Material is 625 KB) | High; Fluent stalled after Discord's 2025 refresh |
| Move regions | Horizontal Server List, OldCord | Low (rotate) to high (grid rewrite, 117 `:has()`) | High where virtualized scrollers change geometry |
| Re-skin messages | bubbles (Material), left/right via `data-is-self` (MomoTalk), dense log (system24) | Low to medium | Medium |
| Restore an older era | OldCord, DTM-16 | High (images, `:has()`) | High |
| Change window chrome | midnight controls, Vesktop/Vencord Mica and Acrylic | None when native | Low |

The two most-starred themes change the window's outline first: separate panels on a contrasting backdrop. Palette-only themes keep the stock look; OldCord shows the reverse, where layout alone makes it read as a different app.

## What makes a Discord theme read as its own product

1. A new silhouette: separate work surfaces on a backdrop, not one continuous Discord shell.
2. One non-default typeface used throughout.
3. One shape rule with no exceptions.
4. One signature component Discord does not have.
5. One committed surface model: rules, shadows or glass, not a mix.

## Constraints Solcord keeps

- **No idle cost.** No animation on persistent UI, no per-frame work, no `backdrop-filter` on large surfaces, no `:has()` outside sheets injected only while their feature runs. 2.0.6 measured 12 idle wake-ups a minute with every feature on; the new look adds none.
- **No clipping.** Insets come from container padding, never margins or minimum heights inside virtualized lists; the server rail keeps Discord's width; badge and pill fixtures stay in the UI suite.
- **Survives Discord's class churn.** Identity lives in tokens and in hooks Solcord emits, not in hundreds of hashed class selectors. midnight, system24, Catppuccin and OldCord all broke on Discord's 2025 refresh and settings redesign.
- **Ports forward.** Discord's Phoenix client has no CSS; its theming is tokens plus a few stable element IDs. A token-first identity carries over; a selector-heavy one does not.
- **Original and private.** No copied code or look from the surveyed projects, no remote fonts or images. Hanken Grotesk is already bundled.

## Proposed direction: the Solcord shell

A product layer that every theme sits on, rather than one more theme:

- **Silhouette.** The server rail, channel list, chat and member list become separate inset work surfaces on a warm-black backdrop, separated by 8px gaps and 1px rules, with no drop shadows. The account panel docks to the channel surface. Insets come from padding on the region containers only.
- **Type.** Hanken Grotesk for every interface string, tabular figures for times and counts.
- **Shape.** One radius for surfaces and one for controls, set per theme family (square for Threadline and Signal Block, soft for the rest), with no exceptions.
- **Signature component: the cord.** A two-tone thread (oxidized teal over warm bone, from the mark) marks the current server, channel and DM and continues into the chat header, so where you are reads as one line through the app. Mentions get the ember spark from the mark instead of Discord's red pill.
- **Surface model.** Rules only by default. On Windows 11, an optional OS material behind translucent alpha surfaces using Electron's `backgroundMaterial`. The material is drawn by the system, so the page pays nothing, and Solcord already owns window construction.
- **Semantic hooks.** Solcord sets `data-solcord-region` on the five region containers and `data-solcord-self` on the owner's messages, once per route change and per arriving row. Themes then style regions and message sides through stable hooks instead of hashed classes or `:has(rect[fill])`.
- **Message presentations.** Two choices: Ledger (dense, ruled, timestamps in a gutter) and Conversation (the owner's messages on the right, using `data-solcord-self`).

## Guardrails and budgets

- Style-churn benchmark: style recalculation at most 10% above 2.0.6 (114 ms over 400 frames).
- Page-churn benchmark: Solcord work at most 1.0 ms per frame.
- Idle: no new timers, listeners that fire without input, or running animations.
- Selectors: the shell adds at most 40 class-based selectors; everything else uses tokens and Solcord's hooks.
- Live acceptance at 100%, 125%, 150% and 200% Windows scaling with populated DMs, a busy server, voice, modals, settings, popouts and the Control Center.

## Plan

1. **This branch:** add the region and self hooks behind a flag; build three rendered concepts in the controlled UI fixtures (shell with rules, shell with Windows 11 material, Ledger vs Conversation), each with fixture screenshots and benchmark numbers.
2. **Owner choice:** pick a direction from the rendered concepts.
3. **Build:** implement the chosen shell across all eleven themes, re-run the soak, churn benchmarks and live checks, and ship it as 2.1.0.

## Questions for the owner

- How far should the silhouette go: inset surfaces only, or also a docked account panel and a Solcord title strip?
- Should the Windows 11 material backdrop be on by default where available?
- Ledger, Conversation, or both?

## Sources

- Discord 2025 desktop refresh: https://discord.com/blog/player-release-q12025
- Discord settings redesign: https://discord.com/blog/discord-update-november-6-2025-changelog
- Phoenix early access: https://www.macrumors.com/2026/12/10/discord-rebuilt-app/ and Phoenix theme files: https://github.com/refact0r/midnight-discord/tree/master/phoenix
- midnight: https://github.com/refact0r/midnight-discord (breakage: issues 197, 359, 362, 473)
- system24: https://github.com/refact0r/system24 (selector benchmark: https://github.com/refact0r/system24/commit/1407818c0d5602a3bdbad4ce82d2e7198fefd9dc; lag: issues 162, 163, 194)
- ClearVision v7: https://github.com/ClearVision/ClearVision-v7
- Frosted Glass: https://github.com/DiscordStyles/FrostedGlass
- Translucence: https://github.com/CapnKitten/Translucence
- Material Discord: https://github.com/CapnKitten/Material-Discord
- Discord+: https://github.com/PlusInsta/discord-plus
- Nocturnal: https://github.com/xcruxiex/themes
- OldCord: https://github.com/milbits/oldcord (issues 326, 330, 388)
- Catppuccin: https://github.com/catppuccin/discord
- Horizontal Server List: https://github.com/DiscordStyles/HorizontalServerList
- Vencord ThemeAttributes and ClientTheme: https://github.com/Vendicated/Vencord/tree/main/src/plugins
- Vesktop window settings: https://github.com/Vencord/Vesktop/blob/main/src/shared/settings.d.ts
- `backdrop-filter` cost: https://groups.google.com/a/chromium.org/g/blink-dev/c/GRl1_Qy97jM
- `:has()` invalidation: https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/Selectors/:has
- Electron `backgroundMaterial`: https://www.electronjs.org/docs/latest/api/browser-window
