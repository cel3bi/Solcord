// SPDX-License-Identifier: Apache-2.0
/**
 * Measures what the Solcord shell (research) costs on a Discord-like page under the
 * same churn as scripts/benchmark-solcord-style-churn.ts: image swaps, presence text,
 * selection classes, arriving messages and unread pills. Each variant runs the real
 * shell hooks (bundled from src) in an owned headless Chromium and reports Chromium's
 * style, layout, script and task time plus the time spent inside the hooks' own
 * observer and frame callbacks.
 *
 * "off" is Solcord 2.0.6 as shipped (always-on stylesheet and Default theme, no shell).
 *
 * Usage: bun scripts/benchmark-solcord-shell.ts <absolute-output-dir> [runs-per-variant]
 */
import {existsSync, mkdirSync, readFileSync, writeFileSync} from "node:fs";
import {isAbsolute, join, resolve} from "node:path";
import {pathToFileURL} from "node:url";
import {spawn} from "node:child_process";

const root = resolve(import.meta.dir, "..");
const [output, runsArgument = "3"] = process.argv.slice(2);
if (!output || !isAbsolute(output)) throw new Error("Usage: bun scripts/benchmark-solcord-shell.ts <absolute-output-dir> [runs-per-variant]");
const runs = Math.max(1, Number(runsArgument) || 3);
mkdirSync(output, {recursive: true});

const entry = join(output, "shell-hooks-entry.ts");
writeFileSync(entry, `import {SolcordDisposalScope} from ${JSON.stringify(join(root, "src/betterdiscord/modules/solcord/disposal.ts").replaceAll("\\", "/"))};
import {SolcordShellHooks} from ${JSON.stringify(join(root, "src/betterdiscord/modules/solcord/shell-hooks.ts").replaceAll("\\", "/"))};
(globalThis as any).SolcordShellBench = {SolcordDisposalScope, SolcordShellHooks};
`);
const built = await Bun.build({entrypoints: [entry], target: "browser", format: "iife", minify: false});
if (!built.success) throw new Error(`Bundling the shell hooks failed: ${built.logs.map(log => log.message).join("; ")}`);
const hooksScript = await built.outputs[0].text();

const baseCss = [readFileSync(join(root, "src/betterdiscord/styles/solcord.css"), "utf8"), readFileSync(join(root, "assets/themes/Solcord-Default.theme.css"), "utf8")].join("\n");
// SOLCORD_SHELL_CSS_FILE measures another copy of the shell stylesheet (for bisecting a cost).
const shellCss = readFileSync(process.env.SOLCORD_SHELL_CSS_FILE || join(root, "src/betterdiscord/styles/solcord-shell.css"), "utf8");
const id = (prefix: number, index: number) => String(prefix * 1_000_000 + index);
const guilds = Array.from({length: 60}, (_, i) => `<div class="listItem_g1" data-list-item-id="guildsnav___${id(1, i)}"><div class="pill_g1"><span class="item_g1"></span></div><div class="wrapper_g1"><a href="/channels/${id(1, i)}"><div class="childWrapper_g1 icon_g1"><img src="data:,${i}"></div></a></div>${i % 7 === 0 ? "<div class=\"lowerBadge_g1\"><div class=\"numberBadge_g1\">3</div></div>" : ""}</div>`).join("");
const channels = Array.from({length: 40}, (_, i) => `<li class="containerDefault_c1" data-list-item-id="channels___${id(5, i)}"><div class="wrapper_c1 ${i === 3 ? "modeSelected_c1" : "modeUnread_c1"}"><a class="link_c1" href="/channels/${id(1, 1)}/${id(5, i)}"><svg></svg><div class="name_c1">channel-${i}</div></a></div></li>`).join("");
const dms = Array.from({length: 40}, (_, i) => `<li class="channel_d1 container_d1" data-list-item-id="private-channels-uid_1___${id(2, i)}"><div class="interactive_d1"><a class="link_d1" href="/channels/@me/${id(2, i)}"><img src="data:,d${i}"><span class="name_d1">Friend ${i}</span></a><div class="closeButton_d1"></div></div></li>`).join("");
const members = Array.from({length: 100}, (_, i) => `<div class="member_m1 container_m1" data-list-item-id="members-${id(9, 1)}___${id(3, i)}"><div class="memberInner_m1"><img class="avatar_m1" src="data:,m${i}"><span class="activity_m1">Idle</span></div></div>`).join("");
const message = (i: number) => `<li id="chat-messages-${id(9, 1)}-${id(4, i)}" class="messageListItem_x1"><div class="message_x1 cozy_x1${i % 3 === 0 ? " groupStart_x1" : ""}${i % 17 === 0 ? " mentioned_x1" : ""}" role="article"><div class="contents_x1"><img class="avatar_x1" src="data:,a${i}"><h3 class="header_x1"><span class="username_x1">Member ${i}</span><span class="timestamp_x1"><time datetime="2026-12-16T10:${String(i % 60).padStart(2, "0")}:00Z">Today</time></span></h3><div class="markup_x1 messageContent_x1">Message ${i} <span class="mention_x1">@someone</span></div></div><div class="reactions_x1"><div class="reaction_x1">1</div></div></div></li>`;
const messages = Array.from({length: 150}, (_, i) => message(i)).join("");

type Variant = "off" | "rules" | "ledger" | "conversation";
const variants = (process.env.SOLCORD_SHELL_VARIANTS?.split(",") ?? ["off", "rules", "ledger", "conversation"]) as Variant[];

function page(variant: Variant): string {
    const attributes = variant === "off" ? "" : variant === "rules" ? " data-solcord-shell=\"solcord\"" : ` data-solcord-shell="solcord" data-solcord-message-shape="${variant}"`;
    const options = JSON.stringify({regions: variant !== "off", self: variant === "conversation", time: variant === "ledger"});
    return `<!doctype html><html class="theme-dark" data-solcord-mode="solcord-dark" data-solcord-density="comfortable" data-solcord-motion="follow-system" data-solcord-effective-motion="subtle" data-solcord-ambient-motion="false" data-solcord-accent="signal"${attributes}><head><meta charset="utf-8"><title>Solcord shell churn</title><style>${baseCss}</style>${variant === "off" ? "" : `<style>${shellCss}</style>`}</head><body><div id="app-mount"><div class="app_a1"><div class="layers_a1"><div class="layer_a1" data-layer="base"><div class="container_a1"><div class="base_a1"><div class="content_a1"><div class="sidebar_s1"><nav class="guilds_g1 wrapper_g1" data-list-id="guildsnav"><div class="scroller_g1">${guilds}</div></nav><div class="sidebarList_c1"><header><h2>Server</h2></header><div class="privateChannels_d1" data-list-id="private-channels-uid_1"><ul class="scroller_d1">${dms}</ul></div><ul class="scroller_c1">${channels}</ul></div><section class="panels_p1"><button class="button_b1">Mute</button><button class="button_b1">Deafen</button></section></div><div class="page_p2"><div class="chat_x1"><div class="subtitleContainer_x1"><h1>channel</h1></div><div class="content_x1"><main class="chatContent_x1"><ol class="scrollerInner_x1" data-list-id="chat-messages">${messages}</ol><form><div class="channelTextArea_x1"><div class="scrollableContainer_x1"><div role="textbox" contenteditable="true"></div></div></div></form></main><aside class="membersWrap_m1"><div class="members_m1">${members}</div></aside></div></div></div></div></div></div></div></div></div><div class="layerContainer_l1"></div></div>
<script>
let hookMs = 0, hookCalls = 0;
const NativeObserver = MutationObserver;
window.MutationObserver = class extends NativeObserver { constructor(callback) { super((records, observer) => { const start = performance.now(); try { callback(records, observer); } finally { hookMs += performance.now() - start; hookCalls++; } }); } };
const nativeFrame = window.requestAnimationFrame.bind(window);
window.requestAnimationFrame = callback => nativeFrame(time => { const start = performance.now(); try { callback(time); } finally { hookMs += performance.now() - start; } });
</script>
<script>${hooksScript}</script>
<script>
const options = ${options};
if (options.regions || options.self || options.time) {
  const {SolcordDisposalScope, SolcordShellHooks} = window.SolcordShellBench;
  new SolcordShellHooks(new SolcordDisposalScope(), {currentUserId: () => "1", messageAuthorId: (channelId, messageId) => Number(messageId) % 2 ? "2" : "1"}, options).start();
}
window.runChurn = async () => {
  const frame = () => new Promise(r => requestAnimationFrame(() => r()));
  const imgs = [...document.querySelectorAll("img")];
  const acts = [...document.querySelectorAll(".activity_m1")];
  const list = document.querySelector("ol[data-list-id='chat-messages']");
  const rows = [...document.querySelectorAll(".link_c1, .interactive_d1, .member_m1")];
  let next = 1000;
  hookMs = 0; hookCalls = 0;
  for (let i = 0; i < 400; i++) {
    for (let s = 0; s < 6; s++) imgs[(i * 7 + s * 13) % imgs.length].src = "data:," + (i * 10 + s);
    acts[(i * 3) % acts.length].textContent = i % 2 ? "Playing a game" : "Idle";
    acts[(i * 5 + 1) % acts.length].textContent = "Listening " + i;
    rows[(i * 11) % rows.length].classList.toggle("selected_z1");
    if (i % 4 === 0) { const li = list.firstElementChild.cloneNode(true); li.id = "chat-messages-${id(9, 1)}-" + (next++); for (const node of li.querySelectorAll("[data-solcord-self],[data-solcord-time]")) { node.removeAttribute("data-solcord-self"); node.removeAttribute("data-solcord-time"); } li.removeAttribute("data-solcord-self"); list.append(li); list.firstElementChild.remove(); }
    if (i % 20 === 0) document.querySelectorAll(".pill_g1")[i % 60].classList.toggle("unread_g1");
    getComputedStyle(document.body).color; document.body.offsetHeight;
    await frame();
  }
  return {hookMs, hookCalls, regions: document.querySelectorAll("[data-solcord-region]").length, self: document.querySelectorAll("[data-solcord-self]").length, timed: document.querySelectorAll("[data-solcord-time]").length};
};
document.title = "Solcord shell churn ready";
</script></body></html>`;
}

const browser = process.env.SOLCORD_UI_BROWSER || ["C:/Program Files/Google/Chrome/Application/chrome.exe", "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe", "/usr/bin/chromium", "/usr/bin/google-chrome"].find(existsSync);
if (!browser) throw new Error("No supported Chromium executable; set SOLCORD_UI_BROWSER.");
const delay = (ms: number) => new Promise(r => setTimeout(r, ms));

async function measure(variant: Variant, run: number) {
    const file = join(output, `${variant}-${run}.html`);
    writeFileSync(file, page(variant));
    const profile = join(output, `profile-${variant}-${run}`);
    mkdirSync(profile, {recursive: true});
    const child = spawn(browser!, ["--headless=new", "--disable-gpu", "--disable-extensions", "--no-first-run", "--no-default-browser-check", "--proxy-server=http://127.0.0.1:9", `--user-data-dir=${profile}`, "--remote-debugging-port=0", "--window-size=1600,1000", pathToFileURL(file).href], {windowsHide: true, stdio: "ignore"});
    try {
        let port = 0;
        for (let i = 0; i < 200 && !port; i++) {
            try {port = Number(readFileSync(join(profile, "DevToolsActivePort"), "utf8").split("\n")[0]);}
            catch {await delay(50);}
        }
        const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json() as Array<{url: string; webSocketDebuggerUrl: string;}>;
        const target = targets.find(t => t.url === pathToFileURL(file).href)!;
        const socket = new WebSocket(target.webSocketDebuggerUrl);
        await new Promise(r => socket.addEventListener("open", r, {once: true}));
        let seq = 0; const pending = new Map<number,(v: any) => void>();
        socket.addEventListener("message", e => {const m = JSON.parse(String(e.data)); pending.get(m.id)?.(m.result); pending.delete(m.id);});
        const call = (method: string, params: object = {}) => new Promise<any>(r => {const n = ++seq; pending.set(n, r); socket.send(JSON.stringify({id: n, method, params}));});
        for (let i = 0; i < 200; i++) {const t = await call("Runtime.evaluate", {expression: "document.title", returnByValue: true}); if (t.result?.value?.includes("ready")) break; await delay(50);}
        await call("Performance.enable");
        const metrics = async () => Object.fromEntries((await call("Performance.getMetrics")).metrics.map((m: {name: string; value: number;}) => [m.name, m.value]));
        const before = await metrics();
        const inPage = (await call("Runtime.evaluate", {expression: "window.runChurn()", awaitPromise: true, returnByValue: true})).result.value as {hookMs: number; hookCalls: number; regions: number; self: number; timed: number;};
        const after = await metrics();
        const delta = (key: string) => Math.round((after[key] - before[key]) * 1000 * 10) / 10;
        socket.close();
        return {variant, run, recalcStyleMs: delta("RecalcStyleDuration"), layoutMs: delta("LayoutDuration"), scriptMs: delta("ScriptDuration"), taskMs: delta("TaskDuration"), hookMs: Math.round(inPage.hookMs * 10) / 10, hookMsPerFrame: Math.round(inPage.hookMs / 400 * 1000) / 1000, hookCalls: inPage.hookCalls, regions: inPage.regions, selfRows: inPage.self, timedRows: inPage.timed};
    }
    finally {
        // Only the fresh headless child above belongs to this benchmark.
        if (child.exitCode === null) child.kill();
    }
}

const results: Array<Awaited<ReturnType<typeof measure>>> = [];
for (let run = 1; run <= runs; run++) for (const variant of variants) results.push(await measure(variant, run));
const median = (values: number[]) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];
const summary = Object.fromEntries(variants.map(variant => {
    const rows = results.filter(result => result.variant === variant);
    const pick = (key: "recalcStyleMs" | "layoutMs" | "scriptMs" | "taskMs" | "hookMs" | "hookMsPerFrame") => median(rows.map(row => row[key]));
    return [variant, {recalcStyleMs: pick("recalcStyleMs"), layoutMs: pick("layoutMs"), scriptMs: pick("scriptMs"), taskMs: pick("taskMs"), hookMs: pick("hookMs"), hookMsPerFrame: pick("hookMsPerFrame"), regions: rows[0].regions, selfRows: rows[0].selfRows, timedRows: rows[0].timedRows}];
}));
const report = {generatedAt: new Date().toISOString(), browser, frames: 400, runsPerVariant: runs, summary, runs: results};
writeFileSync(join(output, "shell-benchmark.json"), `${JSON.stringify(report, null, 2)}\n`);
console.log(JSON.stringify(summary, null, 2));
