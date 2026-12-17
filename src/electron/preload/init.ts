import {ipcRenderer as IPC, webFrame} from "electron";
import fs from "fs";
import path from "path";

import * as IPCEvents from "@common/constants/ipcevents";
import {ORIGINAL_PRELOAD_REQUEST, runOriginalPreloadOnce} from "./original-preload";


const originalPreloadState = {attempted: false};

export interface PreloadInitializationOptions {
    enableSolcordEarlyRenderer: boolean;
}

export default function ({enableSolcordEarlyRenderer}: PreloadInitializationOptions) {
    if (enableSolcordEarlyRenderer) {
        webFrame.top?.executeJavaScript(`(() => {${fs.readFileSync(path.join(__dirname, "earlyRenderer.js"), "utf8")}})()`).catch(() => {});
    }

    // A window material or transparency needs the window background at alpha 0 for the
    // window's whole life. Discord repaints it opaque whenever its theme colour changes,
    // so only that message is rewritten, and only while the window was built see-through.
    if (process.env.SOLCORD_WINDOW_SEE_THROUGH === "true") {
        IPC.send = new Proxy(IPC.send, {
            apply(target, thisArg, argArray) {
                if (argArray[0] === "DISCORD_SETTINGS_UPDATE_BACKGROUND_COLOR") argArray[1] = "#00000000";
                return Reflect.apply(target, thisArg, argArray);
            }
        });
    }

    // Load Discord's original preload
    const result = runOriginalPreloadOnce(originalPreloadState, IPC.sendSync(ORIGINAL_PRELOAD_REQUEST), {
        register: preload => IPC.send(IPCEvents.REGISTER_PRELOAD, preload),
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        load: preload => require(preload),
        getKill: () => process.kill,
        setKill: kill => {process.kill = kill;}
    });
    if (result.state === "failed") {
        // The error class is useful; the absolute preload path and error message are not.
        // eslint-disable-next-line no-console
        console.error(`[Solcord] Discord preload failed (${result.errorName ?? "unknown-error"}).`);
    }
}
