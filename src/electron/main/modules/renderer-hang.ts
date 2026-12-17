// SPDX-License-Identifier: Apache-2.0

export interface HangWatchedWindow {
    on(event: "unresponsive" | "responsive", listener: () => void): unknown;
    once(event: "closed", listener: () => void): unknown;
    isDestroyed(): boolean;
}

export interface RendererHangOptions {
    /** How long the window must stay unresponsive before the person is asked. */
    delayMs?: number;
    /** Ask the person; resolve true to reload without Solcord. */
    ask(): Promise<boolean>;
    /** Reload the window without Solcord. */
    reloadWithoutSolcord(): void;
    setTimer?(callback: () => void, delayMs: number): unknown;
    clearTimer?(handle: unknown): void;
}

/**
 * A renderer that stops responding (an add-on stuck in a loop, for example) leaves the
 * in-page guards unable to run. After a delay the person is asked whether to keep
 * waiting or reload without Solcord; nothing reloads on its own, which would lose drafts.
 */
export function watchRendererHang(window: HangWatchedWindow, options: RendererHangOptions): void {
    const delayMs = options.delayMs ?? 10_000;
    const setTimer = options.setTimer ?? ((callback: () => void, delay: number) => setTimeout(callback, delay));
    const clearTimer = options.clearTimer ?? ((handle: unknown) => clearTimeout(handle as ReturnType<typeof setTimeout>));
    let timer: unknown;
    let asking = false;
    const cancel = () => {
        if (timer !== undefined) clearTimer(timer);
        timer = undefined;
    };
    window.on("unresponsive", () => {
        if (timer !== undefined || asking) return;
        timer = setTimer(() => {
            timer = undefined;
            if (window.isDestroyed()) return;
            asking = true;
            options.ask().then(reload => {
                if (reload && !window.isDestroyed()) options.reloadWithoutSolcord();
            }).catch(() => {/* The prompt closed with the window. */}).finally(() => {
                asking = false;
            });
        }, delayMs);
    });
    window.on("responsive", cancel);
    window.once("closed", cancel);
}
