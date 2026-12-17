// SPDX-License-Identifier: Apache-2.0

import os from "node:os";

export type SolcordWindowMaterial = "mica" | "acrylic" | "tabbed";

/** Mica, Acrylic and Mica Alt ("tabbed") need Windows 11 22H2 (build 22621) or later. */
export function windowMaterial(setting: unknown, platform: NodeJS.Platform = process.platform, release: string = os.release()): SolcordWindowMaterial | undefined {
    if (platform !== "win32" || (setting !== "mica" && setting !== "acrylic" && setting !== "tabbed")) return undefined;
    const build = Number(release.split(".")[2]);
    return Number.isInteger(build) && build >= 22621 ? setting : undefined;
}
