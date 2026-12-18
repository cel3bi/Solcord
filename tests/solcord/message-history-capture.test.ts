// SPDX-License-Identifier: Apache-2.0

import {describe, expect, test} from "bun:test";

import {createTimelineRuntimeFixture} from "../fixtures/solcord-timeline-runtime";
import {defaultTimelinePolicy, normalizeSolcordDocument} from "../../src/betterdiscord/modules/solcord/store";
import {timelineChannelScope} from "../../src/betterdiscord/modules/solcord/message-timeline";

const SERVER = {id: "300", type: 0, guild_id: "900"};
const otherPerson = {id: "222", username: "someone-else", bot: false};

function message(id: string, channelId: string, content: string) {
    return {id, channel_id: channelId, content, author: otherPerson, mentions: []};
}

describe("Message History capture", () => {
    test("is on by default, including deleted and edited server messages", () => {
        const policy = defaultTimelinePolicy();
        expect(policy.enabled).toBeTrue();
        expect(policy.serverChanges).toBeTrue();
        const fresh = normalizeSolcordDocument({});
        expect(fresh.timelinePolicy.enabled).toBeTrue();
        expect(fresh.modules["message-timeline"].enabled).toBeTrue();
        expect(timelineChannelScope(SERVER, policy)).toBe("changes");
        expect(timelineChannelScope({id: "200", type: 1}, policy)).toBe("full");
        expect(timelineChannelScope(SERVER, {...policy, serverChanges: false})).toBeUndefined();
        expect(timelineChannelScope(SERVER, {...policy, enabled: false})).toBeUndefined();
    });

    test("an untouched earlier policy moves to on once; a customized or later choice is kept", () => {
        const untouched = normalizeSolcordDocument({schemaVersion: 10, timelinePolicy: {enabled: false, scope: "dm-only", serverChannelIds: [], retention: "7-days", content: "text-only"}});
        expect(untouched.schemaVersion).toBe(11);
        expect(untouched.timelinePolicy.enabled).toBeTrue();
        expect(untouched.modules["message-timeline"].enabled).toBeTrue();

        const customized = normalizeSolcordDocument({schemaVersion: 10, timelinePolicy: {enabled: false, scope: "dm-only", serverChannelIds: [], retention: "30-days", content: "text-only"}});
        expect(customized.timelinePolicy.enabled).toBeFalse();
        expect(customized.modules["message-timeline"].enabled).toBeFalse();

        const turnedOffLater = normalizeSolcordDocument({schemaVersion: 11, timelinePolicy: {enabled: false, scope: "dm-only", serverChannelIds: [], retention: "7-days", content: "text-only"}});
        expect(turnedOffLater.timelinePolicy.enabled).toBeFalse();
    });

    test("a server message someone else deletes is kept from the copy Discord had loaded", async () => {
        const fixture = createTimelineRuntimeFixture({interceptors: true, channels: {300: SERVER}});
        try {
            await fixture.start();
            await fixture.settle();
            const original = message("500", "300", "meet at six");
            fixture.load(original);
            fixture.dispatchLikeDiscord("MESSAGE_CREATE", {channelId: "300", message: original});
            // Ordinary server messages are not saved.
            expect(fixture.journal.has("500")).toBeFalse();

            fixture.dispatchLikeDiscord("MESSAGE_DELETE", {id: "500", channelId: "300"});
            const saved = fixture.journal.snapshot().find(record => record.messageId === "500");
            expect(saved?.content).toBe("meet at six");
            expect(saved?.authorId).toBe("222");
            expect(saved?.deletedAt).toBeDefined();
            await fixture.settle();
            expect(fixture.appended.flatMap(batch => batch.events).map(event => event.kind)).toEqual(["create", "delete"]);
        }
        finally {fixture.dispose();}
    });

    test("a server edit keeps the earlier text; an update that changes no text keeps nothing", async () => {
        const fixture = createTimelineRuntimeFixture({interceptors: true, channels: {300: SERVER}});
        try {
            await fixture.start();
            await fixture.settle();
            fixture.load(message("501", "300", "first wording"));
            fixture.dispatchLikeDiscord("MESSAGE_UPDATE", {message: message("501", "300", "second wording")});
            const edited = fixture.journal.snapshot().find(record => record.messageId === "501");
            expect(edited?.content).toBe("second wording");
            expect(edited?.edits.map(edit => edit.content)).toEqual(["first wording"]);

            fixture.load(message("502", "300", "a link"));
            fixture.dispatchLikeDiscord("MESSAGE_UPDATE", {message: {id: "502", channel_id: "300", embeds: []}});
            fixture.dispatchLikeDiscord("MESSAGE_UPDATE", {message: message("502", "300", "a link")});
            expect(fixture.journal.has("502")).toBeFalse();
        }
        finally {fixture.dispose();}
    });

    test("bulk deletions in a server keep every loaded message", async () => {
        const fixture = createTimelineRuntimeFixture({interceptors: true, channels: {300: SERVER}});
        try {
            await fixture.start();
            await fixture.settle();
            fixture.load(message("510", "300", "one"));
            fixture.load(message("511", "300", "two"));
            fixture.dispatchLikeDiscord("MESSAGE_DELETE_BULK", {channelId: "300", ids: ["510", "511", "512"]});
            const purged = fixture.journal.snapshot().filter(record => record.purged);
            expect(purged.map(record => record.content).sort()).toEqual(["one", "two"]);
            expect(fixture.journal.has("512")).toBeFalse();
        }
        finally {fixture.dispose();}
    });

    test("a DM message loaded from history is kept when deleted, though Discord drops it before subscribers run", async () => {
        const fixture = createTimelineRuntimeFixture({interceptors: true});
        try {
            await fixture.start();
            await fixture.settle();
            fixture.load(message("520", "200", "loaded from history"));
            fixture.dispatchLikeDiscord("MESSAGE_DELETE", {id: "520", channelId: "200"});
            expect(fixture.journal.snapshot().find(record => record.messageId === "520")?.content).toBe("loaded from history");
        }
        finally {fixture.dispose();}
    });

    test("a DM opened before its messages load is saved once they arrive", async () => {
        const fixture = createTimelineRuntimeFixture({interceptors: true});
        try {
            await fixture.start();
            await fixture.settle();
            expect(fixture.journal.status().records).toBe(0);
            fixture.load(message("540", "200", "arrived with the history"));
            fixture.dispatchLikeDiscord("LOAD_MESSAGES_SUCCESS", {channelId: "200"});
            expect(fixture.journal.snapshot().find(record => record.messageId === "540")?.content).toBe("arrived with the history");
        }
        finally {fixture.dispose();}
    });

    test("server changes are skipped when that setting is off, and the interceptor leaves with the feature", async () => {
        const fixture = createTimelineRuntimeFixture({interceptors: true, channels: {300: SERVER}, policy: {serverChanges: false}});
        await fixture.start();
        await fixture.settle();
        fixture.load(message("530", "300", "not kept"));
        fixture.dispatchLikeDiscord("MESSAGE_DELETE", {id: "530", channelId: "300"});
        expect(fixture.journal.has("530")).toBeFalse();
        expect(fixture.interceptors.length).toBe(1);
        fixture.dispose();
        expect(fixture.interceptors.length).toBe(0);
    });
});
