(function () {
  "use strict";

  var ICON_LOCK = '<svg class="dg-note-lock-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="16" r="1"/><rect x="3" y="10" width="18" height="12" rx="2"/><path d="M7 10V7a5 5 0 0 1 10 0v3"/></svg>';
  var ICON_EYE = '<svg class="dg-note-lock-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0"/><circle cx="12" cy="12" r="3"/></svg>';
  var ICON_EYE_OFF = '<svg class="dg-note-lock-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10.733 5.076a10.744 10.744 0 0 1 11.205 6.575 1 1 0 0 1 0 .696 10.747 10.747 0 0 1-1.444 2.49"/><path d="M14.084 14.158a3 3 0 0 1-4.242-4.242"/><path d="M17.479 17.499a10.75 10.75 0 0 1-15.417-5.151 1 1 0 0 1 0-.696 10.75 10.75 0 0 1 4.446-5.143"/><path d="m2 2 20 20"/></svg>';
  var ICON_ARROW = '<svg class="dg-note-lock-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14"/><path d="m12 5 7 7-7 7"/></svg>';

  function bytes(base64) {
    return Uint8Array.from(atob(base64), function (character) { return character.charCodeAt(0); });
  }

  function boot() {
    var configElement = document.getElementById("dg-note-lock-config");
    if (!configElement || configElement.dgNoteLockInitialized) return;
    configElement.dgNoteLockInitialized = true;

    var payload;
    try { payload = JSON.parse(configElement.textContent); } catch (_) { payload = {}; }

    var content = document.querySelector("main.content, .content");
    var normalizedPath = location.pathname.replace(/\/+$/, "") || "/";
    var storageKey = "dgNoteLock.unlock:" + normalizedPath;
    var marker = JSON.stringify([payload.version, payload.iterations, payload.salt, payload.verifier]);

    if (!payload.configurationError) {
      try {
        if (payload.version === 1 && payload.iterations === 600000 && bytes(payload.salt).length === 16 && bytes(payload.verifier).length === 32 && localStorage.getItem(storageKey) === marker) {
          document.documentElement.classList.add("dg-note-unlocked");
          document.documentElement.classList.remove("dg-note-locked", "dg-note-lock-navigation");
          if (content) content.inert = false;
          document.dispatchEvent(new CustomEvent("dg:note-unlocked"));
          return;
        }
        localStorage.removeItem(storageKey);
      } catch (_) {}
    }

    var isConfigError = payload.configurationError === true;
    var allowNavigation = !isConfigError && payload.showFileBrowser === true;
    var isHome = normalizedPath === "/";
    var unlocked = false;

    document.documentElement.classList.add("dg-note-locked");
    document.documentElement.classList.toggle("dg-note-lock-navigation", allowNavigation);
    if (content) content.inert = true;

    var dialog = document.createElement("dialog");
    dialog.className = isConfigError ? "dg-note-lock dg-note-lock-error-mode" : "dg-note-lock";
    dialog.setAttribute("aria-labelledby", "dg-note-lock-title");
    dialog.setAttribute("aria-modal", String(!allowNavigation));
    dialog.setAttribute("tabindex", "-1");
    if (!allowNavigation) dialog.setAttribute("closedby", "none");

    var homeLinkHtml = isHome ? "" : '<a class="dg-note-lock-home" href="/">Back to garden</a>';

    if (isConfigError) {
      dialog.innerHTML = '<div class="dg-note-lock-form">' +
        '<div class="dg-note-lock-symbol">' + ICON_LOCK + '</div>' +
        '<h1 id="dg-note-lock-title">Lock needs setup</h1>' +
        '<p class="dg-note-lock-caption">No usable password is configured for this note. The garden owner needs to update this note\'s lock settings.</p>' +
        '<p id="dg-note-lock-status" role="status" aria-live="polite"></p>' +
        homeLinkHtml + '</div>';
    } else {
      dialog.innerHTML = '<form class="dg-note-lock-form">' +
        '<div class="dg-note-lock-symbol">' + ICON_LOCK + '</div>' +
        '<h1 id="dg-note-lock-title">Locked note</h1>' +
        '<p class="dg-note-lock-caption">Enter the password to open this note.</p>' +
        '<label for="dg-note-lock-password">Password</label>' +
        '<div class="dg-note-lock-entry">' +
        '<input id="dg-note-lock-password" type="password" autocomplete="current-password" enterkeyhint="go" required aria-describedby="dg-note-lock-status">' +
        '<button type="button" class="dg-note-lock-reveal" title="Show password" aria-label="Show password" aria-pressed="false">' + ICON_EYE + '</button>' +
        '<button type="submit" class="dg-note-lock-submit" title="Open note" aria-label="Open note">' + ICON_ARROW + '</button>' +
        '</div>' +
        '<p id="dg-note-lock-status" role="status" aria-live="polite"></p>' +
        '<p class="dg-note-lock-hint">Unlocked notes stay open in this browser.</p>' +
        homeLinkHtml + '</form>';
    }

    document.body.appendChild(dialog);

    var input = dialog.querySelector("input");
    var submit = dialog.querySelector(".dg-note-lock-submit");
    var status = dialog.querySelector('[role="status"]');
    var reveal = dialog.querySelector(".dg-note-lock-reveal");
    var homeLink = dialog.querySelector(".dg-note-lock-home");

    function openDialog() {
      if (dialog.open) return;
      try {
        if (allowNavigation) dialog.show();
        else dialog.showModal();
      } catch (_) {}
    }

    dialog.addEventListener("cancel", function (event) {
      event.preventDefault();
    });

    dialog.addEventListener("close", function () {
      if (unlocked || !dialog.isConnected || !document.documentElement.classList.contains("dg-note-locked")) return;
      openDialog();
      if (input) input.focus();
      else if (homeLink) homeLink.focus();
      else dialog.focus();
    });

    function handleKeydown(event) {
      if (!document.documentElement.classList.contains("dg-note-locked")) return;
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "p") {
        event.preventDefault();
        event.stopImmediatePropagation();
        if (status) {
          delete status.dataset.state;
          status.textContent = "Open this note before printing.";
        }
        return;
      }
      if (!allowNavigation && event.key === "Escape") {
        event.preventDefault();
        event.stopImmediatePropagation();
      }
    }
    document.addEventListener("keydown", handleKeydown, true);

    openDialog();

    var navigationObserver;
    var bodyClassObserver;
    var resizeQueued = false;

    function updateNavigationLayout() {
      resizeQueued = false;
      if (!dialog.isConnected) return;
      var left = 0;
      var top = 0;
      var tree = document.querySelector(".filetree-wrapper");
      var treeBox = tree && tree.getBoundingClientRect();
      // Mobile drawers keep their native overlay behavior rather than squeezing the form.
      if (window.innerWidth >= 1000 && treeBox && treeBox.width > 0 && getComputedStyle(tree).visibility !== "hidden") left = treeBox.right;
      document.querySelectorAll(".navbar").forEach(function (nav) {
        var rect = nav.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0 && getComputedStyle(nav).visibility !== "hidden") top = Math.max(top, rect.bottom);
      });
      var maxLeft = Math.max(0, window.innerWidth - 280);
      var maxTop = Math.max(0, window.innerHeight - 100);
      document.documentElement.style.setProperty("--dg-note-lock-left-edge", Math.max(0, Math.min(left, maxLeft)) + "px");
      document.documentElement.style.setProperty("--dg-note-lock-top-edge", Math.max(0, Math.min(top, maxTop)) + "px");
    }

    function scheduleNavigationLayout() {
      if (resizeQueued) return;
      resizeQueued = true;
      window.requestAnimationFrame(updateNavigationLayout);
    }

    if (allowNavigation) {
      updateNavigationLayout();
      window.addEventListener("resize", scheduleNavigationLayout, { passive: true });
      if (window.ResizeObserver) {
        navigationObserver = new ResizeObserver(scheduleNavigationLayout);
        document.querySelectorAll(".filetree-wrapper, .navbar").forEach(function (nav) { navigationObserver.observe(nav); });
      }
      if (window.MutationObserver && document.body) {
        bodyClassObserver = new MutationObserver(scheduleNavigationLayout);
        bodyClassObserver.observe(document.body, { attributes: true, attributeFilter: ["class"] });
      }
    }

    if (isConfigError) {
      if (homeLink) homeLink.focus();
      else dialog.focus();
      return;
    }

    input.focus();

    reveal.addEventListener("click", function (event) {
      var visible = input.type === "password";
      input.type = visible ? "text" : "password";
      reveal.setAttribute("aria-pressed", String(visible));
      reveal.title = visible ? "Hide password" : "Show password";
      reveal.setAttribute("aria-label", reveal.title);
      reveal.innerHTML = visible ? ICON_EYE_OFF : ICON_EYE;
      if (event.detail > 0) input.focus();
    });

    input.addEventListener("input", function () {
      input.removeAttribute("aria-invalid");
      delete status.dataset.state;
      status.textContent = "";
    });

    var busy = false;

    function unlock() {
      unlocked = true;
      input.value = "";
      input.blur();
      document.documentElement.classList.add("dg-note-unlocked");
      document.documentElement.classList.remove("dg-note-locked", "dg-note-lock-navigation");
      if (navigationObserver) navigationObserver.disconnect();
      if (bodyClassObserver) bodyClassObserver.disconnect();
      window.removeEventListener("resize", scheduleNavigationLayout);
      document.documentElement.style.removeProperty("--dg-note-lock-left-edge");
      document.documentElement.style.removeProperty("--dg-note-lock-top-edge");
      if (content) content.inert = false;
      document.removeEventListener("keydown", handleKeydown, true);
      dialog.close();
      dialog.remove();
      if (content) {
        var originalTabIndex = content.getAttribute("tabindex");
        content.setAttribute("tabindex", "-1");
        content.focus({ preventScroll: true });
        content.addEventListener("blur", function () {
          if (originalTabIndex === null) content.removeAttribute("tabindex");
          else content.setAttribute("tabindex", originalTabIndex);
        }, { once: true });
      }
      document.dispatchEvent(new CustomEvent("dg:note-unlocked"));
    }

    dialog.querySelector("form").addEventListener("submit", async function (event) {
      event.preventDefault();
      if (busy) return;
      busy = true;
      submit.disabled = true;
      delete status.dataset.state;
      status.textContent = "Checking password...";
      var restoreFocus = false;
      try {
        if (!window.crypto || !window.crypto.subtle) throw new Error("crypto-unavailable");
        var config = JSON.parse(configElement.textContent);
        if (config.version !== 1 || config.iterations !== 600000) throw new Error("invalid-config");
        var salt = bytes(config.salt);
        var expected = bytes(config.verifier);
        if (salt.length !== 16 || expected.length !== 32) throw new Error("invalid-config");
        var key = await crypto.subtle.importKey("raw", new TextEncoder().encode(input.value), "PBKDF2", false, ["deriveBits"]);
        var derived = new Uint8Array(await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: salt, iterations: config.iterations }, key, 256));
        var difference = 0;
        for (var index = 0; index < expected.length; index++) difference |= expected[index] ^ derived[index];
        if (difference !== 0) {
          input.setAttribute("aria-invalid", "true");
          status.dataset.state = "error";
          status.textContent = "That password did not match.";
          input.focus();
          input.select();
          return;
        }
        try { localStorage.setItem(storageKey, marker); } catch (_) {}
        unlock();
      } catch (error) {
        status.dataset.state = "error";
        status.textContent = error.message === "crypto-unavailable" ? "Password entry requires HTTPS and a modern browser." : "This lock could not be checked. Reload the page or contact the garden owner.";
        restoreFocus = true;
      } finally {
        busy = false;
        submit.disabled = false;
        if (restoreFocus && !unlocked && input.isConnected) input.focus();
      }
    });
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot, { once: true });
  else boot();
})();
