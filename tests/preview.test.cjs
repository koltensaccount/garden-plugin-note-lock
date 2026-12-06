const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const http = require("node:http");
const nunjucks = require("nunjucks");
const { chromium } = require("playwright-core");
const { findBrowserExecutable } = require("./browser-helper.cjs");
const root = path.resolve(__dirname, "..");
const chrome = findBrowserExecutable();

test("actual core hover previews cannot fetch or show locked notes, including cached fragments, backlinks, and dynamic links", { timeout: 60000 }, async () => {
  assert(chrome, "Install Chrome/Edge/Playwright Chromium or set CHROME_PATH");
  const env = new nunjucks.Environment(new nunjucks.FileSystemLoader([path.join(root, "templates"), path.join(root, "tests/fixtures")]), { autoescape: true });
  let collect;
  const settings = { defaultPassword: "preview fixture only", notePasswords: '{"/override/":"preview fixture only"}' };
  require("../index.js").setupEleventy({ on() {}, addCollection(name, cb) { collect = cb; }, addFilter(name, cb) { env.addFilter(name, cb); } }, { settings });
  collect({ getAll: () => [{ url: "/locked/", data: { "dg-note-properties": { lock: true } } }, { url: "/ordinary/", data: { lock: false } }] });
  const counts = new Map();
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, "http://localhost");
    if (/^\/(assets|styles)\//.test(url.pathname)) {
      const file = path.join(root, url.pathname);
      res.setHeader("Content-Type", file.endsWith(".js") ? "text/javascript" : "text/css");
      return res.end(fs.readFileSync(file));
    }
    counts.set(url.pathname, (counts.get(url.pathname) || 0) + 1);
    const locked = url.pathname === "/locked/";
    const ctx = { page: { url: url.pathname }, "dg-note-properties": { lock: locked }, pluginSettings: settings, settings: { dgLinkPreview: true } };
    const content = url.pathname === "/"
      ? '<a id="locked" class="internal-link" href="/locked/#hidden"><span>Protected</span></a><div class="backlink-card"><a id="override" href="/override/">Override</a></div><a id="ordinary" class="internal-link" href="/ordinary/">Ordinary</a>'
      : locked || url.pathname === "/override/"
        ? '<h1 id="hidden">PRIVATE_FIXTURE_ONLY</h1><p>PRIVATE_BODY_FIXTURE_ONLY</p>'
        : "<h1>Ordinary note</h1><p>PUBLIC_FIXTURE_ONLY</p>";
    const manifest = require("../garden-plugin.json");
    res.setHeader("Content-Type", "text/html");
    res.end('<!doctype html><html><head><meta name="viewport" content="width=device-width">' + env.render("lock.njk", ctx) + manifest.styles.map(f => `<link rel="stylesheet" href="/${f}">`).join("") + manifest.scripts.map(f => `<script defer src="/${f}"></script>`).join("") + '</head><body><main class="content">' + content + "</main>" + env.render("core-link-preview.njk", ctx) + env.render("preview.njk", ctx) + "</body></html>");
  });
  await new Promise(r => server.listen(0, "127.0.0.1", r));
  const browser = await chromium.launch({ executablePath: chrome, headless: true, args: ["--no-sandbox"] });
  try {
    const page = await browser.newPage();
    const errors = [];
    page.on("pageerror", e => errors.push(e.message));
    const base = "http://127.0.0.1:" + server.address().port;
    await page.goto(base + "/", { waitUntil: "load" });
    await page.evaluate(() => { linkHistories["/locked/"] = "<h1>PRIVATE_CACHED_FIXTURE_ONLY</h1>"; });
    for (const selector of ["#locked", "#override", "#locked span"]) {
      await page.mouse.move(600, 400);
      await page.waitForTimeout(250);
      await page.locator(selector).hover();
      await page.waitForTimeout(300);
      assert.match(await page.locator("#tooltip-content").textContent(), /Locked note/);
      assert(!await page.locator("#tooltip-content").textContent().then(s => s.includes("PRIVATE")));
      assert.equal(counts.get("/locked/") || 0, 0);
      assert.equal(counts.get("/override/") || 0, 0);
    }

    // Dynamically added internal-link must show locked tooltip and cleanly hide on mouseleave.
    await page.evaluate(() => {
      const dynamic = document.createElement("a");
      dynamic.id = "dynamic-locked";
      dynamic.className = "internal-link";
      dynamic.href = "/locked/";
      dynamic.textContent = "Dynamic locked link";
      dynamic.style.display = "inline-block";
      dynamic.style.marginTop = "24px";
      document.querySelector("main.content").appendChild(dynamic);
    });
    await page.mouse.move(600, 400);
    await page.waitForTimeout(250);
    await page.locator("#dynamic-locked").hover();
    await page.waitForTimeout(150);
    assert.match(await page.locator("#tooltip-content").textContent(), /Locked note/);
    assert.equal(await page.locator("#tooltip-wrapper").evaluate(el => el.style.display), "block");
    await page.mouse.move(600, 400);
    await page.waitForFunction(() => document.getElementById("tooltip-wrapper").style.display === "none");

    await page.locator("#ordinary").hover();
    await page.waitForFunction(() => document.querySelector("#tooltip-content").textContent.includes("PUBLIC_FIXTURE_ONLY"));
    assert((counts.get("/ordinary/") || 0) > 0, "Public previews still load");
    await page.locator("#locked").click();
    await page.waitForSelector("#dg-note-lock-password");
    await page.locator("#dg-note-lock-password").fill("preview fixture only");
    await page.locator(".dg-note-lock-submit").click();
    await page.waitForFunction(() => document.documentElement.classList.contains("dg-note-unlocked"));
    assert.equal(await page.locator("main.content").isVisible(), true);
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
    await new Promise(r => server.close(r));
  }
});
