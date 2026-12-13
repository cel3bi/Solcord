// SPDX-License-Identifier: Apache-2.0
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import zlib from "node:zlib";
import {Transform} from "node:stream";
import {pipeline} from "node:stream/promises";
import {execFileSync, spawnSync} from "node:child_process";
import {MacInstaller, isMacLauncherBundle, macBundleHash, macHash, readMacPackage} from "../installer/macos/engine";
import {createMacNativeAdapter} from "../installer/macos/native";

type MacArch = "arm64" | "x64";
const MAX_DMG_BYTES = 512 * 1024 * 1024;
export function isOfficialMacDownloadURL(value: string, arch: MacArch): boolean {
    try {
        const url = new URL(value);
        if (url.protocol !== "https:" || url.port || url.username || url.password || url.hash) return false;
        if (url.hostname === "discord.com") {
            if (url.pathname === "/api/download") return [...url.searchParams].length === 1 && url.searchParams.get("platform") === "osx";
            return url.pathname === "/api/downloads/distributions/app/installers/latest" && [...url.searchParams].length === 3
                && url.searchParams.get("platform") === "osx" && url.searchParams.get("channel") === "stable" && url.searchParams.get("arch") === arch;
        }
        return url.hostname === "stable.dl2.discordapp.net" && url.search === ""
            && /^\/distro\/app\/stable\/osx\/(?:universal|arm64|x64)\/\d+\.\d+\.\d+\/Discord\.dmg$/.test(url.pathname);
    }
    catch {return false;}
}
type Fetcher = (url: string, options: RequestInit) => Promise<Response>;
const defaultFetcher: Fetcher = (url, init) => fetch(url, init);

/** Streams one allowlisted official file to a new file, following at most four allowlisted redirects. */
async function streamOfficialFile(start: string, destination: string, allowed: (url: string) => boolean, label: string, options: {fetcher?: Fetcher; maximumBytes: number; timeoutMs?: number;}) {
    const {maximumBytes} = options, fetcher = options.fetcher ?? defaultFetcher;
    let url = start;
    const abort = new AbortController(), timeout = setTimeout(() => abort.abort(), options.timeoutMs ?? 240_000);
    let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
    try {
        for (let redirects = 0; redirects <= 4; redirects++) {
            if (!allowed(url)) throw Error(`The official Discord ${label} left its verified URL allowlist.`);
            const response = await fetcher(url, {credentials: "omit", redirect: "manual", signal: abort.signal, headers: {"Accept-Encoding": "identity"}});
            if ([301, 302, 303, 307, 308].includes(response.status)) {
                const location = response.headers.get("location"); await response.body?.cancel();
                if (!location || redirects === 4) throw Error(`The official Discord ${label} exceeded its redirect limit.`);
                url = new URL(location, url).href; continue;
            }
            if (response.status !== 200) {await response.body?.cancel(); throw Error(`The official Discord ${label} returned HTTP ${response.status}.`);}
            if (!response.body) throw Error(`The official Discord ${label} is empty.`);
            if (Number(response.headers.get("content-length") ?? 0) > maximumBytes) {await response.body.cancel(); throw Error(`The official Discord ${label} exceeds its byte limit.`);}
            reader = response.body.getReader();
            const handle = fs.openSync(destination, "wx", 0o600), hash = crypto.createHash("sha256"); let bytes = 0;
            try {
                for (;;) {
                    const part = await reader.read(); if (part.done) break;
                    bytes += part.value.byteLength;
                    if (bytes > maximumBytes) throw Error(`The official Discord ${label} exceeds its streamed byte limit.`);
                    const buffer = Buffer.from(part.value); hash.update(buffer);
                    for (let offset = 0; offset < buffer.length;) {const count = fs.writeSync(handle, buffer, offset, buffer.length - offset); if (!count) throw Error(`The ${label} write did not advance.`); offset += count;}
                }
                fs.fsyncSync(handle);
            }
            finally {fs.closeSync(handle);}
            if (!bytes) throw Error(`The official Discord ${label} is empty.`);
            return {url, bytes, sha256: hash.digest("hex")};
        }
        throw Error(`The official Discord ${label} could not be resolved.`);
    }
    finally {clearTimeout(timeout); abort.abort(); await reader?.cancel().catch(() => {}); reader?.releaseLock();}
}

export async function downloadOfficialMacDMG(destination: string, arch: MacArch, options: {fetcher?: Fetcher; maximumBytes?: number;} = {}) {
    const maximumBytes = Math.min(MAX_DMG_BYTES, Math.max(1, options.maximumBytes ?? MAX_DMG_BYTES));
    const start = `https://discord.com/api/downloads/distributions/app/installers/latest?arch=${arch}&channel=stable&platform=osx`;
    return streamOfficialFile(start, destination, url => isOfficialMacDownloadURL(url, arch), "image", {fetcher: options.fetcher, maximumBytes});
}

// Since late 2026 the official image holds only Discord's launcher (no app.asar);
// the launcher downloads the app itself from Discord's update service on first
// run. The check never launches Discord, so it fetches that same package directly.
const MAX_HOST_BYTES = 768 * 1024 * 1024, MAX_HOST_EXPANDED_BYTES = 3 * 1024 * 1024 * 1024, MAX_MANIFEST_BYTES = 4 * 1024 * 1024;
export function officialMacHostManifestURL(arch: MacArch): string {
    return `https://updates.discord.com/distributions/app/manifests/latest?channel=stable&platform=osx&arch=${arch}`;
}
export function isOfficialMacHostPackageURL(value: string, version?: string): boolean {
    try {
        const url = new URL(value);
        if (url.protocol !== "https:" || url.port || url.username || url.password || url.hash || url.search || url.hostname !== "stable.dl2.discordapp.net") return false;
        const match = /^\/distro\/app\/stable\/osx\/(?:universal|arm64|x64)\/(\d+\.\d+\.\d+)\/full\.distro$/.exec(url.pathname);
        return match !== null && (version === undefined || match[1] === version);
    }
    catch {return false;}
}
export interface OfficialMacHost {version: string; url: string; sha256: string; bytes: number;}
/** Reads the full app package from Discord's update manifest, rejecting anything outside the expected shape. */
export function selectOfficialMacHost(manifest: unknown): OfficialMacHost {
    const full = (manifest as {full?: {host_version?: unknown; package_sha256?: unknown; package_size?: unknown; url?: unknown;};} | null)?.full;
    const parts = full?.host_version;
    if (!full || !Array.isArray(parts) || parts.length !== 3 || !parts.every(part => Number.isSafeInteger(part) && part >= 0)) throw Error("Discord's update manifest has no valid app version.");
    const version = parts.join(".");
    if (typeof full.package_sha256 !== "string" || !/^[a-f0-9]{64}$/.test(full.package_sha256)) throw Error("Discord's update manifest has no valid package hash.");
    if (typeof full.package_size !== "number" || !Number.isSafeInteger(full.package_size) || full.package_size < 1 || full.package_size > MAX_HOST_BYTES) throw Error("Discord's update manifest has an invalid package size.");
    if (typeof full.url !== "string" || !isOfficialMacHostPackageURL(full.url, version)) throw Error("Discord's app package left its verified URL allowlist.");
    return {version, url: full.url, sha256: full.package_sha256, bytes: full.package_size};
}
export async function fetchOfficialMacHostManifest(arch: MacArch, fetcher: Fetcher = defaultFetcher): Promise<unknown> {
    const abort = new AbortController(), timeout = setTimeout(() => abort.abort(), 60_000);
    try {
        const response = await fetcher(officialMacHostManifestURL(arch), {credentials: "omit", redirect: "manual", signal: abort.signal, headers: {Accept: "application/json"}});
        if (response.status !== 200) {await response.body?.cancel(); throw Error(`Discord's update manifest returned HTTP ${response.status}.`);}
        if (Number(response.headers.get("content-length") ?? 0) > MAX_MANIFEST_BYTES) {await response.body?.cancel(); throw Error("Discord's update manifest exceeds its byte limit.");}
        const text = await response.text();
        if (Buffer.byteLength(text) > MAX_MANIFEST_BYTES) throw Error("Discord's update manifest exceeds its byte limit.");
        return JSON.parse(text);
    }
    finally {clearTimeout(timeout);}
}
/** Downloads the app package the manifest names and requires its exact size and SHA-256. */
export async function downloadOfficialMacHost(destination: string, arch: MacArch, options: {fetcher?: Fetcher; maximumBytes?: number;} = {}) {
    const fetcher = options.fetcher ?? defaultFetcher;
    const host = selectOfficialMacHost(await fetchOfficialMacHostManifest(arch, fetcher));
    if (host.bytes > Math.min(MAX_HOST_BYTES, options.maximumBytes ?? MAX_HOST_BYTES)) throw Error("The official Discord app package exceeds its byte limit.");
    const downloaded = await streamOfficialFile(host.url, destination, url => isOfficialMacHostPackageURL(url, host.version), "app package", {fetcher, maximumBytes: host.bytes, timeoutMs: 600_000});
    if (downloaded.bytes !== host.bytes || downloaded.sha256 !== host.sha256) throw Error("Discord's app package does not match the size and SHA-256 in its update manifest.");
    return {...host, url: downloaded.url};
}

function looksLikeTarOrCommonCompression(head: Buffer): boolean {
    const starts = (bytes: number[]) => bytes.every((byte, index) => head[index] === byte);
    return head.subarray(257, 262).toString("latin1") === "ustar" || starts([0x1f, 0x8b]) || starts([0xfd, 0x37, 0x7a, 0x58, 0x5a, 0x00])
        || starts([0x28, 0xb5, 0x2f, 0xfd]) || starts([0x42, 0x5a, 0x68]) || starts([0x50, 0x4b, 0x03, 0x04]);
}
/** Finds the single Discord app (Contents/Info.plist and a packed app.asar) in an extracted package, without following links. */
export function findOfficialMacHostBundle(root: string): string {
    const found: string[] = [];
    const visit = (directory: string, depth: number) => {
        const archive = path.join(directory, "Contents", "Resources", "app.asar");
        if (fs.existsSync(path.join(directory, "Contents", "Info.plist")) && fs.existsSync(archive) && fs.lstatSync(archive).isFile()) {found.push(directory); return;}
        if (depth === 4) return;
        for (const entry of fs.readdirSync(directory, {withFileTypes: true})) if (entry.isDirectory()) visit(path.join(directory, entry.name), depth + 1);
    };
    visit(root, 0);
    if (found.length !== 1) throw Error(`Expected exactly one Discord app in Discord's app package; found ${found.length}.`);
    return found[0];
}
/**
 * Unpacks Discord's app package (a Brotli-compressed tar, or a format tar
 * recognizes itself) into a new folder and returns the Discord.app inside it.
 */
export async function extractOfficialMacHost(packageFile: string, destination: string, options: {tar?: string; maximumExpandedBytes?: number;} = {}): Promise<{app: string; topLevel: string[]; modes: LauncherAppModes;}> {
    const tar = options.tar ?? "/usr/bin/tar", limit = options.maximumExpandedBytes ?? MAX_HOST_EXPANDED_BYTES;
    const extracted = path.join(destination, "extracted");
    fs.mkdirSync(destination, {mode: 0o700}); fs.mkdirSync(extracted);
    const head = Buffer.alloc(512), handle = fs.openSync(packageFile, "r");
    let read: number;
    try {read = fs.readSync(handle, head, 0, head.length, 0);}
    finally {fs.closeSync(handle);}
    let archive = packageFile;
    if (!looksLikeTarOrCommonCompression(head.subarray(0, read))) {
        archive = path.join(destination, "package.tar");
        let expanded = 0;
        const bounded = new Transform({transform(chunk: Buffer, _encoding, done) {
            expanded += chunk.length;
            if (expanded > limit) done(Error("Discord's app package expands beyond its byte limit."));
            else done(null, chunk);
        }});
        await pipeline(fs.createReadStream(packageFile), zlib.createBrotliDecompress(), bounded, fs.createWriteStream(archive, {flags: "wx", mode: 0o600}));
    }
    execFileSync(tar, ["-x", "-f", archive, "-C", extracted], {stdio: ["ignore", "pipe", "pipe"], timeout: 600_000, maxBuffer: 16 * 1024 * 1024});
    if (archive !== packageFile) fs.rmSync(archive, {force: true});
    const topLevel = fs.readdirSync(extracted).sort();
    const modes = installLauncherAppModes(extracted);
    const bundle = findOfficialMacHostBundle(extracted);
    if (path.basename(bundle) === "Discord.app") return {app: bundle, topLevel, modes};
    // A package that stores the bundle's contents directly gets a proper bundle name for codesign.
    const named = path.join(destination, "Discord.app");
    fs.renameSync(bundle, named);
    return {app: named, topLevel, modes};
}

const EXECUTABLE_MAGIC = [[0xfe, 0xed, 0xfa, 0xce], [0xfe, 0xed, 0xfa, 0xcf], [0xce, 0xfa, 0xed, 0xfe], [0xcf, 0xfa, 0xed, 0xfe], [0xca, 0xfe, 0xba, 0xbe], [0xbe, 0xba, 0xfe, 0xca]];
function isExecutableFile(file: string): boolean {
    const head = Buffer.alloc(4), handle = fs.openSync(file, "r");
    let read: number;
    try {read = fs.readSync(handle, head, 0, 4, 0);}
    finally {fs.closeSync(handle);}
    if (read >= 2 && head[0] === 0x23 && head[1] === 0x21) return true;
    return read === 4 && EXECUTABLE_MAGIC.some(magic => magic.every((byte, index) => head[index] === byte));
}
export interface LauncherAppModes {
    directories: number; files: number; executables: number; links: number;
    /** Modes as stored in Discord's package, before installing: folders not 0755, files not readable, binaries not executable, unreadable links. */
    changed: {directories: number; files: number; executables: number; links: number;};
    /** The stored modes of Contents/MacOS, for the evidence report. */
    macOS: Record<string, string>;
}
/**
 * Discord's launcher installs its app package with normal app permissions; the
 * package's stored modes need not carry them (its framework links are stored as
 * 000, which codesign cannot read on macOS). Without launching anything, give
 * folders, links, and Mach-O or script files 0755 and other files 0644 (only
 * adding bits), and count every change for the evidence report. Links are
 * changed themselves, never followed.
 */
export function installLauncherAppModes(root: string): LauncherAppModes {
    const result: LauncherAppModes = {directories: 0, files: 0, executables: 0, links: 0, changed: {directories: 0, files: 0, executables: 0, links: 0}, macOS: {}};
    const closedLinks: string[] = [];
    const widen = (target: string, mode: number, wanted: number) => {
        if ((mode & wanted) === wanted) return false;
        fs.chmodSync(target, (mode & 0o7777) | wanted); return true;
    };
    const visit = (directory: string) => {
        result.directories++;
        if (widen(directory, fs.lstatSync(directory).mode, 0o755)) result.changed.directories++;
        for (const entry of fs.readdirSync(directory, {withFileTypes: true})) {
            const target = path.join(directory, entry.name);
            if (entry.isDirectory()) {visit(target); continue;}
            if (entry.isSymbolicLink()) {
                // macOS checks a link's own read permission, and the package stores framework links as 000.
                result.links++;
                if ((fs.lstatSync(target).mode & 0o755) !== 0o755) closedLinks.push(target);
                continue;
            }
            if (!entry.isFile()) continue;
            const mode = fs.lstatSync(target).mode;
            if (path.basename(directory) === "MacOS" && path.basename(path.dirname(directory)) === "Contents") {
                result.macOS[path.relative(root, target).split(path.sep).join("/")] = (mode & 0o7777).toString(8).padStart(4, "0");
            }
            result.files++;
            const readable = widen(target, mode, 0o644);
            const executable = isExecutableFile(target);
            if (executable) result.executables++;
            if (executable && widen(target, fs.lstatSync(target).mode, 0o755)) result.changed.executables++;
            else if (readable) result.changed.files++;
        }
    };
    visit(root);
    if (closedLinks.length && process.platform === "darwin") {
        // chmod -h changes the link itself and never follows it.
        for (let index = 0; index < closedLinks.length; index += 64) execFileSync("/bin/chmod", ["-h", "755", ...closedLinks.slice(index, index + 64)], {stdio: ["ignore", "pipe", "pipe"], timeout: 60_000});
        result.changed.links = closedLinks.length;
    }
    return result;
}

/** Read-only facts about an unpacked app that failed its signature check, for the evidence report. */
function launcherAppDiagnostics(app: string): Record<string, string> {
    const commands: Record<string, [string, string[]]> = {
        user: ["/usr/bin/id", ["-un"]],
        bundle: ["/bin/ls", ["-lde@O", app]],
        contents: ["/bin/ls", ["-le@O", path.join(app, "Contents")]],
        macOS: ["/bin/ls", ["-le@O", path.join(app, "Contents", "MacOS")]],
        attributes: ["/usr/bin/xattr", ["-l", app]],
        appleDouble: ["/usr/bin/find", [app, "-name", "._*", "-print"]],
        flagged: ["/usr/bin/find", [app, "-flags", "+uchg,schg,restricted", "-print"]],
        unreadable: ["/usr/bin/find", [app, "!", "-perm", "-u+r", "-print"]],
        unusualTypes: ["/usr/bin/find", [app, "!", "-type", "f", "!", "-type", "d", "!", "-type", "l", "-print"]],
        links: ["/usr/bin/find", [app, "-type", "l", "-maxdepth", "5", "-exec", "/bin/ls", "-l", "{}", ";"]],
        describe: ["/usr/bin/codesign", ["-dvvv", app]],
        verify: ["/usr/bin/codesign", ["--verify", "--deep", "--strict", "--verbose=4", app]],
        verifyShallow: ["/usr/bin/codesign", ["--verify", "--verbose=4", app]],
        verifyExecutable: ["/usr/bin/codesign", ["--verify", "--verbose=4", path.join(app, "Contents", "MacOS", "Discord")]]
    };
    const result: Record<string, string> = {};
    for (const [name, [file, args]] of Object.entries(commands)) {
        const run = spawnSync(file, args, {encoding: "utf8", timeout: 60_000, maxBuffer: 4 * 1024 * 1024});
        const text = `${run.stdout ?? ""}${run.stderr ?? ""}${run.error ? `\n${run.error.message}` : ""}`.trim();
        result[name] = `exit ${run.status}: ${text.length > 3000 ? `${text.slice(0, 3000)}…` : text}`;
    }
    return result;
}

interface PackageReceipt {
    schemaVersion: number; preview: boolean; notarized: boolean; sourceCommit: string; version: string; candidateLabel: string;
    arch: MacArch; platform: string; stageOnly: boolean; manifestSha256: string;
    zip: {file: string; bytes: number; sha256: string;};
    nativeValidation: {matchingArchitecture: boolean; cliSignatureVerified: boolean; compiledSelfTest: string;};
    officialBundleValidation?: unknown;
}
export async function verifyOfficialMacPackage(outputInput: string, reportInput: string): Promise<void> {
    if (process.platform !== "darwin" || !["arm64", "x64"].includes(process.arch)) throw Error("Official bundle validation requires a native macOS runner.");
    const repo = path.resolve(import.meta.dir, ".."), output = fs.realpathSync(outputInput), reportDirectory = path.resolve(reportInput);
    const git = (args: string[]) => execFileSync("git", args, {cwd: repo, encoding: "utf8"}).trim();
    if (fs.existsSync(reportDirectory) || !path.relative(repo, reportDirectory).startsWith(`..${path.sep}`)) throw Error("Use a new evidence directory outside the source checkout.");
    const receiptFile = path.join(output, "macos-package-receipt.json"), receiptHash = macHash(receiptFile);
    if (fs.statSync(receiptFile).size > 1024 * 1024) throw Error("The package receipt is too large.");
    const receipt = JSON.parse(fs.readFileSync(receiptFile, "utf8")) as PackageReceipt;
    if (receipt.schemaVersion !== 1 || !receipt.preview || receipt.notarized || receipt.stageOnly || receipt.platform !== "darwin" || receipt.arch !== process.arch
        || !/^[a-f0-9]{40}$/.test(receipt.sourceCommit) || !/^\d+\.\d+\.\d+$/.test(receipt.version) || !/^v\d+\.\d+\.\d+(?:-[a-z0-9][a-z0-9.-]*)?$/i.test(receipt.candidateLabel)
        || !receipt.nativeValidation?.matchingArchitecture || !receipt.nativeValidation.cliSignatureVerified || receipt.nativeValidation.compiledSelfTest !== "PASS" || receipt.officialBundleValidation !== undefined) throw Error("A fresh matching native package and compiled self-test are required.");
    if (git(["rev-parse", "HEAD"]) !== receipt.sourceCommit || git(["status", "--porcelain=v1", "--untracked-files=all"])) throw Error("The official check requires the package's exact clean source commit.");
    const name = `Solcord-macOS-${receipt.arch}-${receipt.candidateLabel}`, zip = path.join(output, `${name}.zip`);
    if (receipt.zip?.file !== `${name}.zip` || fs.statSync(zip).size !== receipt.zip.bytes || macHash(zip) !== receipt.zip.sha256) throw Error("The package ZIP changed before official-bundle verification.");
    const {manifest, artifact} = readMacPackage(path.join(output, name), receipt.manifestSha256);
    if (manifest.sourceCommit !== receipt.sourceCommit || manifest.version !== receipt.version || manifest.candidateLabel !== receipt.candidateLabel) throw Error("Package identities do not match.");
    fs.mkdirSync(reportDirectory, {recursive: true});
    const temporary = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), "solcord-official-macos-"));
    const image = path.join(temporary, "Discord.dmg"), mount = path.join(temporary, "readonly-mount"), home = path.join(temporary, "disposable-home");
    fs.mkdirSync(mount); fs.mkdirSync(home); let mounted = false, mountAttempted = false, detached = false, failure: unknown;
    let downloaded: Awaited<ReturnType<typeof downloadOfficialMacDMG>> | undefined;
    let host: (Awaited<ReturnType<typeof downloadOfficialMacHost>> & {topLevel?: string[]; modes?: LauncherAppModes; diagnostics?: Record<string, string>;}) | undefined, layout: "app" | "launcher" | undefined;
    let originalPreserved = false, lifecycleVerified = false;
    const command = (file: string, args: string[], input?: string) => execFileSync(file, args, {encoding: "utf8", input, timeout: 240_000, maxBuffer: 4 * 1024 * 1024, stdio: ["pipe", "pipe", "pipe"]});
    const plistJSON = (text: string) => JSON.parse(command("/usr/bin/plutil", ["-convert", "json", "-o", "-", "-"], text)) as {"system-entities"?: Array<{"mount-point"?: string;}>;};
    try {
        downloaded = await downloadOfficialMacDMG(image, receipt.arch);
        mountAttempted = true;
        const attached = command("/usr/bin/hdiutil", ["attach", "-readonly", "-nobrowse", "-noautoopen", "-mountpoint", mount, "-plist", image]);
        if (!plistJSON(attached)["system-entities"]?.some(entity => entity["mount-point"] === mount)) throw Error("The image did not mount at the exact owned mount point.");
        mounted = true;
        const imageApp = path.join(mount, "Discord.app"), native = createMacNativeAdapter(path.join(home, "Applications", "Solcord"));
        let source = imageApp; layout = "app";
        if (isMacLauncherBundle(imageApp)) {
            // Check Discord's signed launcher as shipped, then use the app it would install.
            layout = "launcher"; native.verifySignature(imageApp);
            const packageFile = path.join(temporary, "full.distro");
            host = await downloadOfficialMacHost(packageFile, receipt.arch);
            const unpacked = await extractOfficialMacHost(packageFile, path.join(temporary, "launcher-app"));
            host = {...host, topLevel: unpacked.topLevel, modes: unpacked.modes}; source = unpacked.app;
        }
        try {native.verifySource(source, "stable");}
        catch (error) {
            if (host) host = {...host, diagnostics: launcherAppDiagnostics(source)};
            throw error;
        }
        const original = macBundleHash(source);
        const profile = path.join(home, "Library", "Application Support", "discord", "profile-sentinel"), addons = path.join(home, "Library", "Application Support", "BetterDiscord", "plugins", "owner-sentinel");
        for (const file of [profile, addons]) {fs.mkdirSync(path.dirname(file), {recursive: true}); fs.writeFileSync(file, "unchanged-private-fixture");}
        const installer = new MacInstaller(home, "stable", native);
        installer.install(source, manifest, artifact); installer.verify();
        installer.install(source, manifest, artifact); installer.verify();
        installer.rollback(); installer.verify();
        installer.uninstall();
        native.verifySource(source, "stable");
        originalPreserved = original === macBundleHash(source);
        if (!originalPreserved || fs.existsSync(installer.target) || [profile, addons].some(file => fs.readFileSync(file, "utf8") !== "unchanged-private-fixture")) throw Error("Official-bundle validation changed its source or disposable profile sentinels.");
        lifecycleVerified = true;
    }
    catch (error) {failure = error;}
    finally {
        if (mountAttempted) {
            try {command("/usr/bin/hdiutil", ["detach", mount]); detached = true;}
            catch (error) {failure = failure ? new AggregateError([failure, error], "Validation and exact mount cleanup failed.") : error;}
        }
    }
    const report = {kind: "solcord-macos-official-bundle-validation",
passed: !failure && lifecycleVerified,
sourceCommit: receipt.sourceCommit,
version: receipt.version,
arch: receipt.arch,
packageZipSha256: receipt.zip.sha256,
        originalPreserved,
profilesPreserved: lifecycleVerified,
lifecycle: ["install", "verify", "repair", "rollback", "uninstall"],
launchedDiscord: false,
readOnlyMount: mounted,
exactMountDetached: detached,
        download: downloaded,
        layout: layout ?? null,
        launcherApp: host ?? null,
failure: failure instanceof Error ? failure.message : failure ? "Unknown validation failure" : null};
    const reportFile = path.join(reportDirectory, "official-bundle-validation.json"); fs.writeFileSync(reportFile, JSON.stringify(report, null, 2) + "\n", {flag: "wx"});
    if (failure) throw failure;
    if (macHash(receiptFile) !== receiptHash || macHash(zip) !== receipt.zip.sha256 || git(["rev-parse", "HEAD"]) !== receipt.sourceCommit || git(["status", "--porcelain=v1", "--untracked-files=all"])) throw Error("Source or package changed during official-bundle verification; no successful receipt was written.");
    receipt.officialBundleValidation = {...report, reportSha256: macHash(reportFile)};
    const staging = path.join(output, `.official-validation-${crypto.randomUUID()}.tmp`);
    const handle = fs.openSync(staging, "wx", 0o600);
    try {fs.writeFileSync(handle, JSON.stringify(receipt, null, 2) + "\n"); fs.fsyncSync(handle);}
    finally {fs.closeSync(handle);}
    fs.renameSync(staging, receiptFile);
    const tested = host ? `the app Discord's launcher installs (${host.version})` : "the image's Discord app";
    console.log(`Official Discord macOS ${receipt.arch}, ${tested}: copy/sign/verify/repair/rollback/uninstall PASS; no launch.`);
}
if (import.meta.main) {
    const [output, report] = process.argv.slice(2);
    if (!output || !report || process.argv.length !== 4) throw Error("Usage: bun scripts/verify-solcord-macos-official.ts <package-output-directory> <new-evidence-directory>");
    await verifyOfficialMacPackage(output, report);
}
