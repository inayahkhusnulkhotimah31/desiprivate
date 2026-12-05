(function () {
  "use strict";

  const mainEl = document.querySelector("main.content-body");
  const sidebarEl = document.querySelector("aside.sidebar");
  if (!mainEl || !sidebarEl) return;

  const DASH_PREFIXES = ["/admin/", "/owner/", "/mentor/", "/parent/", "/developer/"];
  const EXCLUDE_RE = /(\/logout\b|\/login\b|\/uploads\/|export|download|\/backups\/(create|restore|download)|\.csv\b|\.pdf\b|\.zip\b)/i;
  const CACHE_TTL_MS = 15000;
  const MAX_CACHE = 12;

  const htmlCache = new Map();
  const inFlight = new Map();
  let activeController = null;

  function isEligibleUrl(rawHref) {
    if (!rawHref || rawHref.startsWith("#") || rawHref.startsWith("javascript:") || rawHref.startsWith("mailto:") || rawHref.startsWith("tel:")) {
      return null;
    }
    let url;
    try {
      url = new URL(rawHref, window.location.origin);
    } catch (_) {
      return null;
    }
    if (url.origin !== window.location.origin) return null;
    if (EXCLUDE_RE.test(url.pathname + url.search)) return null;
    const isDash = DASH_PREFIXES.some((p) => url.pathname.startsWith(p));
    return isDash ? url : null;
  }

  function isEligibleLink(link) {
    if (!link) return null;
    if (link.target === "_blank" || link.hasAttribute("download") || link.classList.contains("no-spa")) return null;
    return isEligibleUrl(link.getAttribute("href") || "");
  }

  function getCached(key) {
    const entry = htmlCache.get(key);
    if (!entry) return null;
    if (Date.now() - entry.ts > CACHE_TTL_MS) {
      htmlCache.delete(key);
      return null;
    }
    return entry;
  }

  function setCached(key, html, finalUrl) {
    if (htmlCache.size >= MAX_CACHE) {
      const oldestKey = htmlCache.keys().next().value;
      if (oldestKey) htmlCache.delete(oldestKey);
    }
    htmlCache.set(key, { html: html, finalUrl: finalUrl, ts: Date.now() });
  }

  function fetchPage(urlStr, signal) {
    const cached = getCached(urlStr);
    if (cached) return Promise.resolve(cached);

    if (inFlight.has(urlStr) && !signal) return inFlight.get(urlStr);

    const p = fetch(urlStr, {
      credentials: "same-origin",
      headers: { "X-Requested-With": "dp-spa" },
      signal: signal,
    })
      .then((res) => {
        if (!res.ok) throw new Error("HTTP " + res.status);
        const ct = res.headers.get("content-type") || "";
        if (!ct.includes("text/html")) throw new Error("Non-HTML response");
        return res.text().then((html) => {
          const entry = { html: html, finalUrl: res.url || urlStr, ts: Date.now() };
          setCached(urlStr, html, entry.finalUrl);
          if (entry.finalUrl !== urlStr) setCached(entry.finalUrl, html, entry.finalUrl);
          return entry;
        });
      })
      .finally(() => {
        inFlight.delete(urlStr);
      });

    if (!signal) inFlight.set(urlStr, p);
    return p;
  }

  function executeScripts(container) {
    if (!container) return;
    const scripts = Array.from(container.querySelectorAll("script"));
    for (let i = 0; i < scripts.length; i++) {
      const oldScript = scripts[i];
      const type = (oldScript.getAttribute("type") || "").trim().toLowerCase();
      if (type && type !== "text/javascript" && type !== "application/javascript" && type !== "module") {
        continue;
      }
      const newScript = document.createElement("script");
      for (let j = 0; j < oldScript.attributes.length; j++) {
        const attr = oldScript.attributes[j];
        newScript.setAttribute(attr.name, attr.value);
      }
      newScript.textContent = oldScript.textContent;
      oldScript.parentNode.replaceChild(newScript, oldScript);
    }
  }

  function closeOverlays() {
    document.querySelectorAll(".modal-overlay.active").forEach((m) => m.classList.remove("active"));
    document.querySelectorAll("body > .modal-overlay").forEach((m) => m.remove());
    const cmdModal = document.getElementById("dpCmdModal");
    if (cmdModal) cmdModal.hidden = true;
    const mobileSheet = document.getElementById("dpMobileMenuSheet");
    const mobileBackdrop = document.getElementById("dpMobileMenuBackdrop");
    if (mobileSheet) mobileSheet.classList.remove("is-open");
    if (mobileBackdrop) mobileBackdrop.classList.remove("is-open");
    const settingsDropup = document.getElementById("dpSettingsDropup");
    if (settingsDropup) settingsDropup.open = false;
    document.body.style.overflow = "";
  }

  function syncShell(doc) {
    const oldSettingsEl = document.querySelector("#dpSettingsDropup .dp-settings-summary .nav-text");
    const oldSettingsLabel = oldSettingsEl ? oldSettingsEl.textContent.trim() : "";

    const newSidebar = doc.querySelector("aside.sidebar");
    if (newSidebar) {
      sidebarEl.innerHTML = newSidebar.innerHTML;
    }

    const curBottom = document.querySelector("nav.mobile-bottom-nav");
    const newBottom = doc.querySelector("nav.mobile-bottom-nav");
    if (curBottom && newBottom) {
      curBottom.innerHTML = newBottom.innerHTML;
    }

    const curBell = document.querySelector(".dp-shell-floating-nav .notif-bell-btn");
    const newBell = doc.querySelector(".dp-shell-floating-nav .notif-bell-btn");
    if (curBell && newBell) {
      curBell.innerHTML = newBell.innerHTML;
    }

    const settingsDropup = document.getElementById("dpSettingsDropup");
    if (settingsDropup) {
      settingsDropup.open = false;
      const newSummary = settingsDropup.querySelector(".dp-settings-summary");
      const newLabelEl = newSummary ? newSummary.querySelector(".nav-text") : null;
      const newLabel = newLabelEl ? newLabelEl.textContent.trim() : "";
      if (newSummary && oldSettingsLabel && newLabel && oldSettingsLabel !== newLabel) {
        newSummary.classList.remove("is-settings-morph");
        void newSummary.offsetWidth;
        newSummary.classList.add("is-settings-morph");
        window.setTimeout(() => newSummary.classList.remove("is-settings-morph"), 380);
      }
    }
  }

  function setOptimisticActive(link) {
    if (!link) return;
    const inSidebar = link.closest("aside.sidebar");
    if (inSidebar) {
      inSidebar.querySelectorAll("a.nav-link.active").forEach((el) => el.classList.remove("active"));
      link.classList.add("active");
    }
  }

  function navigateTo(urlStr, opts) {
    const options = opts || {};
    if (activeController) activeController.abort();
    activeController = new AbortController();

    const cached = getCached(urlStr);
    let fadeTimer = null;
    if (!cached) {
      fadeTimer = window.setTimeout(() => {
        mainEl.style.opacity = "0.72";
        mainEl.style.transition = "opacity 120ms ease";
      }, 90);
    }

    const promise = cached ? Promise.resolve(cached) : fetchPage(urlStr, activeController.signal);
    promise
      .then((entry) => {
        if (fadeTimer) window.clearTimeout(fadeTimer);
        const parser = new DOMParser();
        const doc = parser.parseFromString(entry.html, "text/html");
        const newMain = doc.querySelector("main.content-body");
        if (!newMain) {
          window.location.href = entry.finalUrl;
          return;
        }

        closeOverlays();
        document.title = doc.title || document.title;
        mainEl.innerHTML = newMain.innerHTML;
        mainEl.style.opacity = "";
        mainEl.style.transition = "";

        const curScriptsWrap = document.getElementById("dpPageScripts");
        const newScriptsWrap = doc.getElementById("dpPageScripts");
        if (curScriptsWrap && newScriptsWrap) {
          curScriptsWrap.innerHTML = newScriptsWrap.innerHTML;
        }

        syncShell(doc);

        if (!options.isPopState) {
          history.pushState({ dpSpa: true, url: entry.finalUrl }, "", entry.finalUrl);
        }

        window.scrollTo({ top: 0, left: 0, behavior: "instant" });

        executeScripts(mainEl);
        if (curScriptsWrap) executeScripts(curScriptsWrap);

        document.dispatchEvent(new CustomEvent("dp:navigated", { detail: { url: entry.finalUrl } }));
      })
      .catch((err) => {
        if (fadeTimer) window.clearTimeout(fadeTimer);
        mainEl.style.opacity = "";
        if (err && err.name === "AbortError") return;
        window.location.href = urlStr;
      });
  }

  function handlePrefetchIntent(e) {
    const link = e.target && e.target.closest ? e.target.closest("aside.sidebar a.nav-link, nav.mobile-bottom-nav a, .dp-cmd-item") : null;
    const url = isEligibleLink(link);
    if (!url) return;
    if (url.pathname === window.location.pathname && url.search === window.location.search) return;
    fetchPage(url.href).catch(() => {});
  }

  document.addEventListener("pointerenter", handlePrefetchIntent, true);
  document.addEventListener("focusin", handlePrefetchIntent, true);

  document.addEventListener("click", (e) => {
    if (e.defaultPrevented) return;
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;

    const link = e.target && e.target.closest ? e.target.closest("a[href]") : null;
    const url = isEligibleLink(link);
    if (!url) return;

    if (url.pathname === window.location.pathname && url.search === window.location.search && !url.hash) {
      e.preventDefault();
      window.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }

    e.preventDefault();
    setOptimisticActive(link);
    navigateTo(url.href, { isPopState: false });
  });

  document.addEventListener("submit", (e) => {
    const form = e.target;
    if (!form || form.tagName !== "FORM") return;
    const method = (form.getAttribute("method") || "GET").toUpperCase();
    if (method !== "GET") {
      htmlCache.clear();
      return;
    }
    if (!form.closest("main.content-body")) return;
    if (form.classList.contains("no-spa") || form.target === "_blank") return;

    const action = form.getAttribute("action") || window.location.pathname;
    const url = isEligibleUrl(action);
    if (!url) return;

    e.preventDefault();
    const params = new URLSearchParams(new FormData(form));
    url.search = params.toString();
    navigateTo(url.href, { isPopState: false });
  });

  window.addEventListener("popstate", () => {
    const url = isEligibleUrl(window.location.href);
    if (!url) {
      window.location.reload();
      return;
    }
    navigateTo(url.href, { isPopState: true });
  });
})();
