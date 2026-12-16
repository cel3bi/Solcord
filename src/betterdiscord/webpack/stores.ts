import type {FluxStore, FluxStoreConstructor, CommonlyUsedStores} from "@typed/discord/modules";
import {Filters, getModule} from ".";


type StoreNameType = CommonlyUsedStores | string & {_name_?: "";};

let Flux: {Store: FluxStoreConstructor;} | undefined;
// Flux stores are singletons for the life of the page. Lookups used to scan every
// registered store (calling getName() on each) on every call, many times a second.
const storeCache = new Map<string, FluxStore>();
export function getStore(name: StoreNameType): FluxStore | undefined {
    const cached = storeCache.get(name);
    if (cached) return cached;
    if (!Flux) Flux = getModule(m => m.Store?.getAll, {firstId: 311907, cacheId: "core-stores-Flux"});
    const store = Flux
        ? Flux.Store.getAll().find((candidate: any) => candidate.getName() === name)
        : getModule<FluxStore>(Filters.byStoreName(name));
    // Only hits are kept: a store Discord has not registered yet may appear later.
    if (store) storeCache.set(name, store);
    return store ?? undefined;
}

export const Stores = new Proxy({} as Record<StoreNameType, FluxStore>, {
    ownKeys() {
        if (!Flux) Flux = getModule(m => m.Store?.getAll, {firstId: 311907, cacheId: "core-stores-Flux"});
        if (!Flux) return [];
        return [...new Set(Flux.Store.getAll().map((store: any) => store.getName()).filter(m => m.length > 3))] as string[];
    },
    getOwnPropertyDescriptor() {
        return {
            enumerable: true,
            configurable: true, // Not actually
        };
    },
    get(target, key: StoreNameType) {
        if (typeof target[key] === "undefined") return target[key] = getStore(key)!;
        return target[key];
    },
    set() {
        throw new Error("[WebpackModules~Stores] Setting stores is not allowed.");
    }
});

// Populate the object
Object.entries(Stores);