// Adapted from BetterDiscord upstream (Apache-2.0, builtins/performance.ts).
import Builtin from "@structs/builtin";
import {removeCostlyDiscordRules} from "@modules/solcord/discord-css-fixes";

const SHEETS = "link[rel=\"stylesheet\"]";

/** Stop watching for Discord's stylesheets after this long, whether or not a rule was found. */
const WATCH_LIMIT_MS = 120_000;

export default new class Performance extends Builtin {
    found = false;
    observer?: MutationObserver;
    timer?: ReturnType<typeof setTimeout>;

    get name() {return "Performance";}

    isSheet(node: Node): node is HTMLLinkElement {
        return node.nodeType === Node.ELEMENT_NODE && (node as HTMLElement).matches(SHEETS);
    }

    stopWatching() {
        this.observer?.disconnect();
        this.observer = undefined;
        if (this.timer) clearTimeout(this.timer);
        this.timer = undefined;
    }

    handleSheet(sheet: CSSStyleSheet | null) {
        if (!sheet || this.found) return;
        if (!removeCostlyDiscordRules(sheet)) return;
        this.found = true;
        this.stopWatching();
    }

    handleNode(node: Node) {
        if (!this.isSheet(node)) return;
        if (node.sheet) return this.handleSheet(node.sheet);
        node.addEventListener("load", () => this.handleSheet(node.sheet), {once: true});
    }

    async initialize() {
        document.querySelectorAll(SHEETS).forEach(node => this.handleNode(node));
        if (this.found) return;
        // Watch only the head's own children (new stylesheets), and only while Discord loads.
        this.observer = new MutationObserver(mutations => {
            for (const mutation of mutations) {
                for (let index = 0; index < mutation.addedNodes.length; index++) this.handleNode(mutation.addedNodes[index]);
            }
        });
        this.observer.observe(document.head, {childList: true});
        this.timer = setTimeout(() => this.stopWatching(), WATCH_LIMIT_MS);
    }
};
