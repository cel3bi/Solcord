// SPDX-License-Identifier: Apache-2.0
/**
 * Page hooks for the Solcord shell (research preview).
 *
 * The shell stylesheet styles Discord's regions and message rows through stable
 * attributes Solcord writes, instead of hundreds of hashed class selectors:
 * - data-solcord-region on the region containers (servers, channels, account,
 *   header, messages, members, activity), and data-solcord-frame on the
 *   containers around them: the sidebar and chat columns, the layout row holding
 *   both ("base", which paints the backdrop), and the few ancestors between that
 *   row and #app-mount ("window", see-through only under a Windows material);
 * - data-solcord-self on rows the signed-in account wrote (Conversation);
 * - data-solcord-time on each message with its short local time (Ledger).
 *
 * Cost: one childList observer on the page with no attribute observation, so the
 * attributes written here never come back as mutations. Each added element gets a
 * tag and id check and one selector match; rows are handled once in a frame batch;
 * regions are rescanned only after a route change or when a region container
 * itself arrives or leaves. No timers, no polling, nothing while the page is idle.
 */
import type {SolcordDisposalScope} from "./disposal";

export type SolcordShellRegion = "servers" | "channels" | "account" | "header" | "messages" | "members" | "activity";

export const SOLCORD_SHELL_REGIONS: ReadonlyArray<readonly [SolcordShellRegion, string]> = [
    ["servers", "nav[class*=\"guilds_\"]"],
    ["channels", "[class*=\"sidebarList_\"]"],
    ["account", "section[class*=\"panels_\"]"],
    ["header", "[class*=\"subtitleContainer_\"]"],
    ["messages", "main[class*=\"chatContent_\"], [class*=\"peopleColumn_\"]"],
    ["members", "[class*=\"membersWrap_\"]"],
    ["activity", "[class*=\"nowPlayingColumn_\"]"]
];

const ANY_REGION = SOLCORD_SHELL_REGIONS.map(([, selector]) => selector).join(", ");
const MESSAGE_ROW = "li[id^=\"chat-messages-\"]";
const ROW_ID = /^chat-messages-(\d+)-(\d+)$/;
const OWNED_ATTRIBUTES = ["data-solcord-region", "data-solcord-frame", "data-solcord-self", "data-solcord-time"] as const;

export interface SolcordShellHookOptions {
    /** Mark region containers for the shell's silhouette. */
    regions: boolean;
    /** Mark the signed-in account's messages for Conversation. */
    self: boolean;
    /** Write each message's short time for Ledger. */
    time: boolean;
}

export interface SolcordShellHooksAdapter {
    currentUserId(): string | undefined;
    messageAuthorId(channelId: string, messageId: string): string | undefined;
    /** Called after Discord changes the selected channel or page. */
    subscribeRoute?(listener: () => void): () => void;
}

export class SolcordShellHooks {
    readonly #scope: SolcordDisposalScope;
    readonly #adapter: SolcordShellHooksAdapter;
    readonly #options: SolcordShellHookOptions;
    readonly #marked = new Map<SolcordShellRegion, HTMLElement[]>();
    #frames = new Map<HTMLElement, string>();
    readonly #pendingRows = new Set<HTMLElement>();
    readonly #pendingRoots = new Set<Element>();
    #regionScanQueued = false;
    #frame = 0;
    #clock?: Intl.DateTimeFormat;

    constructor(scope: SolcordDisposalScope, adapter: SolcordShellHooksAdapter, options: SolcordShellHookOptions) {
        this.#scope = scope;
        this.#adapter = adapter;
        this.#options = {...options};
    }

    get options(): Readonly<SolcordShellHookOptions> {
        return this.#options;
    }

    start(): void {
        const rows = this.#options.self || this.#options.time;
        if (!this.#options.regions && !rows) return;
        if (this.#options.time) this.#clock = new Intl.DateTimeFormat(undefined, {hour: "numeric", minute: "2-digit"});
        this.#scope.own(() => this.#clear(), "other");
        if (this.#options.regions) this.#scanRegions();
        if (rows) for (const row of document.querySelectorAll<HTMLElement>(MESSAGE_ROW)) this.#markRow(row);
        const observer = new MutationObserver(records => this.#collect(records));
        this.#scope.observe(observer, document.body, {childList: true, subtree: true});
        this.#scope.own(() => {
            if (this.#frame) cancelAnimationFrame(this.#frame);
            this.#frame = 0;
            this.#pendingRows.clear();
            this.#pendingRoots.clear();
        }, "timer");
        const release = this.#adapter.subscribeRoute?.(() => {
            this.#regionScanQueued = this.#options.regions;
            if (rows) this.#pendingRoots.add(document.body);
            this.#schedule();
        });
        if (release) this.#scope.own(release, "listener");
    }

    #collect(records: MutationRecord[]): void {
        const rows = this.#options.self || this.#options.time;
        let changed = false;
        for (const record of records) {
            if (this.#options.regions && !this.#regionScanQueued) {
                for (const node of record.removedNodes) {
                    if (node instanceof HTMLElement && node.dataset.solcordRegion) {
                        this.#regionScanQueued = true;
                        changed = true;
                        break;
                    }
                }
            }
            for (const node of record.addedNodes) {
                if (!(node instanceof HTMLElement)) continue;
                if (node.tagName === "LI" && node.id.startsWith("chat-messages-")) {
                    if (rows) {
                        this.#pendingRows.add(node);
                        changed = true;
                    }
                    continue;
                }
                if (this.#options.regions && !this.#regionScanQueued && (node.matches(ANY_REGION) || node.firstElementChild?.matches(ANY_REGION))) {
                    this.#regionScanQueued = true;
                    changed = true;
                }
                // A new message list (a thread, a channel switch) arrives with its rows inside it.
                if (rows && (node.tagName === "OL" || node.tagName === "MAIN" || node.matches(ANY_REGION))) {
                    this.#pendingRoots.add(node);
                    changed = true;
                }
            }
        }
        if (changed) this.#schedule();
    }

    #schedule(): void {
        if (this.#frame || this.#scope.disposed) return;
        this.#frame = requestAnimationFrame(() => {
            this.#frame = 0;
            if (this.#scope.disposed) return;
            if (this.#regionScanQueued) {
                this.#regionScanQueued = false;
                this.#scanRegions();
            }
            const roots = [...this.#pendingRoots];
            this.#pendingRoots.clear();
            for (const root of roots) {
                if (!root.isConnected) continue;
                for (const row of root.querySelectorAll<HTMLElement>(MESSAGE_ROW)) this.#pendingRows.add(row);
            }
            const pending = [...this.#pendingRows];
            this.#pendingRows.clear();
            for (const row of pending) if (row.isConnected) this.#markRow(row);
        });
    }

    #scanRegions(): void {
        for (const [region, selector] of SOLCORD_SHELL_REGIONS) {
            const previous = this.#marked.get(region) ?? [];
            const current = [...document.querySelectorAll<HTMLElement>(selector)];
            for (const element of previous) if (!current.includes(element) && element.dataset.solcordRegion === region) delete element.dataset.solcordRegion;
            for (const element of current) if (element.dataset.solcordRegion !== region) element.dataset.solcordRegion = region;
            if (current.length) this.#marked.set(region, current);
            else this.#marked.delete(region);
        }
        this.#markFrames();
    }

    /** The containers around the regions. Settings, popouts and modals sit outside them and keep their own surfaces. */
    #markFrames(): void {
        const next = new Map<HTMLElement, string>();
        const sidebar = this.#marked.get("servers")?.[0]?.parentElement;
        const chat = this.#marked.get("header")?.[0]?.parentElement;
        if (sidebar && !sidebar.dataset.solcordRegion) next.set(sidebar, "sidebar");
        if (chat && !chat.dataset.solcordRegion) next.set(chat, "chat");
        const base = sidebar?.parentElement;
        if (base && chat && base.contains(chat) && !base.dataset.solcordRegion) {
            next.set(base, "base");
            const mount = document.getElementById("app-mount");
            for (let node = base.parentElement; node && node !== mount && node !== document.body; node = node.parentElement) next.set(node, "window");
        }
        for (const [element, frame] of this.#frames) if (next.get(element) !== frame && element.dataset.solcordFrame === frame) delete element.dataset.solcordFrame;
        for (const [element, frame] of next) if (element.dataset.solcordFrame !== frame) element.dataset.solcordFrame = frame;
        this.#frames = next;
    }

    #markRow(row: HTMLElement): void {
        if (this.#options.self) {
            const match = ROW_ID.exec(row.id);
            const self = this.#adapter.currentUserId();
            const author = match ? this.#adapter.messageAuthorId(match[1], match[2]) : undefined;
            if (self && author === self) {
                if (row.dataset.solcordSelf === undefined) row.dataset.solcordSelf = "";
            }
            else if (row.dataset.solcordSelf !== undefined) {delete row.dataset.solcordSelf;}
        }
        if (this.#options.time && this.#clock) {
            const message = row.firstElementChild instanceof HTMLElement ? row.firstElementChild : undefined;
            const stamp = row.querySelector("time[datetime]")?.getAttribute("datetime");
            const date = stamp ? new Date(stamp) : undefined;
            if (message && date && !Number.isNaN(date.getTime())) {
                const text = this.#clock.format(date);
                if (message.dataset.solcordTime !== text) message.dataset.solcordTime = text;
            }
        }
    }

    #clear(): void {
        for (const attribute of OWNED_ATTRIBUTES) {
            for (const element of document.querySelectorAll(`[${attribute}]`)) element.removeAttribute(attribute);
        }
        this.#marked.clear();
        this.#frames.clear();
    }
}
