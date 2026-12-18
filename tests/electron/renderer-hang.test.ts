// SPDX-License-Identifier: Apache-2.0

import {describe, expect, test} from "bun:test";
import {EventEmitter} from "node:events";

import {watchRendererHang} from "../../src/electron/main/modules/renderer-hang";

function harness(answer: boolean) {
    const window = Object.assign(new EventEmitter(), {destroyed: false, isDestroyed() {return this.destroyed;}});
    const timers = new Map<number,() => void>();
    let next = 0;
    let asked = 0;
    let reloads = 0;
    watchRendererHang(window, {
        ask: async () => {asked++; return answer;},
        reloadWithoutSolcord: () => {reloads++;},
        setTimer: callback => {timers.set(++next, callback); return next;},
        clearTimer: handle => {timers.delete(handle as number);}
    });
    const fire = async () => {
        for (const [id, callback] of [...timers]) {
            timers.delete(id);
            callback();
        }
        await Promise.resolve();
        await Promise.resolve();
    };
    return {window, timers, fire, asked: () => asked, reloads: () => reloads};
}

describe("a renderer that stops responding", () => {
    test("asks once after the delay and reloads without Solcord only when chosen", async () => {
        const {window, timers, fire, asked, reloads} = harness(true);
        window.emit("unresponsive");
        window.emit("unresponsive");
        expect(timers.size).toBe(1);
        await fire();
        expect(asked()).toBe(1);
        expect(reloads()).toBe(1);
    });

    test("recovering before the delay cancels the question", async () => {
        const {window, timers, fire, asked} = harness(true);
        window.emit("unresponsive");
        window.emit("responsive");
        expect(timers.size).toBe(0);
        await fire();
        expect(asked()).toBe(0);
    });

    test("keeping waiting changes nothing, and a closed window is left alone", async () => {
        const waiting = harness(false);
        waiting.window.emit("unresponsive");
        await waiting.fire();
        expect(waiting.asked()).toBe(1);
        expect(waiting.reloads()).toBe(0);

        const closed = harness(true);
        closed.window.emit("unresponsive");
        closed.window.destroyed = true;
        await closed.fire();
        expect(closed.asked()).toBe(0);
    });
});
