// SPDX-License-Identifier: Apache-2.0
/**
 * Measures Chromium's style, layout and task time for Solcord's always-on stylesheet
 * plus a theme on a Discord-like page under the same DOM churn (image swaps, presence
 * text, selection classes, arriving messages, unread pills). Pass another checkout's
 * stylesheets to compare builds; each run is an owned headless browser.
 *
 * Usage: bun scripts/benchmark-solcord-style-churn.ts <absolute-output-dir> <label> [solcord.css] [theme.css]
 */
import {existsSync, mkdirSync, readFileSync, writeFileSync} from "node:fs";
import {isAbsolute, join, resolve} from "node:path";
import {pathToFileURL} from "node:url";
import {spawn} from "node:child_process";

const root = resolve(import.meta.dir, "..");
const [output, label, solcordCss = join(root, "src/betterdiscord/styles/solcord.css"), themeCss = join(root, "assets/themes/Solcord-Default.theme.css")] = process.argv.slice(2);
if (!output || !isAbsolute(output) || !label) throw new Error("Usage: bun scripts/benchmark-solcord-style-churn.ts <absolute-output-dir> <label> [solcord.css] [theme.css]");
mkdirSync(output, {recursive: true});
const css = [readFileSync(solcordCss, "utf8"), readFileSync(themeCss, "utf8")].join("\n");
const id = (prefix: number, index: number) => String(prefix * 1_000_000 + index);
const guilds = Array.from({length: 60}, (_, i) => `<div class="listItem_g1" data-list-item-id="guildsnav___${id(1, i)}"><div class="pill_g1"></div><div class="wrapper_g1"><a href="/channels/${id(1, i)}"><div class="icon_g1"><img src="data:,${i}"></div></a></div></div>`).join("");
const channels = Array.from({length: 40}, (_, i) => `<li class="containerDefault_c1" data-list-item-id="channels___${id(5, i)}"><div class="wrapper_c1 modeUnread_c1"><a class="link_c1" href="/channels/${id(1, 1)}/${id(5, i)}"><div class="name_c1">channel-${i}</div></a></div></li>`).join("");
const dms = Array.from({length: 40}, (_, i) => `<li class="channel_d1 container_d1" data-list-item-id="private-channels-uid_1___${id(2, i)}"><div class="interactive_d1"><a class="link_d1" href="/channels/@me/${id(2, i)}"><img src="data:,d${i}"><span class="name_d1">Friend ${i}</span></a><div class="closeButton_d1"></div></div></li>`).join("");
const members = Array.from({length: 100}, (_, i) => `<div class="member_m1 container_m1" data-list-item-id="members-${id(9, 1)}___${id(3, i)}"><div class="memberInner_m1"><img src="data:,m${i}"><span class="activity_m1">Idle</span></div></div>`).join("");
const messages = Array.from({length: 150}, (_, i) => `<li id="chat-messages-${id(9, 1)}-${id(4, i)}" class="messageListItem_x1"><div class="message_x1 cozy_x1"><img class="avatar_x1" src="data:,a${i}"><h3 class="header_x1"><span class="username_x1">Member ${i}</span><time datetime="2026-12-13T10:00:00Z">Today</time></h3><div class="markup_x1 messageContent_x1">Message ${i} <span class="mention_x1">@someone</span></div><div class="reactions_x1"><div class="reaction_x1">1</div></div></div></li>`).join("");
const html = `<!doctype html><html class="theme-dark" data-solcord-mode="solcord-dark" data-solcord-density="comfortable" data-solcord-motion="follow-system" data-solcord-effective-motion="subtle" data-solcord-ambient-motion="false" data-solcord-accent="signal"><head><meta charset="utf-8"><title>Solcord style churn</title><style>${css}</style></head><body><div id="app-mount"><div class="app_a1"><div class="layers_a1"><div class="layer_a1" data-layer="base"><div class="container_a1"><div class="base_a1"><div class="content_a1"><div class="sidebar_s1"><nav class="guilds_g1 wrapper_g1" data-list-id="guildsnav"><div class="scroller_g1">${guilds}</div></nav><div class="sidebarList_c1"><div class="privateChannels_d1" data-list-id="private-channels-uid_1"><ul class="scroller_d1">${dms}</ul></div><ul class="scroller_c1">${channels}</ul></div><section class="panels_p1"><button class="button_b1">Mute</button><button class="button_b1">Deafen</button></section></div><div class="page_p2"><div class="chat_x1"><div class="subtitleContainer_x1">#channel</div><div class="chatContent_x1"><ol class="scrollerInner_x1" data-list-id="chat-messages">${messages}</ol><form><div class="channelTextArea_x1"><div class="scrollableContainer_x1"><div role="textbox" contenteditable="true"></div></div></div></form></div></div><aside class="membersWrap_m1"><div class="members_m1">${members}</div></aside></div></div></div></div></div></div></div></div><div class="layerContainer_l1"></div></div>
<script>
window.runChurn = async () => {
  const frame = () => new Promise(r => requestAnimationFrame(() => r()));
  const imgs = [...document.querySelectorAll("img")];
  const acts = [...document.querySelectorAll(".activity_m1")];
  const list = document.querySelector("ol[data-list-id='chat-messages']");
  const rows = [...document.querySelectorAll(".link_c1, .interactive_d1, .member_m1")];
  let next = 1000;
  for (let i = 0; i < 400; i++) {
    for (let s = 0; s < 6; s++) imgs[(i * 7 + s * 13) % imgs.length].src = "data:," + (i * 10 + s);
    acts[(i * 3) % acts.length].textContent = i % 2 ? "Playing a game" : "Idle";
    acts[(i * 5 + 1) % acts.length].textContent = "Listening " + i;
    rows[(i * 11) % rows.length].classList.toggle("selected_z1");
    if (i % 4 === 0) { const li = list.firstElementChild.cloneNode(true); li.id = "chat-messages-1-" + (next++); list.append(li); list.firstElementChild.remove(); }
    if (i % 20 === 0) document.querySelectorAll(".pill_g1")[i % 60].classList.toggle("unread_g1");
    getComputedStyle(document.body).color; document.body.offsetHeight;
    await frame();
  }
  return true;
};
document.title = "Solcord style churn ready";
</script></body></html>`;
const page = join(output, `${label}.html`);
writeFileSync(page, html);
const browser = process.env.SOLCORD_UI_BROWSER || ["C:/Program Files/Google/Chrome/Application/chrome.exe", "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe", "/usr/bin/chromium", "/usr/bin/google-chrome"].find(existsSync);
if (!browser) throw new Error("No supported Chromium executable; set SOLCORD_UI_BROWSER.");
const profile = join(output, `profile-${label}`);
mkdirSync(profile, {recursive: true});
const child = spawn(browser, ["--headless=new", "--disable-gpu", "--disable-extensions", "--no-first-run", "--no-default-browser-check", "--proxy-server=http://127.0.0.1:9", `--user-data-dir=${profile}`, "--remote-debugging-port=0", "--window-size=1600,1000", pathToFileURL(page).href], {windowsHide: true, stdio: "ignore"});
const delay = (ms: number) => new Promise(r => setTimeout(r, ms));
try {
    let port = 0;
    for (let i = 0; i < 200 && !port; i++) {
        try {port = Number(readFileSync(join(profile, "DevToolsActivePort"), "utf8").split("\n")[0]);}
        catch {await delay(50);}
    }
    const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json() as Array<{url: string; webSocketDebuggerUrl: string;}>;
    const target = targets.find(t => t.url === pathToFileURL(page).href)!;
    const socket = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise(r => socket.addEventListener("open", r, {once: true}));
    let seq = 0; const pending = new Map<number,(v: any) => void>();
    socket.addEventListener("message", e => {const m = JSON.parse(String(e.data)); pending.get(m.id)?.(m.result); pending.delete(m.id);});
    const call = (method: string, params: object = {}) => new Promise<any>(r => {const n = ++seq; pending.set(n, r); socket.send(JSON.stringify({id: n, method, params}));});
    for (let i = 0; i < 200; i++) {const t = await call("Runtime.evaluate", {expression: "document.title", returnByValue: true}); if (t.result?.value?.includes("ready")) break; await delay(50);}
    await call("Performance.enable");
    const metrics = async () => Object.fromEntries((await call("Performance.getMetrics")).metrics.map((m: {name: string; value: number;}) => [m.name, m.value]));
    const before = await metrics();
    await call("Runtime.evaluate", {expression: "window.runChurn()", awaitPromise: true});
    const after = await metrics();
    const delta = (key: string) => Math.round((after[key] - before[key]) * 1000 * 10) / 10;
    const result = {label, recalcStyleMs: delta("RecalcStyleDuration"), layoutMs: delta("LayoutDuration"), scriptMs: delta("ScriptDuration"), taskMs: delta("TaskDuration"), recalcStyleCount: after.RecalcStyleCount - before.RecalcStyleCount};
    writeFileSync(join(output, `${label}.json`), JSON.stringify(result, null, 2));
    console.log(JSON.stringify(result));
    socket.close();
}
finally {
    // Only the fresh headless child above belongs to this benchmark.
    if (child.exitCode === null) child.kill();
}
