// SPDX-License-Identifier: Apache-2.0

const SINGULAR_VERBS = {are: "is", were: "was", remain: "remains", require: "requires"} as const;

/**
 * A count with its noun in the right number, so interface text reads "1 file" and
 * "3 files" instead of "3 file(s)". A verb that follows the noun agrees with it.
 */
export function solcordCount(count: number, noun: string, pluralNoun = `${noun}s`, verb?: keyof typeof SINGULAR_VERBS): string {
    const one = count === 1;
    const text = `${Number.isFinite(count) ? count.toLocaleString("en-US") : String(count)} ${one ? noun : pluralNoun}`;
    return verb ? `${text} ${one ? SINGULAR_VERBS[verb] : verb}` : text;
}
