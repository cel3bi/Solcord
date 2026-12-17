// SPDX-License-Identifier: Apache-2.0

import {describe, expect, mock, test} from "bun:test";

mock.module("@modules/discordmodules", () => ({"default": {}}));
mock.module("@webpack", () => ({getByKeys: () => undefined}));
const {default: RealPatcher, onPatchCallbackFailure} = await import("../../src/betterdiscord/modules/patcher");
type Callback = (...args: any[]) => unknown;
// The tests drive the patcher with loosely typed callbacks.
const Patcher = RealPatcher as unknown as {
    before(caller: string, module: object, key: string, callback: Callback): () => void;
    instead(caller: string, module: object, key: string, callback: Callback): () => void;
    after(caller: string, module: object, key: string, callback: Callback): () => void;
    unpatchAll(caller: string): void;
};

describe("Patcher's call path", () => {
    test("runs before, instead and after in order, and follows patches added or removed between calls", () => {
        const calls: string[] = [];
        const target = {greet(name: string) {calls.push(`original:${name}`); return `hi ${name}`;}};
        const releaseBefore = Patcher.before("Survey", target, "greet", (_thisObject: unknown, args: unknown[]) => {calls.push(`before:${args[0]}`);});
        Patcher.instead("Survey", target, "greet", (_thisObject: unknown, args: unknown[], original: (...a: unknown[]) => unknown) => {calls.push("instead"); return `${original(...args)}!`;});
        Patcher.after("Survey", target, "greet", (_thisObject: unknown, _args: unknown[], result: unknown) => {calls.push("after"); return `${result}?`;});
        expect(target.greet("ada")).toBe("hi ada!?");
        expect(calls).toEqual(["before:ada", "instead", "original:ada", "after"]);
        calls.length = 0;
        releaseBefore();
        Patcher.after("Survey", target, "greet", (_thisObject: unknown, _args: unknown[], result: unknown) => `${result}#`);
        expect(target.greet("bo")).toBe("hi bo!?#");
        expect(calls).toEqual(["instead", "original:bo", "after"]);
        Patcher.unpatchAll("Survey");
        calls.length = 0;
        expect(target.greet("cy")).toBe("hi cy");
        expect(calls).toEqual(["original:cy"]);
    });

    test("a patch that removes itself during a call does not disturb the others", () => {
        const target = {value() {return 1;}};
        let release: () => void = () => {};
        release = Patcher.after("Survey", target, "value", (_thisObject: unknown, _args: unknown[], result: unknown) => {release(); return (result as number) + 10;});
        Patcher.after("Survey", target, "value", (_thisObject: unknown, _args: unknown[], result: unknown) => (result as number) + 100);
        expect(target.value()).toBe(111);
        expect(target.value()).toBe(101);
        Patcher.unpatchAll("Survey");
    });

    test("a throwing patch is reported to its owner while the call and the other patches still work", () => {
        const reports: string[] = [];
        onPatchCallbackFailure(caller => {reports.push(caller);});
        try {
            const target = {value() {return 1;}};
            Patcher.after("Broken Plugin", target, "value", () => {throw new Error("broken");});
            Patcher.after("Working Plugin", target, "value", (_thisObject: unknown, _args: unknown[], result: unknown) => (result as number) + 1);
            expect(target.value()).toBe(2);
            expect(target.value()).toBe(2);
            expect(reports).toEqual(["Broken Plugin", "Broken Plugin"]);
        }
        finally {
            onPatchCallbackFailure(undefined);
            Patcher.unpatchAll("Broken Plugin");
            Patcher.unpatchAll("Working Plugin");
        }
    });
});
