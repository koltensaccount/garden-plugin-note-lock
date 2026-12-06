const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const nunjucks = require('nunjucks');
const { chromium } = require('playwright-core');
const root = path.resolve(__dirname, '..');
const { findBrowserExecutable } = require('./browser-helper.cjs');
const chrome = findBrowserExecutable();

test('real head template: typing, navigation, malformed settings, delayed assets and repeated reloads', {timeout:60000}, async () => {
  assert(chrome, 'Set CHROME_PATH');
  function head(url) {
    const settings = { defaultPassword: url.searchParams.has('missing') ? '' : url.searchParams.has('changed') ? 'changed passphrase' : 'fixture passphrase', notePasswords: url.searchParams.has('bad') ? '{bad json' : '{"/other/":"other passphrase"}', showFileBrowser: url.searchParams.has('navigation') };
    const env = new nunjucks.Environment(new nunjucks.FileSystemLoader(path.join(root, 'templates')), {autoescape:true});
    require('../index.js').setupEleventy({on(){},addFilter(name, callback){env.addFilter(name,callback);}}, {settings});
    return env.render('lock.njk', {page:{url:url.pathname}, 'dg-note-properties':{lock:url.pathname === '/locked/'}, pluginSettings:settings});
  }
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname === '/assets/note-lock.js' || url.pathname === '/styles/note-lock.css') {
      res.setHeader('Content-Type', url.pathname.endsWith('.js') ? 'text/javascript' : 'text/css');
      return setTimeout(() => res.end(fs.readFileSync(path.join(root,url.pathname))), 250);
    }
    res.setHeader('Content-Type','text/html');
    res.write('<!doctype html><html><head><meta name="viewport" content="width=device-width">' + head(url) + '</head><body><div class="filetree-wrapper"><a href="/">Public home</a></div><main class="content"><h1>Private body</h1><p>Not visible before unlock</p></main><aside><div class="sidebar" id="page-panel"><div class="toc-container"><a href="#private">Private TOC title</a></div></div></aside>');
    setTimeout(() => res.end('<style>html body #page-panel .toc-container,html body #page-panel .toc-container a{visibility:visible!important}.filetree-wrapper{position:fixed;left:0;top:0;width:240px;height:100vh}.content{margin-left:260px}body{margin:0;--background-primary:#fff;--text-normal:#111;--text-muted:#555;--interactive-accent:#e78c28;--text-on-accent:#111}</style><link rel="stylesheet" href="/styles/note-lock.css"><script defer src="/assets/note-lock.js"></script></body></html>'), 150);
  });
  await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
  const browser = await chromium.launch({executablePath:chrome,headless:true,args:['--no-sandbox']});
  try {
    const page = await browser.newPage({viewport:{width:1600,height:900}}), errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    await page.addInitScript(() => {
      window.lockFrames = {checked:0,leaked:0};
      function sample() {
        if (!document.documentElement.classList.contains('dg-note-unlocked')) {
          for (const el of document.querySelectorAll('main.content, .toc-container a')) {
            window.lockFrames.checked++;
            if (el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden') window.lockFrames.leaked++;
          }
        }
        requestAnimationFrame(sample);
      }
      requestAnimationFrame(sample);
    });
    for (const navigation of [false,true]) {
      for (let reload=0;reload<5;reload++) {
        await page.goto(`http://127.0.0.1:${server.address().port}/locked/?${navigation?'navigation':''}`, {waitUntil:'commit'});
        await page.waitForSelector('#dg-note-lock-password');
        assert.equal(await page.locator('.toc-container a').isVisible(),false);
        assert.equal(await page.locator('main.content').isVisible(),false);
        if (navigation) assert.equal(await page.locator('.filetree-wrapper a').isVisible(),true);
        const frames = await page.evaluate(()=>window.lockFrames);
        assert(frames.checked>0,'Sampled pre-bootstrap frames');
        assert.equal(frames.leaked,0,'No TOC/body paint during slow loading');
        await page.locator('#dg-note-lock-password').click();
        await page.keyboard.type('typed normally');
        assert.equal(await page.locator('#dg-note-lock-password').inputValue(),'typed normally');
      }
      for (const width of [1600,390]) {
        await page.evaluate(() => localStorage.clear());
        await page.setViewportSize({width,height:844});
        await page.goto(`http://127.0.0.1:${server.address().port}/locked/?${navigation?'navigation':''}`);
        const input = page.locator('#dg-note-lock-password');
        await input.click(); await page.keyboard.type('wrong');
        await page.locator('.dg-note-lock-submit').click();
        await page.waitForFunction(()=>document.querySelector('#dg-note-lock-status').textContent.includes('did not match'));
        await page.keyboard.press('Backspace'); await page.keyboard.type('fixture passphrase');
        await page.locator('.dg-note-lock-reveal').click();
        assert.equal(await input.getAttribute('type'),'text');
        await page.locator('.dg-note-lock-submit').click();
        await page.waitForFunction(()=>document.documentElement.classList.contains('dg-note-unlocked'));
        assert.equal(await page.locator('main.content').isVisible(),true);
        assert.equal(await page.locator('.toc-container a').isVisible(),true);
        assert.equal(await page.locator('main.content').evaluate(el=>el.inert),false);
        await page.reload();
        await page.waitForFunction(()=>document.documentElement.classList.contains('dg-note-unlocked'));
        assert.equal(await page.locator('.dg-note-lock').count(),0,'Remembered unlock survives rebuild/reload');
      }
      await page.evaluate(() => localStorage.clear());
    }
    await page.goto(`http://127.0.0.1:${server.address().port}/?bad`);
    assert.equal(await page.locator('.dg-note-lock').count(),0,'Bad JSON must not lock homepage');
    await page.goto(`http://127.0.0.1:${server.address().port}/locked/?bad`);
    await page.locator('#dg-note-lock-password').fill('fixture passphrase');
    await page.locator('.dg-note-lock-submit').click();
    await page.waitForFunction(()=>document.documentElement.classList.contains('dg-note-unlocked'));
    await page.goto(`http://127.0.0.1:${server.address().port}/other/`);
    assert.equal(await page.locator('main.content').isVisible(),false,'Other note needs its own unlock');
    await page.locator('#dg-note-lock-password').fill('fixture passphrase');
    await page.locator('.dg-note-lock-submit').click();
    await page.waitForFunction(()=>document.querySelector('#dg-note-lock-status').textContent.includes('did not match'));
    await page.locator('#dg-note-lock-password').fill('other passphrase');
    await page.locator('.dg-note-lock-submit').click();
    await page.waitForFunction(()=>document.documentElement.classList.contains('dg-note-unlocked'));
    await page.reload();
    await page.waitForFunction(()=>document.documentElement.classList.contains('dg-note-unlocked'));
    await page.goto(`http://127.0.0.1:${server.address().port}/locked/?changed`);
    assert.equal(await page.locator('main.content').isVisible(),false,'Changed password invalidates saved unlock');
    await page.locator('#dg-note-lock-password').fill('fixture passphrase');
    await page.locator('.dg-note-lock-submit').click();
    await page.waitForFunction(()=>document.querySelector('#dg-note-lock-status').textContent.includes('did not match'));
    await page.locator('#dg-note-lock-password').fill('changed passphrase');
    await page.locator('.dg-note-lock-submit').click();
    await page.waitForFunction(()=>document.documentElement.classList.contains('dg-note-unlocked'));
    await page.goto(`http://127.0.0.1:${server.address().port}/other/`);
    await page.waitForFunction(()=>document.documentElement.classList.contains('dg-note-unlocked'));
    await page.goto(`http://127.0.0.1:${server.address().port}/locked/?missing`);
    assert.equal(await page.locator('.dg-note-lock h1').textContent(),'Lock needs setup');
    assert.equal(await page.locator('#dg-note-lock-password').count(),0,'No misleading disabled entry field');
    assert.equal(await page.locator('.toc-container a').isVisible(),false);
    const noJS = await browser.newContext({javaScriptEnabled:false});
    const plain = await noJS.newPage();
    await plain.goto(`http://127.0.0.1:${server.address().port}/locked/`);
    assert.equal(await plain.locator('.toc-container a').isVisible(),false);
    assert.equal(await plain.locator('main.content').isVisible(),false);
    await noJS.close();
    assert.deepEqual(errors,[]);
  } finally {await browser.close();await new Promise(resolve=>server.close(resolve));}
});

test("modal Escape guard, trailing-slash unlock normalization, no-content re-init, setup focus, dark theme, touch targets, and navigation z-index", { timeout: 60000 }, async () => {
  assert(chrome, "Install Chrome/Edge/Playwright Chromium or set CHROME_PATH");
  function renderHead(url) {
    const settings = {
      defaultPassword: url.searchParams.has("missing") ? "" : "fixture passphrase",
      notePasswords: url.searchParams.has("home") ? '{"/":"home passphrase"}' : "{}",
      showFileBrowser: url.searchParams.has("navigation")
    };
    const env = new nunjucks.Environment(new nunjucks.FileSystemLoader(path.join(root, "templates")), { autoescape: true });
    require("../index.js").setupEleventy({ on() {}, addFilter(name, cb) { env.addFilter(name, cb); } }, { settings });
    const isLocked = url.pathname === "/locked/" || url.pathname === "/locked";
    return env.render("lock.njk", { page: { url: url.pathname }, "dg-note-properties": { lock: isLocked }, pluginSettings: settings });
  }
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, "http://localhost");
    if (url.pathname === "/assets/note-lock.js" || url.pathname === "/styles/note-lock.css") {
      res.setHeader("Content-Type", url.pathname.endsWith(".js") ? "text/javascript" : "text/css");
      return res.end(fs.readFileSync(path.join(root, url.pathname)));
    }
    res.setHeader("Content-Type", "text/html");
    const noContent = url.searchParams.has("noContent");
    const bodyContent = noContent
      ? "<div class=\"custom-shell\"><p>No main.content element</p></div>"
      : '<main class="content"><h1>Private body</h1>' + '<p>Long body line for scroll test.</p>'.repeat(120) + "</main>";
    res.end(
      '<!doctype html><html><head><meta name="viewport" content="width=device-width">' +
      renderHead(url) +
      '<style>body{margin:0}.filetree-wrapper{position:fixed;left:0;top:0;width:240px;height:100vh;background:#202428}body.dg-rp-left-closed .filetree-wrapper{display:none}.dg-rp-restore-left{position:fixed;left:12px;top:12px;width:40px;height:40px}</style>' +
      '<link rel="stylesheet" href="/styles/note-lock.css"><script defer src="/assets/note-lock.js"></script></head>' +
      '<body class="theme-dark"><div class="filetree-wrapper"><a href="/">Public home</a></div><button type="button" class="dg-rp-restore-left">Open</button>' +
      bodyContent + "</body></html>"
    );
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch({ executablePath: chrome, headless: true, args: ["--no-sandbox"] });
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    const errors = [];
    page.on("pageerror", e => errors.push(e.message));

    // 1. Repeated Escape must not dismiss modal lock dialog; check dark styling, SVG icons, reveal toggle, invalid state, and touch targets.
    await page.goto(`${base}/locked/`);
    await page.waitForSelector("#dg-note-lock-password");
    for (let i = 0; i < 3; i++) {
      await page.keyboard.press("Escape");
      await page.waitForTimeout(40);
    }
    assert.equal(await page.locator("dialog.dg-note-lock").evaluate(el => el.open), true, "Dialog must remain open after 3x Escape");

    const metrics = await page.evaluate(() => {
      const input = document.getElementById("dg-note-lock-password");
      const reveal = document.querySelector(".dg-note-lock-reveal");
      const submit = document.querySelector(".dg-note-lock-submit");
      const home = document.querySelector(".dg-note-lock-home");
      const inputStyle = getComputedStyle(input);
      const revealStyle = getComputedStyle(reveal);
      return {
        inputBg: inputStyle.backgroundColor,
        inputFontSize: parseFloat(inputStyle.fontSize),
        inputHeight: input.getBoundingClientRect().height,
        revealBg: revealStyle.backgroundColor,
        revealRect: { w: reveal.getBoundingClientRect().width, h: reveal.getBoundingClientRect().height },
        submitRect: { w: submit.getBoundingClientRect().width, h: submit.getBoundingClientRect().height },
        homeHeight: home ? home.getBoundingClientRect().height : 0,
        svgCount: document.querySelectorAll("dialog.dg-note-lock svg.dg-note-lock-icon").length
      };
    });
    assert.notEqual(metrics.inputBg, "rgb(255, 255, 255)", "Dark mode input must not fall back to browser white");
    assert.notEqual(metrics.revealBg, "rgb(239, 239, 239)", "Dark mode reveal button must not fall back to default light gray");
    assert(metrics.inputFontSize >= 16, "Input font-size must be >= 16px to prevent iOS Safari zoom");
    assert(metrics.inputHeight >= 44, "Input height must be >= 44px");
    assert(metrics.revealRect.w >= 44 && metrics.revealRect.h >= 44, "Reveal button must be >= 44x44px");
    assert(metrics.submitRect.w >= 44 && metrics.submitRect.h >= 44, "Submit button must be >= 44x44px");
    assert(metrics.homeHeight >= 44, "Back-to-garden link touch height must be >= 44px");
    assert.equal(metrics.svgCount, 3, "Inline SVGs must render without window.lucide");

    // Reveal toggle swaps icon and sets aria-pressed="true".
    const eyeBefore = await page.locator(".dg-note-lock-reveal").innerHTML();
    await page.locator(".dg-note-lock-reveal").click();
    assert.equal(await page.locator(".dg-note-lock-reveal").getAttribute("aria-pressed"), "true");
    assert.notEqual(await page.locator(".dg-note-lock-reveal").innerHTML(), eyeBefore, "Reveal icon must swap between eye and eye-off");

    // Wrong password sets aria-invalid="true" and status[data-state="error"].
    await page.locator("#dg-note-lock-password").fill("wrong");
    await page.locator(".dg-note-lock-submit").click();
    await page.waitForFunction(() => document.getElementById("dg-note-lock-status").dataset.state === "error");
    assert.equal(await page.locator("#dg-note-lock-password").getAttribute("aria-invalid"), "true");

    // 2. Unlock /locked/ then visit /locked (without trailing slash) -> must stay unlocked without showing dialog!
    await page.locator("#dg-note-lock-password").fill("fixture passphrase");
    await page.locator(".dg-note-lock-submit").click();
    await page.waitForFunction(() => document.documentElement.classList.contains("dg-note-unlocked"));
    await page.goto(`${base}/locked`);
    await page.waitForFunction(() => document.documentElement.classList.contains("dg-note-unlocked"));
    assert.equal(await page.locator("dialog.dg-note-lock").count(), 0, "Trailing-slash normalized unlock must unlock /locked without creating dialog");

    // 3. Remembered unlock reload must not clobber scroll restoration.
    await page.evaluate(() => window.scrollTo(0, 800));
    await page.reload();
    await page.waitForFunction(() => document.documentElement.classList.contains("dg-note-unlocked"));
    assert.equal(await page.locator("dialog.dg-note-lock").count(), 0);
    assert(await page.evaluate(() => window.scrollY >= 400), "Remembered unlock reload must not clobber scrollY");

    // 4. Re-initialization when main.content is absent must not create duplicate dialogs.
    await page.evaluate(() => localStorage.clear());
    await page.goto(`${base}/locked/?noContent`);
    await page.waitForSelector("dialog.dg-note-lock");
    await page.addScriptTag({ url: `${base}/assets/note-lock.js` });
    assert.equal(await page.locator("dialog.dg-note-lock").count(), 1, "Double-init without main.content must not duplicate dialog");

    // 5. configurationError must keep focus inside dialog (not BODY) and block Ctrl+P.
    await page.goto(`${base}/locked/?missing`);
    await page.waitForSelector("dialog.dg-note-lock");
    const activeInsideDialog = await page.evaluate(() => {
      const dialog = document.querySelector("dialog.dg-note-lock");
      return Boolean(dialog && dialog.contains(document.activeElement) && document.activeElement !== document.body);
    });
    assert.equal(activeInsideDialog, true, "configurationError must keep focus inside the modal dialog");
    await page.keyboard.press("Control+p");
    await page.waitForFunction(() => document.getElementById("dg-note-lock-status").textContent.includes("Open this note before printing"));

    // 6. Locked homepage (/) must omit dead self-loop Back-to-garden link.
    await page.goto(`${base}/?home`);
    await page.waitForSelector("#dg-note-lock-password");
    assert.equal(await page.locator(".dg-note-lock-home").count(), 0, "Locked homepage must omit self-loop Back to garden link");

    // 7. showFileBrowser z-index stacking and body.dg-rp-left-closed observer.
    await page.setViewportSize({ width: 1400, height: 900 });
    await page.goto(`${base}/locked/?navigation`);
    await page.waitForSelector("#dg-note-lock-password");
    const hitInfo = await page.evaluate(() => {
      const restore = document.querySelector(".dg-rp-restore-left");
      const rect = restore.getBoundingClientRect();
      const topEl = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
      const edgeBefore = getComputedStyle(document.documentElement).getPropertyValue("--dg-note-lock-left-edge").trim();
      return { hitClass: topEl ? topEl.className : "", edgeBefore };
    });
    assert(!hitInfo.hitClass.includes("dg-note-lock"), "Navigation controls must stack above dg-note-lock");
    assert.equal(hitInfo.edgeBefore, "240px");
    await page.evaluate(() => document.body.classList.add("dg-rp-left-closed"));
    await page.waitForFunction(() => getComputedStyle(document.documentElement).getPropertyValue("--dg-note-lock-left-edge").trim() === "0px");

    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
    await new Promise(resolve => server.close(resolve));
  }
});
