// SPDX-License-Identifier: Apache-2.0

export interface FeatureSwitchCommandLine {
    appendSwitch(name: string, value?: string): void;
    getSwitchValue(name: string): string;
}

const merged = new WeakSet<FeatureSwitchCommandLine>();

/**
 * Chromium keeps only the last value of enable-features and disable-features, and
 * Discord appends its own lists after Solcord starts. From the first call on, every
 * append of either list is merged with the value already present, so neither side's
 * features silently replace the other's.
 */
export function mergeFeatureSwitches(commandLine: FeatureSwitchCommandLine): void {
    if (merged.has(commandLine)) return;
    merged.add(commandLine);
    const append = commandLine.appendSwitch.bind(commandLine);
    commandLine.appendSwitch = (name: string, value?: string) => {
        if ((name === "disable-features" || name === "enable-features") && typeof value === "string") {
            const features = new Set([...(commandLine.getSwitchValue(name) || "").split(","), ...value.split(",")].map(feature => feature.trim()).filter(Boolean));
            return append(name, [...features].join(","));
        }
        return append(name, value);
    };
}
