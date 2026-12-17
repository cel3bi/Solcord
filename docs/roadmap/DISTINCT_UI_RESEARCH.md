# Distinct UI research

Research branch `research/distinct-ui`, started after 2.0.6. The goal is a Solcord that reads as its own product at a glance, without giving back any of 2.0.6's performance, clipping or privacy work. A second goal came from the owner during the work: read other projects' code in full and learn what would make Solcord more stable, faster, better looking and better featured.

## Why this branch exists

The owner's verdict on 2.0.6: the interface is not distinct enough from Discord, especially next to other open-source Discord UI projects. A live check on the owner's PC agreed:

- With the Default theme on, Solcord changes accents, selection tint, motion and the Control Center, but keeps Discord's silhouette, typeface use, surfaces and layout. At a glance it is Discord with an ember highlight.
- The V2 themes ([theme system](../V2_THEME_SYSTEM.md)) vary geometry and rails, but every one deliberately preserves Discord's shell so that selector drift falls back safely. That restraint is right for safety and wrong for identity.
- 2.0.6 fixed the clipping that earlier attempts at stronger theming caused (row boxes on outer rows, borders on the 72px rail, margins inside fixed-height lists). A new direction must not bring it back.

## The concepts

Rendered from `tests/fixtures/solcord-shell-concepts.html` (a Discord-shaped page with invented content; Discord's own colours lose to a theme's, as they do in Discord) by `node scripts/render-solcord-shell-concepts.mjs`. Every capture publishes its own checks: the server rail keeps 72px, no visible badge is clipped, no region overflows, overlays stay opaque, and message text, channel names, timestamps, member activity, the composer and Ledger's times all meet 4.5:1 contrast. All 15 captures pass.

| | |
| --- | --- |
| ![Discord as it ships](shell-concepts/shell-stock-1366x768.png) Discord as it ships | ![Solcord 2.0.6 with its Default theme](shell-concepts/shell-current-default-1366x768.png) Solcord 2.0.6, Default theme |
| ![Solcord shell](shell-concepts/shell-rules-1366x768.png) **Concept A: the Solcord shell** | ![Solcord shell with a Windows 11 material](shell-concepts/shell-material-1366x768.png) **Concept B: with a Windows 11 material** |
| ![Ledger](shell-concepts/shell-ledger-1366x768.png) **Concept C1: Ledger** | ![Conversation](shell-concepts/shell-conversation-1366x768.png) **Concept C2: Conversation** |
| ![Square theme family](shell-concepts/shell-rules-square-1366x768.png) The shell in a square theme family | ![Settings and menus over the shell](shell-concepts/shell-rules-overlay-1366x768.png) Settings, a popout and a menu over the shell |

Full size: ![Solcord shell at 1920x1080](shell-concepts/shell-rules-1920x1080.png)

### Concept A: the Solcord shell

A product layer every theme sits on, built from the parts of the Solcord mark:

- **The tile.** Warm-black work surfaces stand apart on an oxidized-teal backdrop (the mark's tile colour), separated by 8px gaps and 1px inset rules. Three surface levels: lists sit low, the conversation is the raised paper, the composer tray and account dock are raised. Every server icon and avatar takes the mark's quarter-edge corner.
- **The cord.** A thin bone cord runs down the server rail (which has no panel: its tiles hang on the cord) and on through the gap to your own tile in the account dock. The current server is ringed in teal; the current channel is a teal strand on the channel list's cord; unread channels are bone knots on it. Under each title runs the two-strand rule: a bone line across, with a teal strand exactly as long as the title (anchor positioning, with a fixed fallback).
- **The spark.** Mention counts are small ember tiles with a warm core instead of red pills, and a mention is an ember spark in the gutter over a wash that fades to the right.
- **Type.** Hanken Grotesk throughout, one scale: caps labels 11/16, meta 12/16, lists 15/20, body 16/22, titles 17/22, a channel's welcome heading 28/34 with the strand under it. Tabular figures for times and counts.
- **Composer.** A tray docked to the foot of the conversation holding an inset field; focus draws a teal line across the top of the tray (the shell's one transition, off under Discord's Reduce Motion, the system setting and Solcord's own).
- **Accessibility.** Accents follow Discord's saturation setting; focus rings inside a region are drawn inward so the region's clip never cuts them; the channel list alone leaves the current row unfilled, so settings, menus and dropdowns keep Discord's selected fill.

### Concept B: Windows 11 material

The same shell with Mica, Mica Alt or Acrylic drawn by the system behind the window. The layout row and the few containers above it turn see-through and the surfaces become translucent fills; the page blurs nothing. The title bar, settings, popouts and modals keep opaque surfaces. A Window Material setting sits next to Transparency (Windows 11 22H2 or later, applies after a restart). Discord repaints its window background opaque whenever its theme colour changes, so while a material or transparency is on, the preload rewrites that one message to keep the background at alpha 0 (the fix BetterDiscord upstream uses). The window stays non-`transparent`, which Electron 38 and later support for materials on frameless windows, so maximise, snap and resize behave normally.

### Concept C: message presentations

- **Ledger:** a dense, ruled log. Time, name and message in three columns, every line timed from the message's own datetime, groups separated by a rule, replies above the message they answer. Under 640px it keeps the time gutter and puts the name above the message.
- **Conversation:** your own messages on the right in teal-tinted tiles, everyone else's on the left.

Both work with or without the shell (Message shape setting).

## How it is built

- `src/betterdiscord/styles/solcord-shell.css`: injected only while the shell or a presentation is on, so nothing is evaluated otherwise. Every rule is gated by an attribute on `<html>`, anchored on `#app-mount` (so it outranks a theme's structure) and ends in a tag, an attribute or one class, so Chromium files it under one key. No rule ends in a universal or sibling selector; no `:has()`; no animation; no `backdrop-filter`; no URLs.
- `src/betterdiscord/modules/solcord/shell-hooks.ts`: writes `data-solcord-region` on the region containers (servers, channels, account, header, messages, members, activity), `data-solcord-frame` on the containers around them (sidebar, chat, the layout row that paints the backdrop, and the window chain made see-through only under a material), and `data-solcord-time` on each message (Ledger). Conversation reads Theme Attributes' `data-is-self`, written while Discord renders each message; the hooks write `data-solcord-self` only when Theme Attributes is off. One childList observer with no attribute observation, frame-batched; regions are rescanned only after a route change or when a region container itself arrives or leaves. In 2.1.0 the hooks join Solcord's single shared page observer (see the stable branch below).
- Preferences: `appearance.shell` (`discord` or `solcord`) and two new message shapes (`ledger`, `conversation`). The runtime injects the stylesheet and starts the hooks only while one of them is on.
- Window material: `window.backgroundMaterial` (none, Mica, Acrylic), Windows 11 22H2 or later, set at window construction; the renderer learns what the window actually got.
- Tests: `tests/solcord/shell-hooks.test.ts` covers region, frame, self and time marking, teardown, idle-off, preferences, the material gate, and the stylesheet's budgets (gating, class-selector count per gate, no animation, blur, URLs or broad `:has()`, never in the always-on sheet).

## Measurements

`bun scripts/benchmark-solcord-shell.ts <dir> <runs>` runs the real hooks (bundled from source) in an owned headless Chromium under the same churn as 2.0.6's style benchmark (image swaps, presence text, selection classes, arriving messages, unread pills; 400 frames), against Solcord 2.0.6 as shipped on the same page.

The first draft of the shell cost seven times 2.0.6's style recalculation. Bisecting found one rule, `h1 + *` (a universal rightmost selector with a sibling combinator), responsible for about 1,000 ms of it; complex `:is()` lists at the rightmost position were most of the rest. Both are gone.

Median of 15 interleaved runs, 400 frames each, against Solcord 2.0.6 as shipped on the same page:

| Variant | Style recalculation | Total task time | Hooks per frame |
| --- | --- | --- | --- |
| 2.0.6 (no shell) | 104.4 ms | 1,146.7 ms | — |
| Shell | 109.6 ms (+5.0%) | 1,136.8 ms (−0.9%) | 0.013 ms |
| Shell + Ledger | 107.7 ms (+3.2%) | 1,174.8 ms (+2.5%) | 0.022 ms |
| Shell + Conversation | 113.7 ms (+8.9%) | 1,150.8 ms (+0.4%) | 0.015 ms |

Every variant stays within the budget of 10% style recalculation over 2.0.6; the spread between single runs is about ±25%, so differences of a few percent are within noise. Ledger's layout costs about 0.25 ms more per frame (its grid), which is the one cost to watch when it is built for 2.1.0.

## What other projects do

### The survey

Six reviewers read 30 repositories in full (core code and every stylesheet; for large plugin collections, every plugin listed and the relevant ones read in full). Clones were read only; nothing was run. Licences decided what may be adapted: Solcord is Apache-2.0 and takes only ideas from GPL, LGPL, AGPL, OSL and unlicensed code.

| Project | Licence | What Solcord learned |
| --- | --- | --- |
| Vencord, Equicord | GPL-3.0 | See "Client mods" below |
| BetterDiscord (upstream) | Apache-2.0 | Live window-material switching; see "Client mods" |
| moonlight | LGPL-3.0 (MIT mappings) | Record adapters that never matched; crash-screen attribution; event-driven update attach |
| Replugged | MIT | Rewrite only modules a patch changes; data attributes from React props instead of observers; per-start timeouts; live Mica |
| shelter | CC0 | Flux interceptors; automatic cleanup of a plugin's side effects; one observer service; sentinel elements for re-injection |
| Vesktop | GPL-3.0 | Mica needs the background kept at alpha 0 for the window's whole life; merge Chromium feature switches; WebRTC IP policy |
| Legcord | OSL-3.0 | Hung-renderer handling; NEL/Report-To header removal |
| OpenAsar | AGPL-3.0 | `/metrics` and main-process Sentry are not blocked by Solcord; event-driven update attach |
| arRPC | MIT | Local Rich Presence as a server is not worth it inside Discord; presence controls are |
| Dorion | GPL-3.0 | "Make local copy" for themes that need remote fonts or images |
| midnight-discord | MIT | `::selection` on every element slows channel switches; class-drift checker; sentinel colours |
| system24 | MIT | Discord's virtualized lists assume fixed row heights |
| ClearVision v7 | Apache-2.0 | One semantic class map; Discord's saturation setting |
| Translucence, Material Discord | MIT (manifest) | Concentric radii, grouped-card joins; what not to do (universal text-shadow, 355 `:has()`, 512 remote SVGs) |
| catppuccin | MIT | One palette-to-token map; Solcord's themes miss whole token families |
| oldcord | MIT | Discord's design-system attributes survive class rerolls; root `:has()` costs 90-100% CPU |
| HorizontalServerList | MIT | A rail-on-top variant in 15 rules |
| discord-plus | MIT | Discord's in-app Reduce Motion class; accent as inputs |
| Nocturnal, Neutron | Proprietary | Ideas only; an infinite pulse on unread dots breaks idle budgets |
| Frosted Glass | MIT | "Fake frost": blur a still image once, never live content |
| DevilBro plugins and BDFDB | GPL-2.0 | Exact class resolution that fails closed; features users love; anti-patterns (global createElement hook, app remounts, polling) |
| Zere's plugins | MIT-style, no sublicense | In-page Sentry shutdown; permissions from Discord's own spec |
| Strencher's plugins | No licence | Two-step module lookups; platform indicators; dispatcher interceptor for typing |
| Zerthox's plugins | MIT | Volume units; abortable lazy waits; unwrap components before matching |

### Findings that apply to Solcord, by area

**Bugs in Solcord found by the survey (to fix on the stable branch, each verified first):**
- Notification Review dispatches Discord's local `BULK_ACK` event only (`runtime.ts` around line 3296); read state may never reach Discord's servers or other devices.
- Pinned DMs sets `style.order` on visible rows (`native-suite.ts` around line 1775); in a list that is not a flex container that moves nothing, and rows scrolled out of view cannot move.
- Audio Console passes a percentage to `setLocalVolume`, which takes Discord's internal amplitude, and assumes the current volume is 100.
- Complete Timestamps replaces children of React-owned `<time>` elements, so React's later updates go to detached nodes.
- The composer counter reads `innerText` on every keystroke against a fixed 2,000 limit, miscounting mention and emoji markup.
- Compact density shrinks member, friend and channel rows that Discord's virtualized lists position at fixed heights (`solcord.css`), which can leave gaps or push rows off screen.

**Privacy gaps:** `/api/v*/metrics` and `*.discord.com/error-reporting-proxy/*` are not blocked; crash reporting matches only `store` and `envelope` on two Sentry hosts and misses `/minidump/` and US-region ingest; Sentry's console wrappers keep running in the page; Discord's client-mod detector looks for `window.BdApi`; `NEL` and `Report-To` headers are honoured; under Strict Privacy, WebRTC in Activities can see LAN addresses.

**Performance:** under Strict Privacy every Flux dispatch goes through a Patcher `instead` hook that filters three arrays per call (use Discord's dispatcher interceptor instead, and pre-split the Patcher's lists); the early preload re-parses and re-evaluates every Discord module; five page-wide observers exist where the rule is one; store-change listeners run a full sync per store per dispatch during calls; the startup theme audit hashes all 11 themes on every launch; the Discord-update watch polls every 60 seconds; every theme matches `::selection` on every element.

**Stability:** count patch failures into Plugin Doctor's quarantine and wrap patched React output in an error boundary; sweep a plugin's leftover patches, styles and subscriptions after `stop()`; harden webpack search (reject catch-all Proxy exports, remember failed lookups, unwrap memo and forwardRef before matching, abort lazy waits on stop); record adapters that never matched in Drift Radar; detect a hung renderer and offer "reload with plugins paused"; merge Chromium feature switches into Discord's list instead of replacing it; theme Discord's pop-out windows.

**Look:** the shell above; a shared token contract so every theme covers Discord's control, message, mention, icon, feedback and brand-ramp tokens; Discord's saturation setting, in-app Reduce Motion and Nitro client themes honoured by every theme.

**Features users love that Solcord lacks** (all must fit the privacy rules and the idle budget): platform indicators, staff and top-role badges, an effective-permissions viewer, a media inspector, message quick actions, presence controls (allow, pause or scrub Rich Presence per app), a free accent picker, a local wallpaper blurred once, a per-server hue for the cord, folder tools, saved messages, a local word filter, and a privacy ledger showing what Strict Privacy dropped.

## Plan

1. **This branch:** the shell, hooks, presentations, material setting, fixture, render script, benchmark and tests (done); concept renders for the owner's choice (above).
2. **Stable branch (`fix/2.0.7`, from `main`):** the survey's fixes that do not depend on the shell, each with tests, a fresh soak and the release benchmarks; shipped as 2.0.7 after the owner's OK. It covers: the privacy gaps (metrics, Discord's crash-report relay, every Sentry host and native crash dumps, Sentry's console wrappers); Discord's dispatcher interceptor for running games instead of patching every dispatch; the Patcher's per-call filtering; one shared page observer for every feature; Call Context bursts coalesced per frame; Theme Attributes' message grouping keyed (upstream's fix); Discord's costly `:has(.gameOption_…)` rule removed (upstream's fix); compact density no longer resizing virtualized rows; `:root::selection` in every theme; Discord's in-app Reduce Motion honoured; Pinned DMs reordering Discord's own DM order; Complete Timestamps leaving React's text node in place; Audio Console volumes in Discord's own units with the current value read back; Notification Review finding every unread channel and thread; menus with function children patched (upstream's fix); webpack search rejecting catch-all proxies, with cached fiber and store lookups; the split review closing on route change without polling; a prompt when Discord stops responding; Chromium feature lists merged instead of replaced.
3. **Later, each needing a live measurement or an owner decision:** evaluating only the Discord modules a lookup needs at startup (BetterDiscord's preload re-evaluates every module, and plugins may rely on it); event-driven reattachment after Discord updates instead of the 60-second check; theming Discord's pop-out windows; a shared token contract across the eleven themes; per-plugin cleanup after `stop()` and patch-failure counting in Plugin Doctor; Fake Deafen's labels read from Discord's translations instead of English text.
4. **Owner choice:** pick the shell direction (A or B), the message presentations to offer, and the features to build first.
5. **2.1.0:** the chosen shell across all eleven themes on the shared token contract; one page-observer service for the shell and every feature; Control Center controls for the shell; live acceptance at 100%, 125%, 150% and 200% Windows scaling with populated DMs, a busy server, voice, modals, settings, popouts and the Control Center.

## Questions for the owner

- Concept A or B as the default look (B only where Windows 11 supports it)?
- Ledger, Conversation, or both as offered message presentations?
- Which three features should come first?

## Sources

- Discord 2025 desktop refresh: https://discord.com/blog/player-release-q12025
- Discord settings redesign: https://discord.com/blog/discord-update-november-6-2025-changelog
- Phoenix early access: https://www.macrumors.com/2026/12/10/discord-rebuilt-app/
- Repositories surveyed (all December 2026): https://github.com/Vendicated/Vencord, https://github.com/Equicord/Equicord, https://github.com/BetterDiscord/BetterDiscord, https://github.com/moonlight-mod/moonlight, https://github.com/replugged-org/replugged, https://github.com/uwu/shelter, https://github.com/Vencord/Vesktop, https://github.com/Legcord/Legcord, https://github.com/GooseMod/OpenAsar, https://github.com/OpenAsar/arrpc, https://github.com/SpikeHD/Dorion, https://github.com/refact0r/midnight-discord, https://github.com/refact0r/system24, https://github.com/ClearVision/ClearVision-v7, https://github.com/CapnKitten/Translucence, https://github.com/CapnKitten/Material-Discord, https://github.com/catppuccin/discord, https://github.com/milbits/oldcord, https://github.com/DiscordStyles/HorizontalServerList, https://github.com/PlusInsta/discord-plus, https://github.com/xcruxiex/themes, https://github.com/DiscordStyles/FrostedGlass, https://github.com/mwittrien/BetterDiscordAddons, https://github.com/zerebos/BetterDiscordAddons, https://github.com/Strencher/BetterDiscordStuff, https://github.com/Zerthox/BetterDiscord-Plugins
- Electron window materials: https://www.electronjs.org/docs/latest/api/browser-window and https://electronjs.org/docs/latest/tutorial/custom-window-styles
- `:has()` invalidation: https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/Selectors/:has
