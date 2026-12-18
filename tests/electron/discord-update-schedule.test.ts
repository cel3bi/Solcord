// SPDX-License-Identifier: Apache-2.0

import {describe, expect, test} from "bun:test";

import {scheduleDiscordUpdateChecks} from "../../src/electron/main/discord-update-schedule";

function harness(results: string[], options: {watchThrows?: boolean;} = {}) {
    const timers = new Map<number,() => void>();
    const repeats = new Map<number,() => void>();
    let next = 0;
    let listener: ((event: string, name: string | null) => void) | undefined;
    let closed = false;
    const recorded: string[] = [];
    const stop = scheduleDiscordUpdateChecks({
        root: "C:/Discord",
        check: () => results.shift() ?? "same-version",
        record: (trigger, result) => {recorded.push(`${trigger}:${result}`);},
        fallbackMs: 900_000,
        settleMs: 65_000,
        watch: (_root, callback) => {
            if (options.watchThrows) throw new Error("no watch");
            listener = callback;
            return {close() {closed = true;}};
        },
        setTimer: callback => {timers.set(++next, callback); return next;},
        clearTimer: handle => {timers.delete(handle as number);},
        setRepeat: callback => {repeats.set(++next, callback); return next;},
        clearRepeat: handle => {repeats.delete(handle as number);}
    });
    const fireTimers = () => {
        for (const [id, callback] of [...timers]) {
            timers.delete(id);
            callback();
        }
    };
    return {stop, timers, repeats, recorded, fireTimers, emit: (name: string | null) => listener?.("rename", name), closed: () => closed};
}

describe("checks for a staged Discord version", () => {
    test("a new version folder schedules one check after it settles, and attaching stops everything", () => {
        const {timers, repeats, recorded, fireTimers, emit, closed} = harness(["not-ready", "migrated"]);
        emit("app-1.0.9275");
        emit(".app-1.0.9275.installing");
        expect(timers.size).toBe(1);
        fireTimers();
        expect(recorded).toEqual(["watch:not-ready"]);
        expect(timers.size).toBe(1);
        fireTimers();
        expect(recorded).toEqual(["watch:not-ready", "settle:migrated"]);
        expect(timers.size).toBe(0);
        expect(repeats.size).toBe(0);
        expect(closed()).toBeTrue();
    });

    test("other files in Discord's folder are ignored, and the slow fallback still checks", () => {
        const {timers, repeats, recorded, emit} = harness(["same-version"]);
        emit("Update.exe");
        emit("packages");
        emit(null);
        expect(timers.size).toBe(0);
        expect(repeats.size).toBe(1);
        [...repeats.values()][0]();
        expect(recorded).toEqual(["check:same-version"]);
    });

    test("without a folder watch the fallback keeps running, and stopping is safe twice", () => {
        const {repeats, stop} = harness([], {watchThrows: true});
        expect(repeats.size).toBe(1);
        stop();
        stop();
        expect(repeats.size).toBe(0);
    });
});
