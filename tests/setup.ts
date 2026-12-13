import {GlobalRegistrator} from "@happy-dom/global-registrator";
import * as crypto from "../src/electron/preload/api/crypto";

// The build imports stylesheets as text (bun-style-loader); tests read them the same way.
Bun.plugin({
    name: "solcord-css-text",
    setup(build) {
        build.onLoad({filter: /\.css$/}, async ({path}) => ({contents: `export default ${JSON.stringify(await Bun.file(path).text())};`, loader: "js"}));
    }
});

process.env.BETTERDISCORD_DATA_PATH ??= process.cwd();
GlobalRegistrator.register();

Object.defineProperty(window, "BetterDiscordPreload", {
    configurable: true,
    value: () => ({
        crypto,
        filesystem: new Proxy({}, {get: () => () => undefined})
    })
});
