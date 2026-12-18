// SPDX-License-Identifier: Apache-2.0

import {describe, expect, test} from "bun:test";
import {readFileSync} from "node:fs";
import {resolve} from "node:path";

import {removeCostlyDiscordRules, SOLCORD_COSTLY_DISCORD_RULES} from "../../src/betterdiscord/modules/solcord/discord-css-fixes";

const root = resolve(import.meta.dir, "../..");

describe("Discord's costly stylesheet rule", () => {
    test("removes only the rules that restyle the whole app", () => {
        const style = document.createElement("style");
        style.textContent = ".a_1{color:red}\n.app_x:has(.gameOption_abc:hover) .layer_y{opacity:.9}\n.b_2{color:blue}";
        document.head.append(style);
        const sheet = style.sheet as CSSStyleSheet;
        expect(sheet.cssRules.length).toBe(3);
        expect(removeCostlyDiscordRules(sheet)).toBe(1);
        expect([...sheet.cssRules].map(rule => (rule as CSSStyleRule).selectorText)).toEqual([".a_1", ".b_2"]);
        expect(removeCostlyDiscordRules(sheet)).toBe(0);
        style.remove();
    });

    test("names only narrow patterns", () => {
        for (const pattern of SOLCORD_COSTLY_DISCORD_RULES) expect(pattern.startsWith(":has(.")).toBe(true);
    });
});

describe("Theme Attributes message grouping", () => {
    const source = readFileSync(resolve(root, "src/betterdiscord/builtins/general/themeattributes.tsx"), "utf8");

    test("keeps Discord's key on each message wrapper and publishes grouping without a fresh context value", () => {
        expect(source).toContain("<MessageGroupingEvents key={element.key}");
        expect(source).not.toContain("value={{last, first}}");
        expect(source).toContain("node.setAttribute(\"data-message-group-start\"");
    });
});

describe("Call Context store bursts", async () => {
    const {subscribeSolcordChangeStores} = await import("../../src/betterdiscord/modules/solcord/native-suite");
    const {SolcordDisposalScope} = await import("../../src/betterdiscord/modules/solcord/disposal");
    const frame = () => new Promise(done => requestAnimationFrame(() => done(undefined)));
    const store = () => {
        const listeners = new Set<() => void>();
        return {addChangeListener: (listener: () => void) => {listeners.add(listener);}, removeChangeListener: (listener: () => void) => {listeners.delete(listener);}, emit: () => {for (const listener of listeners) listener();}};
    };

    test("several stores reacting to one change run the listener once per frame", async () => {
        const voice = store();
        const speaking = store();
        let runs = 0;
        const release = subscribeSolcordChangeStores(new SolcordDisposalScope(), [voice, speaking], () => {runs++;}, {coalesce: "frame"});
        voice.emit();
        speaking.emit();
        speaking.emit();
        expect(runs).toBe(0);
        await frame();
        expect(runs).toBe(1);
        voice.emit();
        release();
        await frame();
        expect(runs).toBe(1);
    });
});
