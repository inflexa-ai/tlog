// A page in headless Chromium that loads the built package as an ES module. The page origin is fake: `page.route` answers
// each request from the repository, because Chromium refuses a module import from `file://`.
import { readFile } from "node:fs/promises";
import { stripTypeScriptTypes } from "node:module";

import { chromium } from "playwright";

import manifest from "../package.json" with { type: "json" };

const root = new URL("../", import.meta.url);
const SERVED = ["/dist/", "/scripts/", "/src/test/", "/node_modules/@noble/"];

const imports = Object.fromEntries(Object.keys(manifest.dependencies).map((name) => [`${name}/`, `/node_modules/${name}/`]));
const html = `<!doctype html><title>tlog</title><script type="importmap">${JSON.stringify({ imports })}</script>`;

async function answer(route) {
    const { pathname } = new URL(route.request().url());
    if (pathname === "/") return route.fulfill({ contentType: "text/html", body: html });
    const text = SERVED.some((folder) => pathname.startsWith(folder))
        ? await readFile(new URL(`.${pathname}`, root), "utf8").catch(() => undefined)
        : undefined;
    if (text === undefined) return route.fulfill({ status: 404 });
    if (pathname.endsWith(".json")) return route.fulfill({ contentType: "application/json", body: text });
    return route.fulfill({ contentType: "text/javascript", body: pathname.endsWith(".ts") ? stripTypeScriptTypes(text) : text });
}

/** Calls `use` with a function that opens a page of an origin, and returns the Chromium version and the page errors. */
export async function withChromium(use) {
    const failures = [];
    const browser = await chromium.launch();
    try {
        await use(async (origin) => {
            const page = await browser.newPage();
            page.on("pageerror", (error) => failures.push(`page error: ${error.message}`));
            page.on("requestfailed", (request) => failures.push(`request failed: ${request.url()} ${request.failure()?.errorText ?? ""}`));
            await page.route(`${origin}/**`, answer);
            await page.goto(`${origin}/`);
            return page;
        });
    } catch (error) {
        failures.push(error.message);
    } finally {
        await browser.close();
    }
    return { version: browser.version(), failures };
}
