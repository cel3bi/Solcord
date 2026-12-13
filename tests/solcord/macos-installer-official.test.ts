import {describe, expect, test} from "bun:test";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import crypto from "node:crypto";
import zlib from "node:zlib";
import {execFileSync} from "node:child_process";
import {downloadOfficialMacDMG, downloadOfficialMacHost, extractOfficialMacHost, findOfficialMacHostBundle, installLauncherAppModes, isOfficialMacDownloadURL, isOfficialMacHostPackageURL, officialMacHostManifestURL, selectOfficialMacHost} from "../../scripts/verify-solcord-macos-official";

const CDN = "https://stable.dl2.discordapp.net/distro/app/stable/osx/universal/0.0.421/Discord.dmg";
describe("official macOS bundle download boundary", () => {
    test("only the observed official stable macOS API and CDN shapes are allowed", () => {
        expect(isOfficialMacDownloadURL(CDN, "arm64")).toBe(true);
        expect(isOfficialMacDownloadURL("https://discord.com/api/downloads/distributions/app/installers/latest?arch=x64&channel=stable&platform=osx", "x64")).toBe(true);
        for (const url of ["http://discord.com/api/download?platform=osx", "https://discord.com.evil.test/api/download?platform=osx", "https://user:secret@discord.com/api/download?platform=osx", CDN + "?credential=value", CDN.replace("stable.dl2", "unverified"), CDN.replace("/stable/", "/canary/"), "https://discord.com/api/downloads/distributions/app/installers/latest?arch=x64&channel=stable&platform=osx&extra=1"]) expect(isOfficialMacDownloadURL(url, "arm64")).toBe(false);
    });
    test("redirects stay allowlisted, omit credentials and stream the exact bounded bytes", async () => {
        const folder = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "solcord-official-download-test-"))), file = path.join(folder, "Discord.dmg");
        const calls: Array<{url: string; options: RequestInit;}> = [];
        const result = await downloadOfficialMacDMG(file, "arm64", {fetcher: async (url, options) => {calls.push({url, options}); return calls.length === 1 ? new Response(null, {status: 302, headers: {location: CDN}}) : new Response("controlled-dmg");}});
        expect(fs.readFileSync(file, "utf8")).toBe("controlled-dmg"); expect(result.bytes).toBe(14); expect(result.url).toBe(CDN);
        expect(calls).toHaveLength(2); expect(calls.every(call => call.options.credentials === "omit" && call.options.redirect === "manual")).toBe(true);
    });
    test("an untrusted redirect is never fetched and an oversized body stops before accepting an image", async () => {
        const folder = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "solcord-official-download-test-"))); let requests = 0;
        await expect(downloadOfficialMacDMG(path.join(folder, "outside.dmg"), "arm64", {fetcher: async () => {requests++; return new Response(null, {status: 302, headers: {location: "https://other.test/Discord.dmg"}});}})).rejects.toThrow("allowlist");
        expect(requests).toBe(1); expect(fs.existsSync(path.join(folder, "outside.dmg"))).toBe(false);
        await expect(downloadOfficialMacDMG(path.join(folder, "large.dmg"), "arm64", {maximumBytes: 4, fetcher: async () => new Response("too-large")})).rejects.toThrow("byte limit");
    });
    test("redirect loops, empty images and existing destination files fail closed", async () => {
        const folder = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "solcord-official-download-test-"))); let requests = 0;
        await expect(downloadOfficialMacDMG(path.join(folder, "loop.dmg"), "arm64", {fetcher: async () => {requests++; return new Response(null, {status: 302, headers: {location: CDN}});}})).rejects.toThrow("redirect limit"); expect(requests).toBe(5);
        await expect(downloadOfficialMacDMG(path.join(folder, "empty.dmg"), "arm64", {fetcher: async () => new Response("")})).rejects.toThrow("empty");
        const file = path.join(folder, "owner.dmg"); fs.writeFileSync(file, "preserve-me");
        await expect(downloadOfficialMacDMG(file, "arm64", {fetcher: async () => new Response("new")})).rejects.toThrow(); expect(fs.readFileSync(file, "utf8")).toBe("preserve-me");
    });
});

const HOST = "https://stable.dl2.discordapp.net/distro/app/stable/osx/universal/0.0.427/full.distro";
const hostManifest = (body: string, overrides: Record<string, unknown> = {}) => ({full: {host_version: [0, 0, 427], package_sha256: crypto.createHash("sha256").update(body).digest("hex"), package_size: Buffer.byteLength(body), url: HOST, ...overrides}, deltas: [], modules: {}});
const systemTar = process.platform === "win32" ? path.join(process.env.SystemRoot ?? "C:\\Windows", "System32", "tar.exe") : "tar";
describe("the app behind Discord's macOS launcher", () => {
    test("only Discord's stable macOS app package on its CDN is allowed, for the manifest's own version", () => {
        expect(isOfficialMacHostPackageURL(HOST)).toBe(true); expect(isOfficialMacHostPackageURL(HOST, "0.0.427")).toBe(true);
        expect(isOfficialMacHostPackageURL(HOST, "0.0.426")).toBe(false);
        for (const url of [HOST.replace("https:", "http:"), HOST + "?token=value", HOST.replace("stable.dl2", "other"), HOST.replace("/stable/osx/", "/canary/osx/"), HOST.replace("full.distro", "from/0.0.426"), HOST.replace("stable.dl2.discordapp.net", "user:secret@stable.dl2.discordapp.net")]) expect(isOfficialMacHostPackageURL(url)).toBe(false);
        expect(officialMacHostManifestURL("arm64")).toBe("https://updates.discord.com/distributions/app/manifests/latest?channel=stable&platform=osx&arch=arm64");
    });
    test("the manifest must name a version, hash, bounded size and allowlisted URL", () => {
        expect(selectOfficialMacHost(hostManifest("package"))).toEqual({version: "0.0.427", url: HOST, sha256: crypto.createHash("sha256").update("package").digest("hex"), bytes: 7});
        for (const [override, message] of [[{host_version: [0, 0]}, "version"], [{package_sha256: "ABC"}, "hash"], [{package_size: 0}, "size"], [{package_size: 1024 ** 4}, "size"], [{url: HOST.replace("0.0.427", "0.0.426")}, "allowlist"]] as const) {
            expect(() => selectOfficialMacHost(hostManifest("package", override))).toThrow(message);
        }
        expect(() => selectOfficialMacHost(null)).toThrow("version");
    });
    test("the package download keeps credentials out and must match the manifest's size and SHA-256", async () => {
        const folder = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "solcord-official-host-test-")));
        const calls: Array<{url: string; options: RequestInit;}> = [];
        const fetcher = (body: string, served = body) => async (url: string, options: RequestInit) => {calls.push({url, options}); return calls.length % 2 === 1 ? Response.json(hostManifest(body)) : new Response(served);};
        const result = await downloadOfficialMacHost(path.join(folder, "full.distro"), "x64", {fetcher: fetcher("package")});
        expect(result.version).toBe("0.0.427"); expect(fs.readFileSync(path.join(folder, "full.distro"), "utf8")).toBe("package");
        expect(calls[0].url).toBe(officialMacHostManifestURL("x64")); expect(calls[1].url).toBe(HOST);
        expect(calls.every(call => call.options.credentials === "omit" && call.options.redirect === "manual")).toBe(true);
        await expect(downloadOfficialMacHost(path.join(folder, "changed.distro"), "x64", {fetcher: fetcher("package", "pack4ge")})).rejects.toThrow("SHA-256");
        await expect(downloadOfficialMacHost(path.join(folder, "redirected.distro"), "x64", {fetcher: async () => new Response(null, {status: 302, headers: {location: "https://other.test/"}})})).rejects.toThrow("HTTP 302");
    });
    const packApp = (root: string, prefix: string) => {
        const resources = path.join(root, prefix, "Contents", "Resources"); fs.mkdirSync(resources, {recursive: true});
        fs.writeFileSync(path.join(root, prefix, "Contents", "Info.plist"), "controlled-info"); fs.writeFileSync(path.join(resources, "app.asar"), "controlled-archive");
        const tar = path.join(path.dirname(root), `${path.basename(root)}.tar`);
        execFileSync(systemTar, ["-c", "-f", tar, "-C", root, prefix.split("/")[0]]);
        return tar;
    };
    test("a Brotli-compressed package unpacks to its single Discord app", async () => {
        const folder = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "solcord-official-host-test-")));
        const tar = packApp(path.join(folder, "source"), "files/Discord.app"), distro = path.join(folder, "full.distro");
        fs.writeFileSync(distro, zlib.brotliCompressSync(fs.readFileSync(tar)));
        const {app, topLevel, modes} = await extractOfficialMacHost(distro, path.join(folder, "out"), {tar: systemTar});
        expect(path.basename(app)).toBe("Discord.app"); expect(fs.readFileSync(path.join(app, "Contents", "Resources", "app.asar"), "utf8")).toBe("controlled-archive");
        expect(topLevel).toEqual(["files"]); expect(modes.files).toBe(2);
        expect(fs.existsSync(path.join(folder, "out", "package.tar"))).toBe(false);
        await expect(extractOfficialMacHost(distro, path.join(folder, "bounded"), {tar: systemTar, maximumExpandedBytes: 16})).rejects.toThrow("byte limit");
    });
    test("a plain tar whose files are the bundle's contents is named Discord.app; two apps are refused", async () => {
        const folder = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "solcord-official-host-test-")));
        const {app} = await extractOfficialMacHost(packApp(path.join(folder, "contents"), "files"), path.join(folder, "out"), {tar: systemTar});
        expect(app).toBe(path.join(folder, "out", "Discord.app")); expect(fs.existsSync(path.join(app, "Contents", "Info.plist"))).toBe(true);
        const twice = path.join(folder, "twice"); packApp(twice, "files/A.app"); fs.rmSync(`${twice}.tar`);
        const tar = packApp(twice, "files/B.app");
        await expect(extractOfficialMacHost(tar, path.join(folder, "two"), {tar: systemTar})).rejects.toThrow("found 2");
        expect(() => findOfficialMacHostBundle(path.join(folder, "contents"))).not.toThrow();
    });
    test.skipIf(process.platform === "win32")("unpacked files get normal app permissions, only ever adding bits, without following links", () => {
        const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "solcord-official-modes-test-")));
        const macOS = path.join(root, "Discord.app", "Contents", "MacOS"), resources = path.join(root, "Discord.app", "Contents", "Resources");
        fs.mkdirSync(macOS, {recursive: true}); fs.mkdirSync(resources, {recursive: true});
        const binary = path.join(macOS, "Discord"), script = path.join(resources, "helper.sh"), data = path.join(resources, "app.asar"), outside = path.join(os.tmpdir(), `solcord-modes-outside-${crypto.randomUUID()}`);
        fs.writeFileSync(binary, Buffer.from([0xcf, 0xfa, 0xed, 0xfe, 0, 0, 0, 0]), {mode: 0o600}); fs.writeFileSync(script, "#!/bin/sh\n", {mode: 0o644});
        fs.writeFileSync(data, "archive", {mode: 0o600}); fs.writeFileSync(outside, "owner", {mode: 0o600});
        const link = path.join(resources, "link"); fs.symlinkSync(outside, link); fs.chmodSync(resources, 0o700);
        // Discord's package stores framework links as 000; only macOS keeps a link's own mode.
        const darwin = process.platform === "darwin";
        if (darwin) execFileSync("/bin/chmod", ["-h", "000", link]);
        const modes = installLauncherAppModes(root);
        const mode = (file: string) => fs.statSync(file).mode & 0o777;
        expect([mode(binary), mode(script), mode(data), mode(resources), mode(outside)]).toEqual([0o755, 0o755, 0o644, 0o755, 0o600]);
        if (darwin) expect(fs.lstatSync(link).mode & 0o777).toBe(0o755);
        expect(modes.executables).toBe(2); expect(modes.links).toBe(1);
        expect(modes.changed).toEqual({directories: 2, files: 1, executables: 2, links: darwin ? 1 : 0});
        expect(modes.macOS).toEqual({"Discord.app/Contents/MacOS/Discord": "0600"});
        fs.rmSync(outside);
    });
});
