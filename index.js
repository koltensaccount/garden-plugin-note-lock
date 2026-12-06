const crypto = require("node:crypto");
const ITERATIONS = 600000;

function normalizePath(value) {
  if (typeof value !== "string" || !value.startsWith("/") || value.startsWith("//")) {
    throw new Error("Note Lock: keys must be published paths such as /private-note/.");
  }
  if (/[\u0000-\u001f\u007f]/.test(value) || value.includes("\\") || value.split("/").some(segment => {
    let decoded;
    try { decoded = decodeURIComponent(segment); } catch (_) { return true; }
    return /[\u0000-\u001f\u007f]/.test(decoded) || decoded === "." || decoded === ".." || decoded.includes("/") || decoded.includes("\\");
  })) throw new Error("Note Lock: use an exact published path without dot segments or encoded separators.");
  const url = new URL(value, "https://garden.invalid");
  if (value.includes("?") || value.includes("#")) throw new Error("Note Lock: paths cannot contain queries or fragments.");
  return url.pathname.replace(/\/+$/, "") || "/";
}

function readOverrides(raw, warn) {
  let parsed;
  try { parsed = JSON.parse(raw || "{}"); }
  catch (_) {
    const error = new Error("Note Lock: per-note passwords must be a valid JSON object.");
    if (!warn) throw error;
    warn(error.message);
    return new Map();
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    const error = new Error("Note Lock: per-note passwords must be a JSON object mapping paths to passwords.");
    if (!warn) throw error;
    warn(error.message);
    return new Map();
  }
  const result = new Map();
  for (const [path, password] of Object.entries(parsed)) {
    try {
      if (typeof password !== "string" || !password.length) {
        throw new Error("Note Lock: every configured password must be a non-empty string.");
      }
      const key = normalizePath(path);
      if (result.has(key)) throw new Error("Note Lock: duplicate normalized note paths.");
      result.set(key, password);
    } catch (error) {
      if (!warn) throw error;
      warn(error.message);
    }
  }
  return result;
}

function safeJson(value) {
  return JSON.stringify(value).replace(/[<>&\u2028\u2029]/g, character => "\\u" + character.charCodeAt(0).toString(16).padStart(4, "0"));
}

function createResolver(settings) {
  const cache = new Map();
  const overrides = readOverrides(settings.notePasswords, message => console.warn("[note-lock] " + message + " Invalid override ignored; use lock: true on the intended note."));
  return function resolve(path, locked) {
    // Eleventy also renders the unused landing template with permalink: false.
    if (path === false || path === undefined || path === null) return null;
    // Only explicitly selected pages can reach password validation.
    const key = normalizePath(path);
    const explicit = overrides.has(key);
    if (!explicit && locked !== true) return null;
    const password = explicit ? overrides.get(key) : settings.defaultPassword;
    if (typeof password !== "string" || !password.length) {
      throw new Error("Note Lock: a note has lock: true but no password is configured in the plugin settings.");
    }
    if (!cache.has(key)) cache.set(key, (() => {
      // Public, note-specific salt keeps the verifier stable across unchanged builds.
      const salt = crypto.createHash("sha256").update("dg-note-lock:remember:v1:" + key).digest().subarray(0, 16);
      const verifier = crypto.pbkdf2Sync(password, salt, ITERATIONS, 32, "sha256");
      return safeJson({ version: 1, salt: salt.toString("base64"), verifier: verifier.toString("base64"), iterations: ITERATIONS, showFileBrowser: settings.showFileBrowser === true });
    })());
    return cache.get(key);
  };
}

module.exports = {
  setupEleventy(eleventyConfig, context) {
    let resolve = createResolver(context.settings);
    const protectedPaths = new Set();
    function syncOverrides() {
      const overrides = readOverrides(context.settings.notePasswords, () => {});
      for (const key of overrides.keys()) protectedPaths.add(key);
    }
    syncOverrides();
    if (eleventyConfig.addCollection) eleventyConfig.addCollection("gpNoteLockPaths", api => {
      for (const item of api.getAll()) {
        const props = item.data && item.data["dg-note-properties"];
        const marked = props && Object.prototype.hasOwnProperty.call(props, "lock") ? props.lock === true : item.data && item.data.lock === true;
        if (item.url && marked) {
          try { protectedPaths.add(normalizePath(item.url)); } catch (_) {}
        }
      }
      return [];
    });
    if (eleventyConfig.addTransform) eleventyConfig.addTransform("gp-note-lock-discovery", function (content, outputPath) {
      return filterDiscovery(content, outputPath || this.outputPath, protectedPaths, context.settings);
    });
    eleventyConfig.on("eleventy.before", () => {
      resolve = createResolver(context.settings);
      protectedPaths.clear();
      syncOverrides();
    });
    eleventyConfig.addFilter("gpNoteLockPreviewPaths", () => safeJson(Array.from(protectedPaths)));
    // The garden's slot renderer uses synchronous Nunjucks for-loops.
    eleventyConfig.addFilter("gpNoteLock", function (path, locked) {
      const props = this && this.ctx && this.ctx["dg-note-properties"];
      const marked = props && Object.prototype.hasOwnProperty.call(props, "lock") ? props.lock === true : locked === true;
      try { return resolve(path, marked); }
      catch (_) {
        console.warn("[note-lock] Check the password configuration; affected pages show a configuration lock.");
        return safeJson({ version: 1, configurationError: true, showFileBrowser: false });
      }
    });
  },
  createResolver,
  filterDiscovery
};

function decodeXmlEntities(value) {
  return String(value || "")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'");
}

function stripXmlNonMarkup(xml) {
  return xml.replace(/<!\[CDATA\[[\s\S]*?\]\]>|<!--[\s\S]*?-->/g, "");
}

function isAtomEntryLocked(entryXml, locked) {
  const markup = stripXmlNonMarkup(entryXml);
  const linkPattern = /<link\b([^>]*)>/gi;
  let match;
  while ((match = linkPattern.exec(markup)) !== null) {
    const attrs = match[1];
    const hrefMatch = /\bhref\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(attrs);
    if (hrefMatch) {
      const href = decodeXmlEntities(hrefMatch[1] !== undefined ? hrefMatch[1] : hrefMatch[2]).trim();
      if (href && locked(href)) return true;
    }
  }
  const idPattern = /<id\b[^>]*>([\s\S]*?)<\/id>/gi;
  while ((match = idPattern.exec(markup)) !== null) {
    const idText = decodeXmlEntities(match[1]).trim();
    if (idText && locked(idText)) return true;
  }
  return false;
}

function filterAtomFeed(xml, locked) {
  let out = "";
  let cursor = 0;
  let index = 0;
  const len = xml.length;
  while (index < len) {
    if (xml.startsWith("<![CDATA[", index)) {
      const end = xml.indexOf("]]>", index + 9);
      index = end === -1 ? len : end + 3;
      continue;
    }
    if (xml.startsWith("<!--", index)) {
      const end = xml.indexOf("-->", index + 4);
      index = end === -1 ? len : end + 3;
      continue;
    }
    if (xml[index] === "<" && /^<entry(?:\s|>|\/)/i.test(xml.slice(index, index + 8))) {
      const start = index;
      let scan = index + 6;
      let entryEnd = -1;
      while (scan < len) {
        if (xml.startsWith("<![CDATA[", scan)) {
          const end = xml.indexOf("]]>", scan + 9);
          scan = end === -1 ? len : end + 3;
          continue;
        }
        if (xml.startsWith("<!--", scan)) {
          const end = xml.indexOf("-->", scan + 4);
          scan = end === -1 ? len : end + 3;
          continue;
        }
        if (xml[scan] === "<" && /^<\/entry\s*>/i.test(xml.slice(scan, scan + 16))) {
          const closeMatch = /^<\/entry\s*>/i.exec(xml.slice(scan, scan + 16));
          entryEnd = scan + closeMatch[0].length;
          break;
        }
        scan++;
      }
      if (entryEnd !== -1) {
        const entryXml = xml.slice(start, entryEnd);
        if (isAtomEntryLocked(entryXml, locked)) {
          out += xml.slice(cursor, start);
          cursor = entryEnd;
        }
        index = entryEnd;
        continue;
      }
    }
    index++;
  }
  out += xml.slice(cursor);
  return out;
}

function filterDiscovery(content, outputPath, protectedPaths, settings) {
  const target = String(outputPath || "").replace(/\\/g, "/");
  const locked = url => {
    if (typeof url !== "string" || !url.trim()) return false;
    try { return protectedPaths.has(normalizePath(new URL(url, "https://garden.invalid").pathname)); }
    catch (_) { return false; }
  };
  if ((target === "searchIndex.json" || target.endsWith("/searchIndex.json")) && settings.excludeLockedFromSearch !== false) {
    if (typeof content !== "string" || !content.trim()) return content;
    const entries = JSON.parse(content);
    if (Array.isArray(entries)) return JSON.stringify(entries.filter(entry => !(entry && typeof entry.url === "string" && locked(entry.url))));
  }
  if ((target === "feed.xml" || target.endsWith("/feed.xml")) && settings.excludeLockedFromFeed !== false && typeof content === "string" && content.trim()) {
    return filterAtomFeed(content, locked);
  }
  return content;
}
