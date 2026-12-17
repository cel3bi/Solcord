// SPDX-License-Identifier: Apache-2.0
// Adapted from BetterDiscord upstream (Apache-2.0, builtins/performance.ts).

/** Discord rules that restyle the whole app on every recalculation and carry no meaning of their own. */
export const SOLCORD_COSTLY_DISCORD_RULES: readonly string[] = [":has(.gameOption_"];

export function removeCostlyDiscordRules(sheet: CSSStyleSheet, patterns: readonly string[] = SOLCORD_COSTLY_DISCORD_RULES): number {
    let rules: CSSRuleList | undefined;
    try {rules = sheet.cssRules;}
    catch {return 0;}
    if (!rules?.length) return 0;
    let removed = 0;
    for (let index = rules.length - 1; index >= 0; index--) {
        const rule = rules[index];
        if (!(rule instanceof CSSStyleRule) || !patterns.some(pattern => rule.selectorText.includes(pattern))) continue;
        sheet.deleteRule(index);
        removed++;
    }
    return removed;
}
