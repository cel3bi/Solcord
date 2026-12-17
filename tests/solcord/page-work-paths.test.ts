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
