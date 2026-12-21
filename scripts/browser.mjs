// Loads the built package as an ES module in headless Chromium. The page origin is fake: `page.route` answers each
// request from `dist/`, because Chromium refuses a module import from `file://`.
import { readFile } from "node:fs/promises";

import { chromium } from "playwright";

import { sourceNames, sameNames } from "./names.mjs";

const origin = "http://tlog.test";
const dist = new URL("../dist/", import.meta.url);
const failures = [];

const browser = await chromium.launch();
try {
    const page = await browser.newPage();
    page.on("pageerror", (error) => failures.push(`page error: ${error.message}`));
    page.on("requestfailed", (request) => failures.push(`request failed: ${request.url()} ${request.failure()?.errorText ?? ""}`));
    await page.route(`${origin}/**`, async (route) => {
        const { pathname } = new URL(route.request().url());
        if (pathname === "/") {
            await route.fulfill({ contentType: "text/html", body: "<!doctype html><title>tlog</title>" });
            return;
        }
        const body = await readFile(new URL(`.${pathname}`, dist)).catch(() => undefined);
        await (body === undefined ? route.fulfill({ status: 404 }) : route.fulfill({ contentType: "text/javascript", body }));
    });
    await page.goto(`${origin}/`);
    const built = await page
        .evaluate(async () => Object.keys(await import("/index.js")).sort())
        .catch((error) => {
            failures.push(`import failed: ${error.message}`);
            return [];
        });
    failures.push(...sameNames(`Chromium ${browser.version()}`, built, await sourceNames()));
} finally {
    await browser.close();
}

if (failures.length > 0) {
    console.error(`browser: ${failures.join("\n")}`);
    process.exit(1);
}
console.log(`browser: dist/ loads in Chromium ${browser.version()}`);
