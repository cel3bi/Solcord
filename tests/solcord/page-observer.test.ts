// SPDX-License-Identifier: Apache-2.0

import {afterEach, describe, expect, mock, test} from "bun:test";

const warnings: string[] = [];
mock.module("@common/logger", () => ({"default": {warn: (_scope: string, message: string) => {warnings.push(message);}}}));
const {observeSolcordPage, solcordPageObserverState, solcordRecordsChangeChildren} = await import("../../src/betterdiscord/modules/solcord/page-observer");

const settle = () => new Promise(resolve => setTimeout(resolve, 10));
const releases: Array<() => void> = [];

afterEach(() => {
    for (const release of releases.splice(0)) release();
    document.body.innerHTML = "";
    warnings.length = 0;
});

describe("Solcord's shared page observer", () => {
    test("one observer serves every feature, hearing attributes only while one asks for them", async () => {
        const childOnly: string[] = [];
        const withAttributes: string[] = [];
        releases.push(observeSolcordPage(records => {for (const record of records) childOnly.push(record.type);}));
        expect(solcordPageObserverState()).toEqual({subscribers: 1, observing: true, attributes: []});
        const releaseAttributes = observeSolcordPage(records => {for (const record of records) withAttributes.push(record.type);}, {attributes: ["src", "datetime"]});
        expect(solcordPageObserverState()).toEqual({subscribers: 2, observing: true, attributes: ["datetime", "src"]});
        const image = document.createElement("img");
        document.body.append(image);
        await settle();
        image.setAttribute("src", "data:,1");
        image.setAttribute("alt", "ignored");
        await settle();
        expect(childOnly).toEqual(["childList", "attributes"]);
        expect(withAttributes).toEqual(["childList", "attributes"]);
        releaseAttributes();
        expect(solcordPageObserverState()).toEqual({subscribers: 1, observing: true, attributes: []});
        image.setAttribute("src", "data:,2");
        await settle();
        expect(childOnly).toEqual(["childList", "attributes"]);
    });

    test("a subscriber that throws is reported and never stops the others", async () => {
        const heard: number[] = [];
        releases.push(observeSolcordPage(() => {throw new TypeError("broken feature");}));
        releases.push(observeSolcordPage(records => {heard.push(records.length);}));
        document.body.append(document.createElement("div"));
        await settle();
        expect(heard).toEqual([1]);
        expect(warnings.some(message => message.includes("TypeError"))).toBeTrue();
    });

    test("stops observing when the last feature leaves, and helps child-list-only features ignore attributes", async () => {
        const release = observeSolcordPage(() => {});
        release();
        release();
        expect(solcordPageObserverState()).toEqual({subscribers: 0, observing: false, attributes: []});
        expect(solcordRecordsChangeChildren([{type: "attributes"} as MutationRecord])).toBeFalse();
        expect(solcordRecordsChangeChildren([{type: "attributes"} as MutationRecord, {type: "childList"} as MutationRecord])).toBeTrue();
    });
});
