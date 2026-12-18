// SPDX-License-Identifier: Apache-2.0

/** Results after which nothing more needs checking until Discord restarts. */
const SETTLED = new Set(["migrated", "already-migrated", "occupied-loader"]);

export interface DiscordUpdateScheduleOptions {
    /** Discord's install folder, where each version lives in its own app-* folder. */
    root?: string;
    check(): string;
    record(trigger: "watch" | "settle" | "check", result: string): void;
    /** Slow safety net in case the folder watch misses an update. */
    fallbackMs: number;
    /** How long a new version must settle before a check can attach to it. */
    settleMs: number;
    watch?(root: string, listener: (event: string, name: string | null) => void): {close(): void; on?(event: "error", listener: () => void): unknown;};
    setTimer?(callback: () => void, delayMs: number): unknown;
    clearTimer?(handle: unknown): void;
    setRepeat?(callback: () => void, delayMs: number): unknown;
    clearRepeat?(handle: unknown): void;
}

/**
 * Keeps Solcord attached when Discord stages a new version, without waking every
 * minute. Discord's updater creates a new app-* folder (often by renaming a
 * temporary one), which a folder watch hears at once; a check runs once the new
 * version has had time to settle, again while it is still settling, and a slow
 * fallback covers a watch that misses the change. Everything stops once attached.
 */
export function scheduleDiscordUpdateChecks(options: DiscordUpdateScheduleOptions): () => void {
    const setTimer = options.setTimer ?? ((callback: () => void, delay: number) => {
        const handle = setTimeout(callback, delay);
        handle.unref?.();
        return handle;
    });
    const clearTimer = options.clearTimer ?? ((handle: unknown) => clearTimeout(handle as ReturnType<typeof setTimeout>));
    const setRepeat = options.setRepeat ?? ((callback: () => void, delay: number) => {
        const handle = setInterval(callback, delay);
        handle.unref?.();
        return handle;
    });
    const clearRepeat = options.clearRepeat ?? ((handle: unknown) => clearInterval(handle as ReturnType<typeof setInterval>));
    let pending: unknown;
    let stopped = false;
    let watcher: {close(): void;} | undefined;
    const stop = () => {
        if (stopped) return;
        stopped = true;
        if (pending !== undefined) clearTimer(pending);
        pending = undefined;
        clearRepeat(repeat);
        try {watcher?.close();}
        catch {/* The watch is already gone. */}
    };
    const run = (trigger: "watch" | "settle" | "check") => {
        if (stopped) return;
        const result = options.check();
        options.record(trigger, result);
        if (SETTLED.has(result)) stop();
        else if (result === "not-ready") later("settle");
    };
    const later = (trigger: "watch" | "settle") => {
        if (stopped || pending !== undefined) return;
        pending = setTimer(() => {
            pending = undefined;
            run(trigger);
        }, options.settleMs);
    };
    const repeat = setRepeat(() => run("check"), options.fallbackMs);
    if (options.root && options.watch) {
        try {
            const handle = options.watch(options.root, (_event, name) => {
                if (typeof name === "string" && /^\.?app-/i.test(name)) later("watch");
            });
            handle.on?.("error", () => {/* The fallback check keeps running. */});
            watcher = handle;
        }
        catch {/* No watch on this system: the fallback check keeps running. */}
    }
    return stop;
}
