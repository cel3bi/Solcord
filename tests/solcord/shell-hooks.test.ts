// SPDX-License-Identifier: Apache-2.0

import {afterEach, describe, expect, test} from "bun:test";
import {readFileSync} from "node:fs";
import {resolve} from "node:path";
import postcss from "postcss";

import {SolcordDisposalScope} from "../../src/betterdiscord/modules/solcord/disposal";
import {SOLCORD_SHELL_REGIONS, SolcordShellHooks, type SolcordShellHookOptions, type SolcordShellHooksAdapter} from "../../src/betterdiscord/modules/solcord/shell-hooks";
import {normalizeSolcordProductPreferences, solcordShellHooksWanted} from "../../src/common/solcord/product";
import {windowMaterial} from "../../src/electron/main/modules/window-material";

const root = resolve(import.meta.dir, "../..");
const settle = () => new Promise(resolveSettle => setTimeout(resolveSettle, 40));
const scopes: SolcordDisposalScope[] = [];

function page(): void {
    document.body.innerHTML = `
        <div class="sidebar_s1">
            <nav class="guilds_g1 wrapper_g1"></nav>
            <div class="sidebarList_c1"><header><h2>Server</h2></header><ul></ul></div>
            <section class="panels_p1"></section>
        </div>
        <div class="page_p2"><div class="chat_x1">
            <section class="subtitleContainer_x1"><h1>general</h1></section>
            <div class="content_x1">
                <main class="chatContent_x1"><ol data-list-id="chat-messages">
                    ${row(10, "2026-12-16T09:41:00Z")}
                    ${row(11, "2026-12-16T09:44:00Z")}
                </ol></main>
                <div class="membersWrap_m1"></div>
            </div>
        </div></div>`;
}

function row(messageId: number, datetime: string): string {
    return `<li class="messageListItem_x1" id="chat-messages-500-${messageId}"><div class="message_x1" role="article"><div class="contents_x1"><h3 class="header_x1"><span class="username_x1">Name</span><time datetime="${datetime}">Today</time></h3><div class="messageContent_x1">Text</div></div></div></li>`;
}

function start(options: Partial<SolcordShellHookOptions>, adapter: Partial<SolcordShellHooksAdapter> = {}) {
    const scope = new SolcordDisposalScope();
    scopes.push(scope);
    const calls = {author: 0};
    let route: (() => void) | undefined;
    const hooks = new SolcordShellHooks(scope, {
        currentUserId: () => "42",
        messageAuthorId: (_channelId, messageId) => {
            calls.author++;
            return Number(messageId) % 2 === 0 ? "42" : "7";
        },
        subscribeRoute: listener => {
            route = listener;
            return () => {route = undefined;};
        },
        ...adapter
    }, {regions: false, self: false, time: false, ...options});
    hooks.start();
    return {scope, calls, route: () => route?.()};
}

afterEach(() => {
    for (const scope of scopes.splice(0)) scope.dispose();
    document.body.innerHTML = "";
});

describe("Solcord shell hooks", () => {
    test("mark each region container once", () => {
        page();
        start({regions: true});
        const marked = Object.fromEntries([...document.querySelectorAll<HTMLElement>("[data-solcord-region]")].map(element => [element.dataset.solcordRegion, element.className]));
        expect(marked).toEqual({
            servers: "guilds_g1 wrapper_g1",
            channels: "sidebarList_c1",
            account: "panels_p1",
            header: "subtitleContainer_x1",
            messages: "chatContent_x1",
            members: "membersWrap_m1"
        });
        // The two containers that hold the regions, so a theme's own spacing there can give way.
        expect(document.querySelector<HTMLElement>(".sidebar_s1")!.dataset.solcordFrame).toBe("sidebar");
        expect(document.querySelector<HTMLElement>(".chat_x1")!.dataset.solcordFrame).toBe("chat");
    });

    test("mark the layout row that paints the backdrop and the containers above it, never an overlay", () => {
        document.body.innerHTML = "<div id=\"app-mount\"><div class=\"app_a1\"><div class=\"layers_l1\"><div class=\"layer_l1\"><div class=\"content_c1\"></div></div><div class=\"layer_l1 settings\"></div></div></div></div>";
        const content = document.querySelector(".content_c1")!;
        content.innerHTML = "<div class=\"sidebar_s1\"><nav class=\"guilds_g1\"></nav><div class=\"sidebarList_c1\"></div></div><div class=\"page_p2\"><div class=\"chat_x1\"><section class=\"subtitleContainer_x1\"></section><main class=\"chatContent_x1\"></main></div></div>";
        start({regions: true});
        expect((content as HTMLElement).dataset.solcordFrame).toBe("base");
        expect([...document.querySelectorAll<HTMLElement>("[data-solcord-frame=\"window\"]")].map(element => element.className)).toEqual(["app_a1", "layers_l1", "layer_l1"]);
        expect(document.querySelector<HTMLElement>(".settings")!.dataset.solcordFrame).toBeUndefined();
        expect(document.getElementById("app-mount")!.dataset.solcordFrame).toBeUndefined();
    });

    test("follow a region container Discord replaces, and a route change", async () => {
        page();
        const {route} = start({regions: true});
        document.querySelector(".membersWrap_m1")!.remove();
        const members = document.createElement("div");
        members.className = "membersWrap_m2";
        document.querySelector(".content_x1")!.append(members);
        await settle();
        expect(members.dataset.solcordRegion).toBe("members");

        // A whole page swap arrives as an unmarked wrapper; the route change rescans.
        const wrapper = document.createElement("div");
        wrapper.innerHTML = "<div><div class=\"nowPlayingColumn_n1\"></div></div>";
        document.body.append(wrapper);
        route();
        await settle();
        expect(wrapper.querySelector<HTMLElement>(".nowPlayingColumn_n1")!.dataset.solcordRegion).toBe("activity");
    });

    test("mark the signed-in account's rows, including arriving ones, and only those", async () => {
        page();
        const {calls} = start({self: true});
        expect(document.querySelector<HTMLElement>("#chat-messages-500-10")!.dataset.solcordSelf).toBe("");
        expect(document.querySelector<HTMLElement>("#chat-messages-500-11")!.dataset.solcordSelf).toBeUndefined();
        document.querySelector("ol")!.insertAdjacentHTML("beforeend", row(12, "2026-12-16T10:00:00Z"));
        await settle();
        expect(document.querySelector<HTMLElement>("#chat-messages-500-12")!.dataset.solcordSelf).toBe("");
        // Writing the attributes is not observed, so settled rows cost nothing more.
        const settled = calls.author;
        document.querySelector<HTMLElement>("#chat-messages-500-10")!.dataset.solcordSelf = "";
        await settle();
        expect(calls.author).toBe(settled);
    });

    test("write each message's short local time for Ledger", () => {
        page();
        start({time: true});
        const expected = new Intl.DateTimeFormat(undefined, {hour: "numeric", minute: "2-digit"}).format(new Date("2026-12-16T09:41:00Z"));
        expect(document.querySelector<HTMLElement>("#chat-messages-500-10 > [role='article']")!.dataset.solcordTime).toBe(expected);
    });

    test("stopping removes every attribute and observes nothing more", async () => {
        page();
        const {scope} = start({regions: true, self: true, time: true});
        expect(document.querySelectorAll("[data-solcord-region], [data-solcord-self], [data-solcord-time]").length).toBeGreaterThan(0);
        scope.dispose();
        expect(document.querySelectorAll("[data-solcord-region], [data-solcord-frame], [data-solcord-self], [data-solcord-time]").length).toBe(0);
        document.querySelector("ol")!.insertAdjacentHTML("beforeend", row(14, "2026-12-16T10:00:00Z"));
        await settle();
        expect(document.querySelector<HTMLElement>("#chat-messages-500-14")!.dataset.solcordSelf).toBeUndefined();
    });

    test("nothing runs when every hook is off", () => {
        page();
        const {scope} = start({});
        expect(scope.counts()).toEqual({});
        expect(document.querySelectorAll("[data-solcord-region]").length).toBe(0);
    });
});

describe("Solcord shell preferences", () => {
    test("normalize the shell and the new presentations", () => {
        const normalized = normalizeSolcordProductPreferences({appearance: {shell: "solcord", messageShape: "ledger"}});
        expect(normalized.appearance.shell).toBe("solcord");
        expect(normalized.appearance.messageShape).toBe("ledger");
        expect(normalizeSolcordProductPreferences({appearance: {shell: "glass", messageShape: "bubbles"}}).appearance).toMatchObject({shell: "discord", messageShape: "discord"});
    });

    test("hooks are wanted only for the shell or a presentation that reads them", () => {
        expect(solcordShellHooksWanted({shell: "discord", messageShape: "discord"})).toBe(false);
        expect(solcordShellHooksWanted({shell: "discord", messageShape: "seamed"})).toBe(false);
        expect(solcordShellHooksWanted({shell: "solcord", messageShape: "discord"})).toBe(true);
        expect(solcordShellHooksWanted({shell: "discord", messageShape: "conversation"})).toBe(true);
    });

    test("a window material needs Windows 11 22H2 or later", () => {
        expect(windowMaterial("mica", "win32", "10.0.22621")).toBe("mica");
        expect(windowMaterial("acrylic", "win32", "10.0.26300")).toBe("acrylic");
        expect(windowMaterial("mica", "win32", "10.0.22000")).toBeUndefined();
        expect(windowMaterial("mica", "darwin", "24.0.0")).toBeUndefined();
        expect(windowMaterial("tabbed", "win32", "10.0.26300")).toBe("tabbed");
        expect(windowMaterial("blur", "win32", "10.0.26300")).toBeUndefined();
        expect(windowMaterial("none", "win32", "10.0.26300")).toBeUndefined();
    });
});

describe("Solcord shell stylesheet budget", () => {
    const css = readFileSync(resolve(root, "src/betterdiscord/styles/solcord-shell.css"), "utf8");
    const parsed = postcss.parse(css);
    const selectors: string[] = [];
    parsed.walkRules(rule => {
        // Split top-level selector lists only.
        let depth = 0;
        let current = "";
        for (const character of rule.selector) {
            if (character === "(") depth++;
            if (character === ")") depth--;
            if (character === "," && depth === 0) {
                selectors.push(current.trim());
                current = "";
            }
            else {current += character;}
        }
        selectors.push(current.trim());
    });

    test("every rule is gated by a Solcord page attribute", () => {
        const ungated = selectors.filter(selector => !/^html\[data-solcord-(shell="solcord"|message-shape="(ledger|conversation)")\]/.test(selector));
        expect(ungated).toEqual([]);
    });

    test("stays within the class-selector budget for each gate", () => {
        // The shell's rules run while the shell is on; each presentation's only while it is chosen.
        const classBased = selectors.filter(selector => selector.includes("[class*="));
        const gate = (name: string) => classBased.filter(selector => selector.startsWith(`html[data-solcord-${name}`)).length;
        expect(gate("shell=")).toBeLessThanOrEqual(40);
        expect(gate("message-shape=\"ledger\"")).toBeLessThanOrEqual(15);
        expect(gate("message-shape=\"conversation\"")).toBeLessThanOrEqual(15);
    });

    test("adds no idle cost: no animation, page blur, remote resource or broad :has()", () => {
        const declarations: Array<{prop: string; value: string;}> = [];
        parsed.walkDecls(declaration => {declarations.push({prop: declaration.prop, value: declaration.value});});
        expect(declarations.filter(declaration => declaration.prop.startsWith("animation"))).toEqual([]);
        expect(declarations.filter(declaration => declaration.prop === "backdrop-filter" && !declaration.value.startsWith("none"))).toEqual([]);
        expect(css).not.toMatch(/url\(/);
        expect(selectors.filter(selector => selector.includes(":has(")).length).toBeLessThanOrEqual(1);
        expect(selectors.filter(selector => selector.includes(":has(") && !selector.includes(":has(> "))).toEqual([]);
    });

    test("is injected only while it is wanted, never through the always-on stylesheet", () => {
        expect(readFileSync(resolve(root, "src/betterdiscord/styles/index.css"), "utf8")).not.toContain("solcord-shell");
        expect(readFileSync(resolve(root, "src/betterdiscord/styles/solcord.css"), "utf8")).not.toContain("data-solcord-region");
    });

    test("the concept fixture uses the hooks' region selectors", () => {
        const fixture = readFileSync(resolve(root, "tests/fixtures/solcord-shell-concepts.html"), "utf8");
        for (const [region, selector] of SOLCORD_SHELL_REGIONS) expect(fixture).toContain(`["${region}", '${selector}']`);
    });
});
