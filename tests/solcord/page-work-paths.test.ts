// SPDX-License-Identifier: Apache-2.0

import {afterEach, describe, expect, test} from "bun:test";

import {SolcordDisposalScope} from "../../src/betterdiscord/modules/solcord/disposal";
import {SolcordNativeSuiteController} from "../../src/betterdiscord/modules/solcord/native-suite";

const owned: Array<{controller: SolcordNativeSuiteController; scope: SolcordDisposalScope; root: HTMLElement;}> = [];
const settle = () => new Promise<void>(resolve => setTimeout(resolve, 60));

/** Counts page-wide searches whose selector contains `marker`. */
function countPageSearches(marker: string) {
    const original = document.querySelectorAll.bind(document);
    let count = 0;
    document.querySelectorAll = ((selector: string) => {
        if (selector.includes(marker)) count++;
        return original(selector);
    }) as typeof document.querySelectorAll;
    return {count: () => count, reset: () => {count = 0;}, restore: () => {document.querySelectorAll = original;}};
}

afterEach(() => {
    for (const {controller, scope, root} of owned.splice(0)) {
        controller.dispose();
        scope.dispose();
        root.remove();
    }
});

describe("Solcord additions fit the space Discord gives them", () => {
    test("the hover gutter and the (edited) label keep Discord's text; only the message header gets the full date", () => {
        // Markup as Discord renders it: header time, the grouped-message gutter time, and the "(edited)" label.
        const root = document.createElement("div");
        root.innerHTML = `<div class="message_a cozyMessage_a"><div class="contents_a"><h3 class="header_a"><span class="timestamp_a timestampInline_a"><time datetime="2026-12-04T18:22:50.000Z">Today at 12:22 PM</time></span></h3><div class="markup_a messageContent_a">hello<span class="timestamp_a"><time datetime="2026-12-04T18:23:39.000Z"><span class="edited_a">(edited)</span></time></span></div></div></div>
            <div class="message_a cozyMessage_a"><div class="contents_a"><span class="latin24CompactTimeStamp_a timestamp_a timestampVisibleOnHover_a alt_a"><span><time datetime="2026-12-04T18:23:02.000Z"><i class="separator_a" aria-hidden="true">[</i>12:23 PM<i class="separator_a" aria-hidden="true">]</i></time></span></span></div></div>`;
        document.body.append(root);
        const scope = new SolcordDisposalScope();
        const controller = new SolcordNativeSuiteController(scope, {CompleteTimestamps: true}, {composerPreferences: {counterWarningPercent: 80, timestampFormat: "full"}});
        owned.push({controller, scope, root});
        controller.start();
        const [header, edited, gutter] = [...root.querySelectorAll("time")];
        expect(header.textContent).toContain("2026");
        expect(edited.textContent).toBe("(edited)");
        expect(edited.title).toContain("2026");
        expect(gutter.textContent).toBe("[12:23 PM]");
        expect(gutter.title).toContain("2026");
    });

    test("the character count sits in the composer's button row and stays out of popouts", () => {
        const root = document.createElement("div");
        root.innerHTML = `<form><div class="channelTextArea_a"><div class="scrollableContainer_a"><div class="inner_a"><div class="textArea_a"><div role="textbox" contenteditable="true">hello</div></div><div class="buttons_a"><button type="button">Emoji</button></div></div></div></div></form>
            <div role="dialog"><div class="container_a channelTextArea_a inlineContainer_a"><div class="inner_a"><div role="textbox" contenteditable="true"></div><div class="buttons_a"><button type="button">Emoji</button></div></div></div></div>`;
        document.body.append(root);
        const scope = new SolcordDisposalScope();
        const controller = new SolcordNativeSuiteController(scope, {CharCounter: true}, {});
        owned.push({controller, scope, root});
        controller.start();
        const counters = root.querySelectorAll<HTMLElement>("[data-solcord-composer-count]");
        expect(counters).toHaveLength(1);
        expect(counters[0].parentElement?.className).toBe("buttons_a");
        expect(counters[0].dataset.placement).toBe("buttons");
        expect(counters[0].textContent).toBe("5 / 2,000");
        expect(root.querySelector("[role='dialog'] [data-solcord-composer-count]")).toBeNull();
    });
});

describe("Solcord page work stays local to what changed", () => {
    test("a speaker change repaints the drawn voice badges without searching the page; a roster change searches again", () => {
        const root = document.createElement("div");
        root.innerHTML = `<div class="panels_test"></div><div data-list-item-id="members-777___555" data-user-id="555">Ada</div><div data-list-item-id="members-777___666" data-user-id="666">Lin</div>`;
        document.body.append(root);
        let participants = ["555", "666"];
        let speakers = ["555"];
        let notify = () => {};
        const scope = new SolcordDisposalScope();
        const controller = new SolcordNativeSuiteController(scope, {VoiceActivity: true}, {
            currentCall: () => ({channelId: "777", connectedAt: Date.now(), participantCount: participants.length, speakerCount: speakers.length, viewerCount: 0, participantIds: participants, speakerIds: speakers}),
            subscribeCall: listener => {notify = listener; return () => {};},
            voiceActivityAvailable: true
        });
        owned.push({controller, scope, root});
        controller.start();
        const badge = (userId: string) => root.querySelector<HTMLElement>(`[data-user-id='${userId}'] [data-solcord-voice-presence]`);
        expect(badge("555")?.dataset.solcordVoicePresence).toBe("speaking");
        expect(badge("666")?.dataset.solcordVoicePresence).toBe("connected");

        const searches = countPageSearches("[data-user-id]");
        try {
            const drawn = badge("666");
            speakers = ["666"];
            notify();
            expect(searches.count()).toBe(0);
            expect(badge("555")?.dataset.solcordVoicePresence).toBe("connected");
            expect(badge("666")?.dataset.solcordVoicePresence).toBe("speaking");
            expect(badge("666")?.textContent).toBe("Speaking");
            expect(badge("666")).toBe(drawn);

            participants = ["555"];
            speakers = [];
            notify();
            expect(searches.count()).toBe(1);
            expect(badge("666")).toBeNull();
            expect(badge("555")?.dataset.solcordVoicePresence).toBe("connected");
        }
        finally {searches.restore();}
    });

    test("a redrawn DM row is relabelled on its own; the rest of the list is not searched again", async () => {
        const root = document.createElement("div");
        root.innerHTML = `<nav data-list-id="guildsnav"><div data-list-item-id="guildsnav___222"><a href="/channels/222/333" aria-label="Workshop">Workshop</a></div></nav>
            <div data-list-id="private-channels-uid_1"><ul>
                <li data-list-item-id="private-channels-uid_1___111"><a href="/channels/@me/111">Ada</a></li>
                <li data-list-item-id="private-channels-uid_1___112"><a href="/channels/@me/112">Lin</a></li>
            </ul></div>`;
        document.body.append(root);
        const scope = new SolcordDisposalScope();
        const controller = new SolcordNativeSuiteController(scope, {PinDMs: true, EditServers: true}, {
            peopleState: {pinnedDmIds: ["111"], hiddenGuildIds: [], guildAliases: {222: "My workspace"}, favoriteFriendIds: [], hiddenFriendIds: []},
            pinPrivateChannels: () => () => {}
        });
        owned.push({controller, scope, root});
        controller.start();
        const row = (id: string) => root.querySelector<HTMLElement>(`[data-list-item-id='private-channels-uid_1___${id}']`)!;
        expect(row("111").dataset.solcordPinnedDm).toBe("true");
        expect(root.querySelector("[data-solcord-guild-alias]")?.getAttribute("aria-label")).toBe("My workspace");

        const searches = countPageSearches("a[href^='/channels/']");
        try {
            // Discord redraws the pinned row as a new element.
            const redrawn = document.createElement("li");
            redrawn.dataset.listItemId = "private-channels-uid_1___111";
            redrawn.innerHTML = `<a href="/channels/@me/111">Ada</a>`;
            row("111").replaceWith(redrawn);
            await settle();
            expect(searches.count()).toBe(0);
            expect(row("111")).toBe(redrawn);
            expect(redrawn.dataset.solcordPinnedDm).toBe("true");
            expect(row("112").dataset.solcordPinnedDm).toBeUndefined();
            expect(root.querySelector("[data-solcord-guild-alias]")?.getAttribute("aria-label")).toBe("My workspace");
        }
        finally {searches.restore();}

        // Turning the features off restores Discord's own rows.
        controller.dispose();
        expect(row("111").dataset.solcordPinnedDm).toBeUndefined();
        expect(root.querySelector("[data-solcord-guild-alias]")).toBeNull();
        expect(root.querySelector("a[href='/channels/222/333']")?.getAttribute("aria-label")).toBe("Workshop");
    });
});
