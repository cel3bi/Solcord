// SPDX-License-Identifier: Apache-2.0
/**
 * Renders the Solcord shell concepts (research) from tests/fixtures/solcord-shell-concepts.html
 * in an owned headless Chromium: stock layout, Solcord 2.0.6 with its Default theme, and each
 * concept. Every capture publishes its own geometry and contrast checks; the run fails if any
 * check fails. Representative fixture evidence, not live Discord acceptance.
 *
 * Usage: node scripts/render-solcord-shell-concepts.mjs [output-dir]
 */
import {execFileSync} from "node:child_process";
import {existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {basename, dirname, resolve} from "node:path";
import {fileURLToPath, pathToFileURL} from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const fixture = resolve(root, "tests/fixtures/solcord-shell-concepts.html");
const output = resolve(process.argv[2] || resolve(root, "outputs/solcord-shell-concepts"));
const candidates = process.platform === "win32"
    ? ["C:/Program Files/Google/Chrome/Application/chrome.exe", "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe", "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe", "C:/Program Files/Microsoft/Edge/Application/msedge.exe"]
    : ["/usr/bin/google-chrome", "/usr/bin/chromium", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"];
const browser = process.env.SOLCORD_UI_BROWSER || candidates.find(existsSync);
if (!browser) throw new Error("No supported headless Chromium browser was found. Set SOLCORD_UI_BROWSER to an absolute executable path.");

const scenarios = [
    ["stock", "look=stock"],
    ["current-default", "look=default"],
    ["rules", "look=shell"],
    ["material", "look=material"],
    ["ledger", "look=shell&messages=ledger"],
    ["conversation", "look=shell&messages=conversation"],
    ["rules-square", "look=shell&family=square"],
    ["current-default-overlay", "look=default&overlay=1"],
    ["rules-overlay", "look=shell&overlay=1"],
    ["material-overlay", "look=material&overlay=1"]
].map(([name, query]) => ({name: `shell-${name}-1366x768`, width: 1366, height: 768, query}));
scenarios.push(
    {name: "shell-rules-1920x1080", width: 1920, height: 1080, query: "look=shell"},
    {name: "shell-rules-effective-125", width: 1093, height: 614, query: "look=shell"},
    {name: "shell-rules-effective-150", width: 911, height: 512, query: "look=shell"},
    {name: "shell-ledger-effective-150", width: 911, height: 512, query: "look=shell&messages=ledger"},
    {name: "shell-conversation-effective-150", width: 911, height: 512, query: "look=shell&messages=conversation"}
);

function invoke(url, scenario, extraArgs) {
    const profile = mkdtempSync(resolve(tmpdir(), "solcord-shell-"));
    try {
        return execFileSync(browser, [
            "--headless=new", "--disable-gpu", "--disable-background-networking", "--disable-component-update",
            "--disable-default-apps", "--disable-extensions", "--disable-sync", "--metrics-recording-only",
            "--no-default-browser-check", "--no-first-run", `--user-data-dir=${profile}`,
            `--window-size=${scenario.width},${scenario.height}`, "--virtual-time-budget=1500", ...extraArgs, url
        ], {encoding: "utf8", maxBuffer: 8 * 1024 * 1024, timeout: 30_000, windowsHide: true});
    }
    finally {
        rmSync(profile, {recursive: true, force: true});
    }
}

mkdirSync(output, {recursive: true});
const records = [];
for (const scenario of scenarios) {
    const url = `${pathToFileURL(fixture).href}?${scenario.query}`;
    const screenshot = resolve(output, `${scenario.name}.png`);
    invoke(url, scenario, [`--screenshot=${screenshot}`]);
    const dom = invoke(url, scenario, ["--dump-dom"]);
    const encoded = dom.match(/data-fixture-result="([A-Za-z0-9+/=]+)"/)?.[1];
    if (!encoded) {
        const encodedError = dom.match(/data-fixture-error="([A-Za-z0-9+/=]+)"/)?.[1];
        throw new Error(`The ${scenario.name} capture did not publish a result. ${encodedError ? Buffer.from(encodedError, "base64").toString("utf8") : ""}`);
    }
    records.push({...scenario, screenshot: basename(screenshot), measurement: JSON.parse(Buffer.from(encoded, "base64").toString("utf8"))});
}

const failed = records.filter(record => !record.measurement.pass);
writeFileSync(resolve(output, "manifest.json"), `${JSON.stringify({
    generatedAt: new Date().toISOString(),
    evidenceKind: "representative fixture with invented content using the production Solcord stylesheets; not live Discord acceptance",
    browser, fixture: "tests/fixtures/solcord-shell-concepts.html", records, pass: failed.length === 0
}, null, 2)}\n`);
console.log(`${failed.length ? "FAIL" : "PASS"}: ${records.length} shell concept capture(s).`);
for (const record of failed) console.log(`  ${record.name}: ${JSON.stringify(record.measurement)}`);
console.log(resolve(output, "manifest.json"));
if (failed.length) process.exitCode = 1;
