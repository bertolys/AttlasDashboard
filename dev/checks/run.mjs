// Behaviour checks of the built bundle against the demo house (dev/harness.html with
// dev/mock-hass.js, fictional entities only). Run `npm run build` first, then:
//   npm run check            all *.check.mjs files
//   npm run check -- doors   only files whose name contains "doors"
// Needs Playwright with Chromium, like `npm run screenshots`.
import { createServer } from "node:http";
import { readFile, readdir } from "node:fs/promises";
import { dirname, extname, join, normalize } from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";

let chromium;
try {
  ({ chromium } = await import("playwright"));
} catch {
  try {
    ({ chromium } = createRequire(import.meta.url)("playwright")); // globally installed (NODE_PATH)
  } catch {}
}
if (!chromium) {
  console.error("Playwright is not installed. Run: npm i -D playwright && npx playwright install chromium");
  process.exit(1);
}

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..", "..");
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".jpg": "image/jpeg", ".png": "image/png", ".svg": "image/svg+xml" };
const server = createServer(async (req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, "http://x").pathname)).replace(/^([/\\])+/, "");
  try {
    const body = await readFile(join(root, path));
    res.writeHead(200, { "content-type": TYPES[extname(path)] ?? "application/octet-stream" }).end(body);
  } catch {
    res.writeHead(404).end();
  }
});
await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
const base = `http://127.0.0.1:${server.address().port}/dev/harness.html?view=`;
const browser = await chromium.launch();

let failed = 0;
let passed = 0;
/** One check function per file: results are printed together when the file is done (files run side by side). */
const checker = (lines) => (name, ok, detail = "") => {
  ok ? passed++ : failed++;
  lines.push(`${ok ? "PASS" : "FAIL"}  ${name}${!ok && detail !== "" ? `  (${detail})` : ""}`);
};

/** Opens a view of the demo house. Helpers act on the <atlas-view> element like Home Assistant would. */
const open = async (view, width = 1600, height = 1000) => {
  const page = await browser.newPage({ viewport: { width, height } });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(base + view);
  await page.waitForFunction(() => document.querySelector("atlas-view")?.shadowRoot?.querySelector(".main"));
  const settle = () => page.evaluate(() => document.querySelector("atlas-view").updateComplete);
  await settle();
  return {
    page,
    errors,
    /** New state for an entity (a new hass object, never a mutation: atlas-view compares old and new). */
    set: async (id, state, attributes = {}) => {
      await page.evaluate(([id, state, attributes]) => {
        const el = document.querySelector("atlas-view");
        const s = el.hass.states[id] ?? { entity_id: id, attributes: {}, last_changed: new Date().toISOString(), last_updated: new Date().toISOString() };
        el.hass = { ...el.hass, states: { ...el.hass.states, [id]: { ...s, state, attributes: { ...s.attributes, ...attributes } } } };
      }, [id, state, attributes]);
      await settle();
    },
    /** Changes the dashboard config; `fn` gets a copy of it and runs in the page (no outer variables). */
    config: async (fn) => {
      await page.evaluate((src) => {
        const el = document.querySelector("atlas-view");
        const atlas = structuredClone(el._config.atlas);
        new Function("c", `(${src})(c)`)(atlas);
        el.setConfig({ ...el._config, atlas });
      }, fn.toString());
      await settle();
    },
    text: async (sel) => (await page.locator(sel).allTextContents()).map((t) => t.replace(/\s+/g, " ").trim()),
    width: () => page.evaluate(() => document.documentElement.scrollWidth),
    views: () => page.evaluate(async () => {
      const { mockHass } = await import("/dev/mock-hass.js");
      const d = await customElements.get("ll-strategy-dashboard-atlas-home").generate(window.atlasConfig, mockHass);
      return d.views.map((v) => v.path);
    }),
    close: () => page.close(),
  };
};

const only = process.argv[2] ?? "";
const files = (await readdir(here)).filter((f) => f.endsWith(".check.mjs") && f.includes(only)).sort();
await Promise.all(files.map(async (f) => {
  const lines = [];
  const check = checker(lines);
  try {
    await (await import(pathToFileURL(join(here, f)).href)).default({ open, check });
  } catch (e) {
    check(`${f} ran to the end`, false, e.stack);
  }
  console.log([``, f, ...lines].join("\n"));
}));
await browser.close();
server.close();
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed || !passed ? 1 : 0);
