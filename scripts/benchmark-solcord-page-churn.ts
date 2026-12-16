// SPDX-License-Identifier: Apache-2.0
/**
 * Replays Discord-like page churn (avatar swaps, arriving messages, presence text,
 * timestamps, speaking changes) against the native suite with a typical feature set
 * and measures the CPU time Solcord's own observers, frame callbacks, microtasks and
 * call listeners spend. An optional second module path (for example a previous
 * release's native-suite.ts in a git worktree) is measured under identical churn.
 *
 * Usage: bun scripts/benchmark-solcord-page-churn.ts <absolute-output-dir> [native-suite.ts to measure] [label]
 * Run each build in its own process so neither inherits the other's warm caches.
 *
 * Runs in Happy DOM, whose selector engine is JavaScript, so absolute times are
 * larger than in Chromium; the comparison between builds under the same churn is
 * the meaningful number.
 */
import {mkdirSync, writeFileSync} from "node:fs";
import {isAbsolute, resolve} from "node:path";

const output = process.argv[2];
// An empty argument means this checkout, so a label can still follow it.
const modulePath = process.argv[3] || undefined;
const label = process.argv[4] ?? (modulePath ? "baseline" : "current");
if (!output || !isAbsolute(output)) throw new Error("Provide an absolute output directory.");
mkdirSync(output, {recursive: true});

const {GlobalRegistrator} = await import("@happy-dom/global-registrator");
GlobalRegistrator.register();
Bun.plugin({
    name: "solcord-css-text",
    setup(build) {
        build.onLoad({filter: /\.css$/}, async ({path}) => ({contents: `export default ${JSON.stringify(await Bun.file(path).text())};`, loader: "js"}));
    }
});

interface Totals {observerMs: number; observerCalls: number; frameMs: number; frameCalls: number; microtaskMs: number; microtaskCalls: number; callMs: number; callUpdates: number;}
const totals: Totals = {observerMs: 0, observerCalls: 0, frameMs: 0, frameCalls: 0, microtaskMs: 0, microtaskCalls: 0, callMs: 0, callUpdates: 0};
let measuring = false;
const timed = (key: "observer" | "frame" | "microtask", work: () => void) => {
    if (!measuring) return work();
    const start = performance.now();
    try {work();}
    finally {
        totals[`${key}Ms`] += performance.now() - start;
        totals[`${key}Calls`]++;
    }
};
const NativeObserver = globalThis.MutationObserver;
class TimedObserver extends NativeObserver {
    constructor(callback: MutationCallback) {super((records, observer) => timed("observer", () => callback(records, observer)));}
}
globalThis.MutationObserver = TimedObserver;
window.MutationObserver = TimedObserver;
const nativeFrame = globalThis.requestAnimationFrame.bind(globalThis);
globalThis.requestAnimationFrame = (callback: FrameRequestCallback) => nativeFrame(time => timed("frame", () => callback(time)));
window.requestAnimationFrame = globalThis.requestAnimationFrame;
const nativeMicrotask = globalThis.queueMicrotask.bind(globalThis);
globalThis.queueMicrotask = (callback: VoidFunction) => nativeMicrotask(() => timed("microtask", callback));

const GUILDS = 60, DMS = 40, MESSAGES = 150, MEMBERS = 100, FRAMES = 400;
const id = (prefix: number, index: number) => String(prefix * 1_000_000 + index);
const avatar = (seed: number) => `https://cdn.example.invalid/avatars/${seed}.webp`;

function buildPage(): void {
    const guilds = Array.from({length: GUILDS}, (_, index) => `<div data-list-item-id="guildsnav___${id(1, index)}"><a href="/channels/${id(1, index)}" aria-label="Server ${index}"><img src="${avatar(index)}"></a></div>`).join("");
    const dms = Array.from({length: DMS}, (_, index) => `<li data-list-item-id="private-channels-uid_1___${id(2, index)}" class="channel_x"><a href="/channels/@me/${id(2, index)}"><img src="${avatar(100 + index)}"><span>Friend ${index}</span></a></li>`).join("");
    const members = Array.from({length: MEMBERS}, (_, index) => `<div class="member_x" data-list-item-id="members-${id(9, 1)}___${id(3, index)}" data-user-id="${id(3, index)}"><img src="${avatar(200 + index)}"><span class="activity">Idle</span></div>`).join("");
    document.body.innerHTML = `<div id="app-mount"><nav class="guilds_x" data-list-id="guildsnav">${guilds}</nav><div class="privateChannels_x" data-list-id="private-channels-uid_1"><ul>${dms}</ul></div><main><ol class="messages_x" data-list-id="chat-messages"></ol><div role="textbox" contenteditable="true"></div></main><aside class="membersWrap_x">${members}</aside><section class="panels_x"><button aria-label="Deafen">D</button></section></div>`;
    for (let index = 0; index < MESSAGES; index++) appendMessage(index);
}

function appendMessage(index: number): void {
    const list = document.querySelector("ol[data-list-id='chat-messages']")!;
    const message = document.createElement("li");
    message.id = `chat-messages-${id(9, 1)}-${id(4, index)}`;
    message.dataset.listItemId = `chat-messages___chat-messages-${id(9, 1)}-${id(4, index)}`;
    message.innerHTML = `<img class="avatar" src="${avatar(index % MEMBERS)}"><h3><span>Member ${index % MEMBERS}</span><time datetime="${new Date(1_790_000_000_000 + index * 60_000).toISOString()}">Today</time></h3><div class="content">Message ${index} with <a href="/channels/${id(1, 1)}/${id(5, index % 7)}">#channel</a></div>`;
    list.append(message);
}

const frame = () => new Promise<void>(resolveFrame => requestAnimationFrame(() => setTimeout(resolveFrame, 0)));

async function run(runLabel: string, runModule: string) {
    for (const key of Object.keys(totals) as Array<keyof Totals>) totals[key] = 0;
    buildPage();
    const {SolcordNativeSuiteController} = await import(runModule);
    const {SolcordDisposalScope} = await import(resolve(runModule, "../disposal.ts"));
    let notify = () => {};
    let speaking = [id(3, 1)];
    const participants = [id(3, 1), id(3, 2), id(3, 3), id(3, 4), id(3, 5)];
    const scope = new SolcordDisposalScope();
    const addons = {PinDMs: true, ServerHider: true, EditServers: true, ServerDetails: true, CompleteTimestamps: true, CharCounter: true, VoiceActivity: true, CallTimeCounter: true, MessagePeek: true, BetterAnimations: true};
    const controller = new SolcordNativeSuiteController(scope, addons, {
        currentCall: () => ({channelId: id(9, 2), connectedAt: Date.now() - 60_000, participantCount: participants.length, speakerCount: speaking.length, viewerCount: 0, participantIds: participants, speakerIds: speaking}),
        subscribeCall: (listener: () => void) => {notify = listener; return () => {notify = () => {};};},
        voiceActivityAvailable: true,
        currentVoiceContext: () => ({channelId: id(9, 2), guildId: id(1, 1)}),
        peopleState: {pinnedDmIds: [id(2, 3), id(2, 8), id(2, 15)], hiddenGuildIds: [], guildAliases: {[id(1, 4)]: "Studio", [id(1, 9)]: "Home"}, favoriteFriendIds: [], hiddenFriendIds: [], ignoredVoiceChannelIds: [], ignoredVoiceGuildIds: []},
        peopleStatePersistence: "session",
        // A server's details walk its channels and roles in Discord; model that cost.
        guildDetails: (guildId: string) => {let roles = 0; for (let index = 0; index < 400; index++) roles += (Number(guildId.slice(-3)) * index) % 7; return {name: `Server ${guildId.slice(-3)}`, memberCount: 1_000 + roles, channelCount: 40, roleCount: 25, boostCount: 3};},
        dmCategory: () => "friends",
        dmUnreadCount: () => 0,
        loadedChannelMessages: () => [],
        composerPreferences: {counterWarningPercent: 90, timestampFormat: "full"},
        timestampPreferences: {chat: true, embeds: true, markup: true, auditLogs: true, chatTooltips: true, editedTooltips: true, markupTooltips: true},
        motionPolicy: {effectiveMotion: "subtle", ambientEffects: false}
    });
    controller.start();
    for (let settle = 0; settle < 4; settle++) await frame();

    measuring = true;
    const started = performance.now();
    let nextMessage = MESSAGES;
    for (let index = 0; index < FRAMES; index++) {
        // Avatars and emoji swap src constantly (hover, animated avatars, decorations).
        const images = document.querySelectorAll<HTMLImageElement>("img");
        for (let swap = 0; swap < 6; swap++) images[(index * 7 + swap * 13) % images.length].src = avatar(10_000 + index * 10 + swap);
        // Presence and activity text changes in the member list.
        const activities = document.querySelectorAll<HTMLElement>(".activity");
        activities[(index * 3) % activities.length].textContent = index % 2 ? "Playing a game" : "Idle";
        activities[(index * 5 + 1) % activities.length].textContent = `Listening ${index}`;
        // Messages arrive and the oldest leaves the virtualized list.
        if (index % 4 === 0) {
            appendMessage(nextMessage++);
            document.querySelector("ol[data-list-id='chat-messages'] > li")?.remove();
        }
        // Relative timestamps refresh.
        if (index % 5 === 0) document.querySelectorAll("time")[index % MESSAGES]?.setAttribute("datetime", new Date(1_790_000_000_000 + index * 1_000).toISOString());
        // Unread state flips on a server in the rail.
        if (index % 20 === 0) {
            const guild = document.querySelector(`[data-list-item-id='guildsnav___${id(1, index % GUILDS)}']`)!;
            const pill = guild.querySelector(".pill");
            if (pill) pill.remove();
            else guild.insertAdjacentHTML("afterbegin", "<span class=\"pill\"></span>");
        }
        // Voice stores fire on every frame (any server's voice state); who speaks in
        // this call changes on every fourth frame.
        {
            if (index % 4 === 0) speaking = index % 8 === 0 ? [id(3, 1)] : [id(3, 1), id(3, 3)];
            const start = performance.now();
            notify();
            totals.callMs += performance.now() - start;
            totals.callUpdates++;
        }
        await frame();
    }
    const wallMs = performance.now() - started;
    measuring = false;
    const pinned = document.querySelectorAll("[data-solcord-pinned-dm='true']").length;
    const badges = document.querySelectorAll("[data-solcord-voice-presence]").length;
    controller.dispose();
    scope.dispose();
    const solcordMs = totals.observerMs + totals.frameMs + totals.microtaskMs + totals.callMs;
    return {label: runLabel, frames: FRAMES, wallMs, solcordMs, perFrameMs: solcordMs / FRAMES, ...totals, pinnedDms: pinned, presenceBadges: badges};
}

const results = [await run(label, resolve(modulePath ?? resolve(import.meta.dir, "../src/betterdiscord/modules/solcord/native-suite.ts")))];
const report = {
    generatedAt: new Date().toISOString(),
    environment: {runtime: `Bun ${Bun.version}`, dom: "Happy DOM", platform: `${process.platform} ${process.arch}`},
    page: {guilds: GUILDS, dms: DMS, messages: MESSAGES, members: MEMBERS},
    features: ["PinDMs", "ServerHider", "EditServers", "ServerDetails", "CompleteTimestamps", "CharCounter", "VoiceActivity", "CallTimeCounter", "MessagePeek", "BetterAnimations"],
    results,
    nonclaims: ["Happy DOM implements selectors in JavaScript; absolute times exceed Chromium's. Compare builds under the same churn.", "Measures Solcord callbacks only, not Discord's own rendering or style recalculation."]
};
writeFileSync(resolve(output, `page-churn-${label}.json`), `${JSON.stringify(report, null, 2)}\n`);
for (const result of results) console.log(`${result.label}: ${result.solcordMs.toFixed(1)} ms of Solcord work over ${result.frames} frames (${result.perFrameMs.toFixed(3)} ms/frame; observer ${result.observerMs.toFixed(1)}, frames ${result.frameMs.toFixed(1)}, microtasks ${result.microtaskMs.toFixed(1)}, call ${result.callMs.toFixed(1)}); pinned ${result.pinnedDms}, badges ${result.presenceBadges}`);
