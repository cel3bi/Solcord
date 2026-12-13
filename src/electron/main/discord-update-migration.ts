import path from "path";
import fs from "fs";
import {randomUUID} from "crypto";
import {comparator} from "@common/semver";

type FileSystem = typeof fs;

/**
 * Inside Electron, the ordinary fs module treats every .asar archive as a
 * directory: lstat("app.asar").isFile() is false. The migration must see the
 * real file, so it uses Electron's unpatched original-fs there.
 */
export function realFileSystem(): FileSystem {
    if (!process.versions.electron) return fs;
    try {
        // original-fs exists only inside Electron, so it cannot be a static import.
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        return require("original-fs") as FileSystem;
    }
    catch {return fs;}
}

/** The exact loader the Windows installer writes and verifies. */
export const SOLCORD_LOADER_PACKAGE = "{\"main\":\"./index.js\",\"name\":\"discord\"}";
export function solcordLoaderIndex(corePath: string): string {
    return `require(${JSON.stringify(corePath)});\nmodule.exports = require("../betterdiscord.app.asar");\n`;
}

export type DiscordUpdateMigrationResult = "same-version" | "already-migrated" | "missing-archive" | "not-ready" | "occupied-loader" | "migrated" | "failed";

export interface DiscordUpdateMigrationOptions {
    execPath: string;
    corePath: string;
    /** Only migrate a staged version whose files have been unchanged this long (proactive checks). */
    minimumStableMs?: number;
    now?: number;
    log?(message: string): void;
    /** Defaults to realFileSystem(); injectable for tests. */
    fs?: FileSystem;
}

/**
 * When Discord stages a newer app-* folder, carry the Solcord loader into it.
 * The archive rename is the last step, and any failure removes the files this
 * call wrote, so the newer folder is either fully migrated or left vanilla.
 * The loader is byte-for-byte the installer's, so Update, Repair, and
 * Uninstall recognize the migrated folder as their own.
 */
export function migrateDiscordUpdate(options: DiscordUpdateMigrationOptions): DiscordUpdateMigrationResult {
    const log = options.log ?? (() => {});
    const files = options.fs ?? realFileSystem();
    const base = path.dirname(options.execPath);
    const currentVersion = path.basename(base).slice(4);
    const discordPath = path.dirname(base);

    const versions = files.readdirSync(discordPath)
        .filter(item => item.startsWith("app-") && files.statSync(path.join(discordPath, item)).isDirectory())
        .map(item => item.slice(4));
    if (!versions.length) return "same-version";
    const latestVersion = versions.reduce((pre, cur) => comparator(pre, cur) === 1 ? cur : pre);
    // Checked every minute while Discord runs, so the common case stays silent.
    if (latestVersion === currentVersion) return "same-version";
    log(`Current version is ${currentVersion} and latest is ${latestVersion}`);

    const resources = path.join(discordPath, `app-${latestVersion}`, "resources");
    const original = path.join(resources, "app.asar");
    const moved = path.join(resources, "betterdiscord.app.asar");
    const loader = path.join(resources, "app");
    if (files.existsSync(moved)) return "already-migrated";
    if (!files.existsSync(original) || !files.lstatSync(original).isFile()) return "missing-archive";
    if (options.minimumStableMs !== undefined) {
        // A background-staged update is still being written until Discord's own
        // executable exists and the archive has stopped changing.
        const executable = path.join(discordPath, `app-${latestVersion}`, path.basename(options.execPath));
        const archiveAge = (options.now ?? Date.now()) - files.statSync(original).mtimeMs;
        if (!files.existsSync(executable) || archiveAge < options.minimumStableMs) return "not-ready";
    }
    const createdDirectory = !files.existsSync(loader);
    if (!createdDirectory && (!files.lstatSync(loader).isDirectory() || files.readdirSync(loader).length > 0)) {
        log("The newer Discord folder already has app/ contents; leaving it unchanged.");
        return "occupied-loader";
    }

    const written: string[] = [];
    const writeAtomic = (target: string, content: string) => {
        const temporary = `${target}.${randomUUID()}.tmp`;
        try {
            files.writeFileSync(temporary, content, {flag: "wx"});
            files.renameSync(temporary, target);
            written.push(target);
        }
        finally {
            if (files.existsSync(temporary)) files.rmSync(temporary, {force: true});
        }
    };
    try {
        if (createdDirectory) files.mkdirSync(loader);
        writeAtomic(path.join(loader, "package.json"), SOLCORD_LOADER_PACKAGE);
        writeAtomic(path.join(loader, "index.js"), solcordLoaderIndex(options.corePath));
        files.renameSync(original, moved);
        log("Migrated the Solcord loader into the newer Discord version.");
        return "migrated";
    }
    catch (error) {
        for (const file of written.reverse()) {
            try {files.rmSync(file, {force: true});}
            catch {/* best effort; app.asar still takes precedence */}
        }
        if (createdDirectory) {
            try {files.rmdirSync(loader);}
            catch {/* best effort */}
        }
        log(`Migration failed and was rolled back: ${String(error)}`);
        return "failed";
    }
}
