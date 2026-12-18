// SPDX-License-Identifier: Apache-2.0
/**
 * One page observer for all of Solcord.
 *
 * Every MutationObserver on the page makes the browser build its own records for
 * every DOM change, so Solcord keeps exactly one on <body> and hands each batch to
 * the features that subscribe. Attributes are observed only while a subscriber asks
 * for them, and only the attributes it names. A subscriber that throws is reported
 * and never stops the others.
 */
import Logger from "@common/logger";

export type SolcordPageListener = (records: readonly MutationRecord[]) => void;

export interface SolcordPageObserverOptions {
    /** Attribute names this subscriber needs to hear about (none means child-list changes only). */
    attributes?: readonly string[];
}

interface Subscription {
    listener: SolcordPageListener;
    attributes: readonly string[];
}

const subscriptions = new Set<Subscription>();
let observer: MutationObserver | undefined;
let observedFilter: string | undefined;

function deliver(records: MutationRecord[]): void {
    for (const subscription of [...subscriptions]) {
        if (!subscriptions.has(subscription)) continue;
        try {subscription.listener(records);}
        catch (error) {Logger.warn("Solcord", `A page listener failed (${error instanceof Error ? error.name : "unknown"}); the others continue.`);}
    }
}

function reconcile(): void {
    if (!subscriptions.size || !document.body) {
        observer?.disconnect();
        observer = undefined;
        observedFilter = undefined;
        return;
    }
    const filter = [...new Set([...subscriptions].flatMap(subscription => subscription.attributes))].sort();
    const key = filter.join(",");
    if (observer && key === observedFilter) return;
    // Records already queued under the old options still reach everyone. Disconnecting
    // first makes the new options replace the old ones in every DOM implementation.
    const pending = observer?.takeRecords() ?? [];
    observer?.disconnect();
    observer ??= new MutationObserver(deliver);
    observer.observe(document.body, filter.length
        ? {childList: true, subtree: true, attributes: true, attributeFilter: filter}
        : {childList: true, subtree: true});
    observedFilter = key;
    if (pending.length) deliver(pending);
}

export function observeSolcordPage(listener: SolcordPageListener, options: SolcordPageObserverOptions = {}): () => void {
    const subscription: Subscription = {listener, attributes: [...(options.attributes ?? [])]};
    subscriptions.add(subscription);
    reconcile();
    let released = false;
    return () => {
        if (released) return;
        released = true;
        subscriptions.delete(subscription);
        reconcile();
    };
}

/** For diagnostics and tests: how many features share the page observer, and whether it runs. */
export function solcordPageObserverState(): {subscribers: number; observing: boolean; attributes: string[];} {
    return {subscribers: subscriptions.size, observing: Boolean(observer), attributes: observedFilter ? observedFilter.split(",").filter(Boolean) : []};
}

/** True when a batch contains any child-list change, for subscribers that ignore attributes. */
export function solcordRecordsChangeChildren(records: readonly MutationRecord[]): boolean {
    for (const record of records) if (record.type === "childList") return true;
    return false;
}
