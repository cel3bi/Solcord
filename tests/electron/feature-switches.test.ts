// SPDX-License-Identifier: Apache-2.0

import {expect, test} from "bun:test";

import {mergeFeatureSwitches} from "../../src/electron/main/modules/feature-switches";

test("Discord's later feature lists merge with Solcord's instead of replacing them", () => {
    const switches = new Map<string, string>();
    const commandLine = {
        appendSwitch(name: string, value?: string) {switches.set(name, value ?? "");},
        getSwitchValue(name: string) {return switches.get(name) ?? "";}
    };
    mergeFeatureSwitches(commandLine);
    mergeFeatureSwitches(commandLine);
    commandLine.appendSwitch("disable-features", "HardwareMediaKeyHandling,MediaSessionService");
    commandLine.appendSwitch("disable-features", "WinRetrieveSuggestionsOnlyOnDemand, MediaSessionService");
    commandLine.appendSwitch("enable-features", "WebRtcHideLocalIpsWithMdns");
    commandLine.appendSwitch("no-force-async-hooks-checks");
    expect(switches.get("disable-features")).toBe("HardwareMediaKeyHandling,MediaSessionService,WinRetrieveSuggestionsOnlyOnDemand");
    expect(switches.get("enable-features")).toBe("WebRtcHideLocalIpsWithMdns");
    expect(switches.get("no-force-async-hooks-checks")).toBe("");
});
