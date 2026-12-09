function dpPreventBackgroundScroll(e) {
  if (!document.documentElement.classList.contains("dp-scroll-lock")) return;
  const scrollable = e.target && e.target.closest ? e.target.closest(".modal-body, .modal-dialog .table-responsive, .dp-drawer-body, .dp-mobile-menu-sheet-body, .dp-cmd-list") : null;
  if (scrollable && scrollable.scrollHeight > scrollable.clientHeight) return;
  e.preventDefault();
}

window.addEventListener("wheel", dpPreventBackgroundScroll, { passive: false });
window.addEventListener("touchmove", dpPreventBackgroundScroll, { passive: false });

document.addEventListener("keydown", function (e) {
  if (e.isComposing) return;
  const ta = e.target && e.target.closest ? e.target.closest(".modal-dialog textarea") : null;
  if (!ta) return;

  if (e.key === "Backspace" && (ta.id === "dpProgDesc" || ta.id === "dpProgFocus") && ta.selectionStart === ta.selectionEnd) {
    const pos = ta.selectionStart || 0;
    const val = ta.value || "";
    const lineStart = val.lastIndexOf("\n", pos - 1) + 1;
    const nextNl = val.indexOf("\n", pos);
    const lineEnd = nextNl === -1 ? val.length : nextNl;
    const lineText = val.slice(lineStart, lineEnd);
    if (lineText.startsWith("• ") && pos <= lineStart + 2) {
      e.preventDefault();
      if (lineText.slice(2).trim() === "") {
        const removeStart = lineStart > 0 ? lineStart - 1 : 0;
        ta.value = val.slice(0, removeStart) + val.slice(lineEnd);
        ta.setSelectionRange(removeStart, removeStart);
      } else {
        ta.setSelectionRange(lineStart + 2, lineStart + 2);
      }
      return;
    }
  }

  if (e.key !== "Enter") return;
  if (e.shiftKey) {
    if (ta.id === "dpProgDesc" || ta.id === "dpProgFocus") {
      e.preventDefault();
      const start = ta.selectionStart || 0;
      const end = ta.selectionEnd || 0;
      const val = ta.value || "";
      const prefix = start === 0 || val.slice(0, start).endsWith("\n") ? "• " : "\n• ";
      ta.value = val.slice(0, start) + prefix + val.slice(end);
      const pos = start + prefix.length;
      ta.setSelectionRange(pos, pos);
    }
    return;
  }
  const form = ta.closest("form");
  if (!form) return;
  e.preventDefault();
  if (typeof form.requestSubmit === "function") {
    form.requestSubmit();
  } else {
    form.dispatchEvent(new Event("submit", { cancelable: true, bubbles: true }));
  }
});

document.addEventListener("input", function (e) {
  const el = e.target;
  if (!el || el.tagName !== "INPUT") return;
  const nameAttr = (el.getAttribute("name") || "").toLowerCase();
  const idAttr = (el.id || "").toLowerCase();

  if (nameAttr === "username") {
    const isLoginForm = Boolean(el.closest("form[action*='/login'], #loginForm") || window.location.pathname.indexOf("/login") === 0);
    const pos = el.selectionStart || 0;
    let nextVal = el.value.toLowerCase();
    if (!isLoginForm) {
      nextVal = nextVal.replace(/\s+/g, "_");
    }
    if (nextVal !== el.value) {
      el.value = nextVal;
      el.setSelectionRange(pos, pos);
    }
    return;
  }

  if (nameAttr === "full_name" || nameAttr === "account_name" || nameAttr === "parent_name" || nameAttr === "student_name" || idAttr === "dpachname") {
    const pos = el.selectionStart || 0;
    const nextVal = el.value.toLowerCase().replace(/(^|[\s.-])([a-z])/g, function (_, sep, ch) {
      return sep + ch.toUpperCase();
    });
    if (nextVal !== el.value) {
      el.value = nextVal;
      el.setSelectionRange(pos, pos);
    }
    return;
  }

  if (el.id !== "dpSetWhatsapp" && (el.type === "tel" || nameAttr.indexOf("phone") !== -1 || idAttr.indexOf("phone") !== -1)) {
    const formatPhone = function (digits) {
      const d = digits.slice(0, 15);
      if (d.length <= 4) return d;
      if (d.length <= 8) return d.slice(0, 4) + "-" + d.slice(4);
      if (d.length <= 12) return d.slice(0, 4) + "-" + d.slice(4, 8) + "-" + d.slice(8);
      return d.slice(0, 4) + "-" + d.slice(4, 8) + "-" + d.slice(8, 12) + "-" + d.slice(12);
    };
    const posFromCount = function (formatted, count) {
      if (count <= 0) return 0;
      let seen = 0;
      for (let i = 0; i < formatted.length; i++) {
        if (/\d/.test(formatted[i])) {
          seen++;
          if (seen === count) return i + 1;
        }
      }
      return formatted.length;
    };
    const pos = el.selectionStart || 0;
    const digitsBefore = el.value.slice(0, pos).replace(/\D/g, "").length;
    const formatted = formatPhone(el.value.replace(/\D/g, ""));
    if (formatted !== el.value) {
      el.value = formatted;
      const nextPos = posFromCount(formatted, digitsBefore);
      el.setSelectionRange(nextPos, nextPos);
    }
  }
});

document.addEventListener("keydown", function (e) {
  const el = e.target;
  if (!el || el.tagName !== "INPUT" || el.id === "dpSetWhatsapp") return;
  const nameAttr = (el.getAttribute("name") || "").toLowerCase();
  const idAttr = (el.id || "").toLowerCase();
  if (!(el.type === "tel" || nameAttr.indexOf("phone") !== -1 || idAttr.indexOf("phone") !== -1)) return;
  if (e.key === "-") {
    e.preventDefault();
    return;
  }
  if (e.key === "Backspace" && el.selectionStart === el.selectionEnd) {
    const pos = el.selectionStart || 0;
    if (pos > 0 && el.value[pos - 1] === "-") {
      e.preventDefault();
      const before = el.value.slice(0, pos).replace(/\D/g, "");
      const after = el.value.slice(pos).replace(/\D/g, "");
      const d = (before.slice(0, -1) + after).slice(0, 15);
      let formatted = d;
      if (d.length > 12) formatted = d.slice(0, 4) + "-" + d.slice(4, 8) + "-" + d.slice(8, 12) + "-" + d.slice(12);
      else if (d.length > 8) formatted = d.slice(0, 4) + "-" + d.slice(4, 8) + "-" + d.slice(8);
      else if (d.length > 4) formatted = d.slice(0, 4) + "-" + d.slice(4);
      el.value = formatted;
      let targetCount = Math.max(0, before.length - 1);
      let nextPos = 0;
      if (targetCount > 0) {
        let seen = 0;
        for (let i = 0; i < formatted.length; i++) {
          if (/\d/.test(formatted[i])) {
            seen++;
            if (seen === targetCount) { nextPos = i + 1; break; }
          }
        }
      }
      el.setSelectionRange(nextPos, nextPos);
    }
  }
});

document.addEventListener("focusout", function (e) {
  const ta = e.target;
  if (!ta || (ta.id !== "dpProgDesc" && ta.id !== "dpProgFocus")) return;
  const cleaned = (ta.value || "")
    .split(/\r?\n/)
    .filter(function (line) {
      return line.replace(/^[•\-*]\s*/, "").trim().length > 0;
    })
    .join("\n");
  if (cleaned !== ta.value) ta.value = cleaned;
});

(function () {
  const path = window.location.pathname || "/";
  if (path === "/" || path === "/landing" || path.indexOf("/login") === 0) return;

  const ICONS = {
    filter: '<polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3"/>',
    search: '<circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>',
    reset: '<polyline points="1 4 1 10 7 10"/><path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10"/>',
    check: '<polyline points="20 6 9 17 4 12"/>',
    x: '<line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>',
    plus: '<line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>',
    trash: '<polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/>',
    edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 1 1 3 3L7 19l-4 1 1-4 12.5-12.5z"/>',
    printer: '<polyline points="6 9 6 2 18 2 18 9"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="8"/>',
    file: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/>',
    send: '<line x1="22" y1="2" x2="11" y2="13"/><polygon points="22 2 15 22 11 13 2 9 22 2"/>',
    wallet: '<rect x="1" y="4" width="22" height="16" rx="2" ry="2"/><line x1="1" y1="10" x2="23" y2="10"/>',
    checkCircle: '<path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/>',
    calendar: '<rect x="3" y="4" width="18" height="18" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/>',
    eye: '<path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/>',
    alert: '<circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/>',
    arrow: '<line x1="5" y1="12" x2="19" y2="12"/><polyline points="12 5 19 12 12 19"/>'
  };

  function makeSvg(key, cls) {
    return '<svg class="' + cls + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (ICONS[key] || ICONS.arrow) + "</svg>";
  }

  function pickIconKey(label) {
    const t = label.toLowerCase();
    if (/(filter|tampilkan|terapkan)/.test(t)) return "filter";
    if (/(cari|search)/.test(t)) return "search";
    if (/(reset|kembali|pulih|default)/.test(t)) return "reset";
    if (/(hapus)/.test(t)) return "trash";
    if (/(batal|tutup|berhalangan)/.test(t)) return "x";
    if (/(tambah|baru|\+)/.test(t)) return "plus";
    if (/(cetak|pdf)/.test(t)) return "printer";
    if (/(kuitansi|catatan|laporan)/.test(t)) return "file";
    if (/(tagih wa|kirim)/.test(t)) return "send";
    if (/(bayar|tagihan|honor|fee|cicilan|uang)/.test(t)) return "wallet";
    if (/(absen|validasi|tandai)/.test(t)) return "checkCircle";
    if (/(jadwal|kalender|periode)/.test(t)) return "calendar";
    if (/(ubah|edit|koreksi|sunting|pengganti|tugaskan|reschedule)/.test(t)) return "edit";
    if (/(simpan|terbitkan|buat|setujui|ya,|lanjutkan|siap|pilih)/.test(t)) return "check";
    if (/(perhatian|merespons)/.test(t)) return "alert";
    if (/(detail|lihat|tinjau|perbesar|buka|semua|riwayat|daftar|baseline)/.test(t)) return "eye";
    return "arrow";
  }

  function hydrateIcons(root) {
    const scope = root && root.querySelectorAll ? root : document;
    const btns = scope.querySelectorAll("button, a.btn, a.dp-bank-btn, a.dp-sel-action, a.dp-table-add-btn");
    btns.forEach(function (el) {
      if (el.dataset.dpIconHydrated) return;
      el.dataset.dpIconHydrated = "1";
      if (el.getAttribute("data-no-auto-icon") === "1") return;
      if (el.querySelector("svg")) return;
      if (el.closest(".dp-floating-nav, .dp-shell-floating-nav, .mobile-bottom-nav, .dp-mobile-menu-sheet, .dp-cmd-palette")) return;
      if (el.matches(".modal-close-btn, .dp-fc-bell, .dp-dash-logout-btn, .dp-notif-del-btn, .dp-cmd-trigger, .dp-brand-trigger, .dp-nav-pill, .dp-mobile-nav-item")) return;
      const text = (el.textContent || "").replace(/\s+/g, " ").trim();
      if (!text || text === "×" || text === "✕") return;
      const lower = text.toLowerCase();
      if (lower === "kontak" || lower === "masuk" || lower === "keluar" || lower === "logout" || lower.indexOf("desi private") === 0) return;

      const key = pickIconKey(text);
      if (key === "plus" && el.firstChild && el.firstChild.nodeType === 3) {
        el.firstChild.textContent = el.firstChild.textContent.replace(/^\s*\+\s*/, "");
      }
      el.insertAdjacentHTML("afterbegin", makeSvg(key, "dp-auto-btn-icon"));
      const cs = window.getComputedStyle(el);
      if (cs.display !== "flex" && cs.display !== "inline-flex") {
        el.style.display = "inline-flex";
        el.style.alignItems = "center";
        el.style.justifyContent = "center";
      }
      if (!el.style.gap) el.style.gap = "6px";
    });

    const inputs = scope.querySelectorAll('input[type="search"], input[name="q"], input[name="search"], input[placeholder*="Cari"], input[placeholder*="cari"]');
    inputs.forEach(function (inp) {
      if (inp.dataset.dpSearchHydrated) return;
      inp.dataset.dpSearchHydrated = "1";
      if (inp.closest(".dp-search-input-wrap, .dp-cmd-head, .dp-cmd-search-row, .navbar-search")) return;
      if (inp.parentElement && inp.parentElement.querySelector(":scope > .search-icon, :scope > .dp-search-input-icon, :scope > svg")) return;
      if (!inp.parentNode) return;
      const wrap = document.createElement("span");
      wrap.className = "dp-search-input-wrap";
      if (inp.style.maxWidth) wrap.style.maxWidth = inp.style.maxWidth;
      if (inp.style.width) wrap.style.width = inp.style.width;
      inp.parentNode.insertBefore(wrap, inp);
      wrap.insertAdjacentHTML("beforeend", '<span class="dp-search-input-icon">' + makeSvg("search", "dp-auto-btn-icon") + "</span>");
      wrap.appendChild(inp);
      inp.style.setProperty("padding-left", "38px", "important");
    });

    const keepUpper = /^(INV|KW|BRI|BCA|BNI|BSI|BTN|CIMB|OVO|QRIS|SD|SMP|SMA|SMK|SNBT|UTBK|IPA|IPS|MTK|WITA|WIB|WIT|ID|WA|HP|PR|PTN|KGB|TK|PAUD|DESI|PRIVATE)$/;
    const nameEls = scope.querySelectorAll(".table-desi td strong, .table-desi td a, .dp-agenda-item strong, .dp-sublist-top strong");
    nameEls.forEach(function (el) {
      if (el.dataset.dpNameTinted || el.children.length > 0) return;
      if (el.closest(".badge, code, .dp-bank-number") || el.classList.contains("dp-tabular")) return;
      const raw = (el.textContent || "").trim();
      if (!raw || raw.length < 3 || /\d/.test(raw) || raw.indexOf("@") !== -1) return;
      if (raw !== raw.toUpperCase()) return;
      const words = raw.split(/\s+/);
      if (words.every(function (w) { return keepUpper.test(w.replace(/[^A-Z]/g, "")); })) return;
      el.dataset.dpNameTinted = "1";
      el.textContent = raw.toLowerCase().replace(/(^|[\s.-])([a-z])/g, function (_, sep, ch) {
        return sep + ch.toUpperCase();
      });
    });

    scope.querySelectorAll(".modal-overlay form .form-group [required], .dp-settings-form [required]").forEach(function (field) {
      const grp = field.closest(".form-group, .dp-bank-field");
      if (!grp) return;
      const lbl = grp.querySelector(".form-label, label");
      if (!lbl || lbl.dataset.dpReqMarked || lbl.textContent.indexOf("*") !== -1) return;
      lbl.dataset.dpReqMarked = "1";
      lbl.insertAdjacentHTML("beforeend", ' <span style="color: #DC2626;" aria-hidden="true">*</span>');
    });

    scope.querySelectorAll('input[type="password"]').forEach(function (pw) {
      if (pw.dataset.dpPwEye || !pw.parentNode) return;
      pw.dataset.dpPwEye = "1";
      const parent = pw.parentElement;
      if (parent && parent.querySelector('button[onclick*="togglePassword"]')) return;
      const wrap = document.createElement("div");
      wrap.style.cssText = "position: relative; display: flex; align-items: center; width: 100%;";
      pw.parentNode.insertBefore(wrap, pw);
      wrap.appendChild(pw);
      pw.style.paddingRight = "42px";
      const btn = document.createElement("button");
      btn.type = "button";
      btn.setAttribute("data-no-auto-icon", "1");
      btn.setAttribute("aria-label", "Tampilkan kata sandi");
      btn.setAttribute("aria-pressed", "false");
      btn.title = "Tampilkan kata sandi";
      btn.style.cssText = "position: absolute; right: 8px; background: none; border: none; cursor: pointer; padding: 4px; color: var(--text-muted, #64748b); display: inline-flex; align-items: center; justify-content: center;";
      const eyeOpen = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12C4.5 7.5 8 5.5 12 5.5C16 5.5 19.5 7.5 22 12C19.5 16.5 16 18.5 12 18.5C8 18.5 4.5 16.5 2 12Z"/><circle cx="12" cy="12" r="3"/></svg>';
      const eyeClosed = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94"/><path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19"/><line x1="1" y1="1" x2="23" y2="23"/></svg>';
      btn.innerHTML = eyeOpen;
      btn.addEventListener("click", function () {
        const show = pw.type === "password";
        pw.type = show ? "text" : "password";
        btn.setAttribute("aria-pressed", show ? "true" : "false");
        btn.title = show ? "Sembunyikan kata sandi" : "Tampilkan kata sandi";
        btn.innerHTML = show ? eyeClosed : eyeOpen;
      });
      wrap.appendChild(btn);
    });
  }

  let timer = null;
  function scheduleHydrate() {
    if (timer) return;
    timer = setTimeout(function () {
      timer = null;
      hydrateIcons(document);
    }, 40);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", function () { hydrateIcons(document); });
  } else {
    hydrateIcons(document);
  }

  if (typeof MutationObserver === "function") {
    const obs = new MutationObserver(scheduleHydrate);
    document.addEventListener("DOMContentLoaded", function () {
      if (document.body) obs.observe(document.body, { childList: true, subtree: true });
    });
  }
})();

function lockPageScroll() {
  document.documentElement.classList.add("dp-scroll-lock");
}

function unlockPageScroll() {
  if (document.querySelector(".modal-overlay.active, .dp-drawer-panel.is-open, .dp-mobile-menu-sheet.is-open")) {
    return;
  }
  document.documentElement.classList.remove("dp-scroll-lock");
  document.body.style.overflow = "";
  document.body.style.paddingRight = "";
}

function portalOverlayToBody(el) {
  if (el && document.body && el.parentElement !== document.body) {
    document.body.appendChild(el);
  }
}

window.openModal = function(modalId) {
  const modal = document.getElementById(modalId);
  if (!modal) return;
  portalOverlayToBody(modal);
  modal.classList.add("active");
  lockPageScroll();
  const bodyEl = modal.querySelector(".modal-body");
  if (bodyEl) bodyEl.scrollTop = 0;
};

window.closeModal = function(modalId) {
  const modal = document.getElementById(modalId);
  if (!modal) return;
  modal.classList.remove("active");
  unlockPageScroll();
};

let dpOpenGateTimer = null;

function isMobileFastMode() {
  return Boolean(
    window.matchMedia &&
      (window.matchMedia("(max-width: 1024px)").matches ||
        window.matchMedia("(hover: none) and (pointer: coarse)").matches)
  );
}

function mountClosingGate() {
  let curtain = document.getElementById("dpGateCurtain");
  if (!curtain) {
    const photoUrl =
      (document.body && document.body.getAttribute("data-login-photo")) ||
      "/static/images/client/galeri_02.webp";
    curtain = document.createElement("div");
    curtain.id = "dpGateCurtain";
    curtain.className = "dp-gate-curtain";
    curtain.innerHTML =
      '<div class="dp-gate-door dp-gate-door--left">' +
        '<img class="dp-gate-door-photo" src="' + photoUrl + '" alt="">' +
        '<div class="dp-gate-door-fade"></div>' +
      '</div>' +
      '<div class="dp-gate-door dp-gate-door--right"></div>';
    document.body.appendChild(curtain);
  }
  window.requestAnimationFrame(() => curtain.classList.add("is-closing"));
  return curtain;
}

function cleanupGateCurtain() {
  const curtain = document.getElementById("dpGateCurtain");
  if (curtain) curtain.remove();
  const openGate = document.getElementById("dpOpenGate");
  if (openGate) {
    openGate.classList.remove("is-opening");
    delete openGate.dataset.animating;
  }
  if (dpOpenGateTimer) {
    window.clearTimeout(dpOpenGateTimer);
    dpOpenGateTimer = null;
  }
  document.documentElement.classList.remove("dp-opening-gate");
  document.body.classList.remove("dp-page-leaving", "dp-login-leaving");
  if (!document.querySelector(".modal-overlay.active, .dp-drawer-panel.is-open")) {
    document.body.style.overflow = "";
  }
}

function playOpenGateAnimation() {
  const openGate = document.getElementById("dpOpenGate");
  const reduced = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (!openGate || reduced || isMobileFastMode()) {
    document.documentElement.classList.remove("dp-opening-gate");
    return;
  }
  if (openGate.dataset.animating === "1") return;
  openGate.dataset.animating = "1";
  document.documentElement.classList.add("dp-opening-gate");
  openGate.classList.remove("is-opening");

  void openGate.offsetWidth;
  window.requestAnimationFrame(() => {
    window.requestAnimationFrame(() => {
      openGate.classList.add("is-opening");
    });
  });
  if (dpOpenGateTimer) window.clearTimeout(dpOpenGateTimer);
  dpOpenGateTimer = window.setTimeout(() => {
    document.documentElement.classList.remove("dp-opening-gate");
    openGate.classList.remove("is-opening");
    delete openGate.dataset.animating;
    dpOpenGateTimer = null;
  }, 420);
}

let dpLoginSubmitting = false;

window.addEventListener("pageshow", (e) => {
  const isLanding = document.body && document.body.classList.contains("dp-landing-body") && !document.body.classList.contains("dp-login-page");
  const openGate = document.getElementById("dpOpenGate");
  const shouldKeepOpening = !isMobileFastMode() && Boolean(openGate) && document.documentElement.classList.contains("dp-opening-gate");

  const curtain = document.getElementById("dpGateCurtain");
  if (curtain) curtain.remove();
  document.body.classList.remove("dp-page-leaving", "dp-login-leaving");
  if (!document.querySelector(".modal-overlay.active, .dp-drawer-panel.is-open")) {
    document.body.style.overflow = "";
  }

  if (isMobileFastMode()) {
    document.documentElement.classList.remove("dp-opening-gate");
    return;
  }

  let fromLoginBack = false;
  if (isLanding) {
    try {
      const leftTs = Number(sessionStorage.getItem("dp_left_login") || "0");
      if (leftTs && Date.now() - leftTs < 4000) {
        sessionStorage.removeItem("dp_left_login");
        fromLoginBack = true;
      } else if (leftTs) {
        sessionStorage.removeItem("dp_left_login");
      }
    } catch (_) {}
  }

  if (openGate && (shouldKeepOpening || (isLanding && fromLoginBack)) && openGate.dataset.animating !== "1") {
    playOpenGateAnimation();
  }
});

window.addEventListener("pagehide", () => {
  cleanupGateCurtain();
  if (!isMobileFastMode() && document.body && document.body.classList.contains("dp-login-page") && !dpLoginSubmitting) {
    try { sessionStorage.setItem("dp_left_login", String(Date.now())); } catch (_) {}
  }
});

function initMain() {
  const isLanding = document.body && document.body.classList.contains("dp-landing-body") && !document.body.classList.contains("dp-login-page");
  const openGate = document.getElementById("dpOpenGate");
  const hasOpeningFlag = !isMobileFastMode() && Boolean(openGate) && document.documentElement.classList.contains("dp-opening-gate");
  if (!hasOpeningFlag) {
    cleanupGateCurtain();
  } else {
    const curtain = document.getElementById("dpGateCurtain");
    if (curtain) curtain.remove();
    playOpenGateAnimation();
  }
  if (document.body && document.body.classList.contains("dp-login-page")) {
    dpLoginSubmitting = false;
    try {
      sessionStorage.removeItem("dp_left_login");
      sessionStorage.removeItem("dp_gate_open");
    } catch (_) {}
    const reduced = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    document.querySelectorAll("form").forEach((f) => {
      f.addEventListener("submit", (e) => {
        if (dpLoginSubmitting) return;
        if (typeof f.checkValidity === "function" && !f.checkValidity()) return;
        dpLoginSubmitting = true;
        if (!reduced && !isMobileFastMode()) {
          e.preventDefault();
          document.body.classList.add("dp-login-leaving");
          try { sessionStorage.setItem("dp_gate_open", "1"); } catch (_) {}
          window.setTimeout(() => {
            f.submit();
          }, 140);
        }
      });
    });
  } else if (!isLanding) {
    try { sessionStorage.removeItem("dp_left_login"); } catch (_) {}
  }

  if (window.location.pathname === "/landing" && window.history && typeof window.history.replaceState === "function") {
    window.history.replaceState(null, "", "/" + window.location.search + window.location.hash);
  }

  document.querySelectorAll("img").forEach((img) => {
    img.setAttribute("draggable", "false");
  });
  document.addEventListener("dragstart", (e) => {
    if (e.target && (e.target.tagName === "IMG" || e.target.closest("img"))) {
      e.preventDefault();
    }
  });
  document.addEventListener("contextmenu", (e) => {
    if (
      e.target &&
      (e.target.tagName === "IMG" ||
        e.target.closest(".dp-sophie-inner, .dp-poster-modal-frame, .dp-hero-mosaic-cell, .dp-closing-thumb-wrap, .dp-login-photo"))
    ) {
      e.preventDefault();
    }
  });

  const toggleBtn = document.getElementById("mobileToggleBtn");
  const sidebar = document.getElementById("sidebar");
  const closeBtn = document.getElementById("sidebarCloseBtn");
  const backdrop = document.getElementById("sidebarBackdrop");

  function openSidebar() {
    if (sidebar) sidebar.classList.add("show");
    if (backdrop) backdrop.classList.add("active");
    if (window.innerWidth <= 1023) document.body.style.overflow = "hidden";
  }

  function closeSidebar() {
    if (sidebar) sidebar.classList.remove("show");
    if (backdrop) backdrop.classList.remove("active");
    if (!document.querySelector(".modal-overlay.active")) document.body.style.overflow = "";
  }

  if (sidebar) {
    if (toggleBtn) {
      toggleBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        if (sidebar.classList.contains("show")) closeSidebar();
        else openSidebar();
      });
    }
    if (closeBtn) closeBtn.addEventListener("click", closeSidebar);
    if (backdrop) backdrop.addEventListener("click", closeSidebar);
    sidebar.querySelectorAll(".sidebar-nav a").forEach((link) => {
      link.addEventListener("click", () => {
        if (window.innerWidth <= 1023) closeSidebar();
      });
    });
    window.addEventListener("resize", () => {
      if (window.innerWidth > 1023) closeSidebar();
    });
  }

  const togglePwBtn = document.getElementById("togglePasswordBtn");
  const pwInput = document.getElementById("passwordInput");
  if (togglePwBtn && pwInput) {
    togglePwBtn.addEventListener("click", () => {
      const isPassword = pwInput.type === "password";
      pwInput.type = isPassword ? "text" : "password";
      togglePwBtn.classList.toggle("is-revealed", isPassword);
      togglePwBtn.setAttribute("aria-pressed", isPassword ? "true" : "false");
      togglePwBtn.setAttribute("aria-label", isPassword ? "Sembunyikan kata sandi" : "Tampilkan kata sandi");
      togglePwBtn.setAttribute("title", isPassword ? "Sembunyikan kata sandi" : "Tampilkan kata sandi");
    });
  }

  const heroNav = document.querySelector(".dp-nav-bar.dp-nav-hero");
  const floatBar = document.getElementById("dpFloatBar");
  const progressBar = document.getElementById("dpScrollProgress");
  let scrollTick = false;

  const syncScrollUI = () => {
    scrollTick = false;
    if (document.documentElement.classList.contains("dp-scroll-lock")) return;
    const y = window.scrollY || 0;
    if (heroNav) heroNav.classList.toggle("is-scrolled", y > 48);
    if (floatBar) floatBar.classList.toggle("is-visible", y > 360);
    if (progressBar) {
      const docH = document.documentElement.scrollHeight - window.innerHeight;
      const pct = docH > 0 ? Math.min(1, Math.max(0, y / docH)) : 0;
      progressBar.style.transform = `scaleX(${pct})`;
    }
  };

  syncScrollUI();
  window.addEventListener("scroll", () => {
    if (!scrollTick) {
      scrollTick = true;
      window.requestAnimationFrame(syncScrollUI);
    }
  }, { passive: true });

  const topBtn = document.getElementById("dpFloatTopBtn");
  if (topBtn) {
    topBtn.addEventListener("click", () => {
      window.scrollTo({ top: 0, behavior: "smooth" });
    });
  }

  const drawer = document.getElementById("dpProgramDrawer");
  const drawerBd = document.getElementById("dpDrawerBackdrop");
  const drawerClose = document.getElementById("dpDrawerCloseBtn");
  const drawerDismiss = document.getElementById("dpDrawerDismissBtn");
  if (drawer && drawerBd) {
    const closeDrawer = () => {
      drawer.classList.remove("is-open");
      drawerBd.classList.remove("is-open");
      drawer.setAttribute("aria-hidden", "true");
      drawerBd.setAttribute("aria-hidden", "true");
      unlockPageScroll();
    };
    window.__dpCloseProgramDrawer = closeDrawer;
    const openProgramDrawer = (btn) => {
      if (!btn) return;
      window.__dpActiveProgramBtn = btn;
      window.__dpActiveProgramCard = btn.closest(".dp-program-simple-card");
      const titleEl = document.getElementById("dpDrawerTitle");
      const descEl = document.getElementById("dpDrawerDesc");
      const focusEl = document.getElementById("dpDrawerFocus");
      const leadEl = document.getElementById("dpDrawerCadenceLead");
      const cadEl = document.getElementById("dpDrawerCadence");
      if (titleEl) titleEl.textContent = btn.getAttribute("data-prog-title") || "Program Bimbingan";
      if (descEl) {
        const rawDesc = (btn.getAttribute("data-prog-desc") || "").trim();
        const descLines = rawDesc.split(/\r?\n/).map((s) => s.replace(/^[•\-*]\s*/, "").trim()).filter(Boolean);
        descEl.innerHTML = "";
        if (descLines.length > 1) {
          const ul = document.createElement("ul");
          ul.className = "dp-drawer-focus-list";
          ul.style.margin = "0";
          descLines.forEach((line) => {
            const li = document.createElement("li");
            li.textContent = line;
            ul.appendChild(li);
          });
          descEl.appendChild(ul);
        } else {
          descEl.textContent = descLines[0] || "";
        }
      }
      if (focusEl) {
        focusEl.textContent = "";
        const rawFocus = btn.getAttribute("data-prog-focus") || "";
        rawFocus.split("|").map((s) => s.trim()).filter(Boolean).forEach((item) => {
          const li = document.createElement("li");
          li.textContent = item;
          focusEl.appendChild(li);
        });
      }
      if (leadEl) {
        leadEl.textContent = btn.getAttribute("data-prog-cadence-lead") || "8 Sesi per periode, 90 menit per sesi";
      }
      if (cadEl) cadEl.textContent = btn.getAttribute("data-prog-cadence") || "";
      drawer.classList.add("is-open");
      drawerBd.classList.add("is-open");
      drawer.setAttribute("aria-hidden", "false");
      drawerBd.setAttribute("aria-hidden", "false");
      lockPageScroll();
      const bodyEl = drawer.querySelector(".dp-drawer-body");
      if (bodyEl) bodyEl.scrollTop = 0;
    };

    document.querySelectorAll(".dp-program-simple-card").forEach((card) => {
      const progBtn = card.querySelector(".dp-prog-open-btn");
      if (!progBtn) return;
      card.addEventListener("click", () => {
        openProgramDrawer(progBtn);
      });
      card.addEventListener("keydown", (e) => {
        if (e.target !== card) return;
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          openProgramDrawer(progBtn);
        }
      });
    });

    document.querySelectorAll(".dp-prog-open-btn").forEach((btn) => {
      if (btn.closest(".dp-program-simple-card")) return;
      btn.addEventListener("click", () => {
        openProgramDrawer(btn);
      });
    });
    if (drawerClose) drawerClose.addEventListener("click", closeDrawer);
    if (drawerDismiss) drawerDismiss.addEventListener("click", closeDrawer);
    drawerBd.addEventListener("click", closeDrawer);
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && drawer.classList.contains("is-open")) closeDrawer();
    });
  }

  const openPosterModal = (trigger) => {
    if (!trigger) return;
    const card = trigger.closest(".dp-sophie-card") || trigger;
    window.__dpActivePosterCard = card;
    if (typeof window.__dpOpenPosterDeck === "function") {
      window.__dpOpenPosterDeck(card);
      return;
    }
    window.openModal("dpPosterModal");
  };

  document.querySelectorAll(".dp-sophie-card").forEach((card) => {
    const posterTrigger = card.hasAttribute("data-poster-src")
      ? card
      : card.querySelector(".dp-poster-open-btn");
    if (!posterTrigger) return;
    card.addEventListener("click", () => {
      openPosterModal(posterTrigger);
    });
    card.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        openPosterModal(posterTrigger);
      }
    });
  });

  document.querySelectorAll(".dp-poster-open-btn").forEach((btn) => {
    if (btn.closest(".dp-sophie-card")) return;
    btn.addEventListener("click", () => {
      openPosterModal(btn);
    });
  });

  const prefersReduced = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  document.addEventListener("click", (e) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;

    const brandLogoutLink = e.target.closest("a.dp-brand-home-link[data-logout-url]");
    if (brandLogoutLink) {
      e.preventDefault();
      if (brandLogoutLink.dataset.loggingOut === "1") return;
      brandLogoutLink.dataset.loggingOut = "1";
      const logoutUrl = brandLogoutLink.getAttribute("data-logout-url") || "/logout";
      if (prefersReduced || isMobileFastMode()) {
        fetch(logoutUrl, { credentials: "same-origin", redirect: "follow" })
          .catch(() => {})
          .finally(() => {
            window.location.href = "/";
          });
        return;
      }
      mountClosingGate();
      try { sessionStorage.setItem("dp_gate_open", "1"); } catch (_) {}
      Promise.all([
        fetch(logoutUrl, { credentials: "same-origin", redirect: "follow" }).catch(() => {}),
        new Promise((resolve) => window.setTimeout(resolve, 230))
      ]).finally(() => {
        window.location.href = "/";
      });
      window.setTimeout(cleanupGateCurtain, 2400);
      return;
    }

    if (prefersReduced || isMobileFastMode()) return;

    const link = e.target.closest("a[href]");
    if (!link) return;
    const href = link.getAttribute("href") || "";
    if (!href || href.startsWith("#") || href.startsWith("javascript:") || href.startsWith("mailto:") || href.startsWith("tel:")) return;
    if (link.target === "_blank" || link.hasAttribute("download")) return;
    let destPath = "";
    try {
      const dest = new URL(link.href, window.location.origin);
      if (dest.origin !== window.location.origin || (dest.pathname === window.location.pathname && dest.search === window.location.search)) return;
      destPath = dest.pathname || "";
    } catch (_) {
      return;
    }

    if (destPath === "/login" || destPath.endsWith("/login")) {
      e.preventDefault();
      mountClosingGate();
      try { sessionStorage.setItem("dp_gate_arrived", "1"); } catch (_) {}
      window.setTimeout(() => {
        window.location.href = link.href;
      }, 245);
      window.setTimeout(cleanupGateCurtain, 1800);
      return;
    }

    if (document.body.classList.contains("dp-login-page") && (destPath === "/" || destPath === "/landing")) {
      e.preventDefault();
      document.body.classList.add("dp-login-leaving");
      try { sessionStorage.setItem("dp_gate_open", "1"); } catch (_) {}
      window.setTimeout(() => {
        window.location.href = "/";
      }, 140);
    }
  });

  const attachSwipeDismiss = (el, scrollChildSelector, onDismiss) => {
    if (!el) return;
    let startY = 0;
    let deltaY = 0;
    let tracking = false;
    el.addEventListener("touchstart", (e) => {
      if (!isMobileFastMode() || e.touches.length !== 1) return;
      const scroller = scrollChildSelector ? el.querySelector(scrollChildSelector) : null;
      if (scroller && scroller.scrollTop > 4) return;
      startY = e.touches[0].clientY;
      deltaY = 0;
      tracking = true;
    }, { passive: true });
    el.addEventListener("touchmove", (e) => {
      if (!tracking || e.touches.length !== 1) return;
      deltaY = e.touches[0].clientY - startY;
      if (deltaY > 8) {
        el.style.transition = "none";
        el.style.transform = `translateY(${Math.min(deltaY, 180)}px)`;
      }
    }, { passive: true });
    const finishSwipe = () => {
      if (!tracking) return;
      tracking = false;
      el.style.transition = "";
      el.style.transform = "";
      if (deltaY > 56) {
        onDismiss();
      }
    };
    el.addEventListener("touchend", finishSwipe, { passive: true });
    el.addEventListener("touchcancel", finishSwipe, { passive: true });
  };

  if (drawer && drawerBd) {
    drawerBd.addEventListener("touchmove", (e) => {
      if (e.target === drawerBd) e.preventDefault();
    }, { passive: false });
    attachSwipeDismiss(drawer, ".dp-drawer-body", () => {
      drawer.classList.remove("is-open");
      drawerBd.classList.remove("is-open");
      drawer.setAttribute("aria-hidden", "true");
      drawerBd.setAttribute("aria-hidden", "true");
      unlockPageScroll();
    });
  }

  const menuSheet = document.getElementById("dpMobileMenuSheet");
  const menuBackdrop = document.getElementById("dpMobileMenuBackdrop");
  const menuBody = document.getElementById("dpMobileMenuBody");
  const menuTriggers = document.querySelectorAll(".dp-mobile-menu-trigger");
  if (menuSheet && menuBackdrop && menuBody && menuTriggers.length > 0) {

    const sidebarNav = document.querySelector("#sidebar .sidebar-nav");
    if (sidebarNav && !menuBody.childElementCount) {
      const grid = document.createElement("div");
      grid.className = "dp-mobile-menu-grid";
      sidebarNav.querySelectorAll("a.nav-link").forEach((link) => {
        const tile = document.createElement("a");
        tile.href = link.getAttribute("href") || "#";
        tile.className = "dp-mobile-menu-tile" + (link.classList.contains("active") ? " is-active" : "");
        const iconNode = link.querySelector(".nav-icon");
        if (iconNode) {
          const ic = iconNode.cloneNode(true);
          ic.className = "dp-mobile-menu-tile-ic";
          tile.appendChild(ic);
        }
        const lbl = document.createElement("span");
        lbl.className = "dp-mobile-menu-tile-lbl";
        lbl.textContent = link.textContent.trim();
        tile.appendChild(lbl);
        grid.appendChild(tile);
      });
      menuBody.appendChild(grid);

      const logoutLink = document.querySelector("#sidebar .dp-fc-logout-link");
      if (logoutLink) {
        const foot = document.createElement("div");
        foot.className = "dp-mobile-menu-foot";
        const outBtn = document.createElement("a");
        outBtn.href = logoutLink.getAttribute("href") || "/logout";
        outBtn.className = "dp-mobile-menu-logout";
        outBtn.textContent = "Keluar dari Akun";
        foot.appendChild(outBtn);
        menuBody.appendChild(foot);
      }
    }

    const closeMenuSheet = () => {
      menuSheet.classList.remove("is-open");
      menuBackdrop.classList.remove("is-open");
      menuSheet.setAttribute("aria-hidden", "true");
      menuBackdrop.setAttribute("aria-hidden", "true");
      menuTriggers.forEach((b) => {
        b.classList.remove("active");
        b.setAttribute("aria-expanded", "false");
      });
      unlockPageScroll();
    };

    const openMenuSheet = () => {
      menuSheet.classList.add("is-open");
      menuBackdrop.classList.add("is-open");
      menuSheet.setAttribute("aria-hidden", "false");
      menuBackdrop.setAttribute("aria-hidden", "false");
      menuTriggers.forEach((b) => {
        b.classList.add("active");
        b.setAttribute("aria-expanded", "true");
      });
      lockPageScroll();
      menuBody.scrollTop = 0;
    };

    menuTriggers.forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.preventDefault();
        if (menuSheet.classList.contains("is-open")) closeMenuSheet();
        else openMenuSheet();
      });
    });

    menuBackdrop.addEventListener("click", closeMenuSheet);
    menuBackdrop.addEventListener("touchmove", (e) => {
      if (e.target === menuBackdrop) e.preventDefault();
    }, { passive: false });
    attachSwipeDismiss(menuSheet, ".dp-mobile-menu-sheet-body", closeMenuSheet);
    window.addEventListener("resize", () => {
      if (window.innerWidth > 1023 && menuSheet.classList.contains("is-open")) closeMenuSheet();
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && menuSheet.classList.contains("is-open")) closeMenuSheet();
    });
  }

  document.querySelectorAll(".lightbox-backdrop, #paymentModal").forEach((overlay) => {
    portalOverlayToBody(overlay);
  });

  document.querySelectorAll(".modal-overlay").forEach((overlay) => {
    portalOverlayToBody(overlay);
    overlay.querySelectorAll('form input[type="text"], form input[type="email"], form input[type="tel"], form input:not([type])').forEach((inp) => {
      inp.setAttribute("autocomplete", "one-time-code");
      inp.setAttribute("data-lpignore", "true");
    });
    overlay.querySelectorAll("button").forEach((b) => {
      if (b.type === "button" && b.textContent.replace(/\s+/g, " ").trim().toLowerCase() === "batal") {
        const footer = b.closest(".modal-footer");
        b.remove();
        if (footer && footer.children.length === 0) {
          footer.style.display = "none";
        }
      }
    });
    let startedOnBackdrop = false;
    overlay.addEventListener("pointerdown", (e) => {
      startedOnBackdrop = (e.target === overlay);
    });
    overlay.addEventListener("click", (e) => {
      if (startedOnBackdrop && e.target === overlay) {
        window.closeModal(overlay.id);
      }
      startedOnBackdrop = false;
    });
    overlay.addEventListener("touchmove", (e) => {
      if (e.target === overlay) e.preventDefault();
    }, { passive: false });
    const dialog = overlay.querySelector(".modal-dialog, .modal-content");
    if (dialog) {
      attachSwipeDismiss(dialog, ".modal-body", () => window.closeModal(overlay.id));
    }
  });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      const activeModals = document.querySelectorAll(".modal-overlay.active");
      if (activeModals.length > 0) {
        activeModals.forEach((m) => m.classList.remove("active"));
        unlockPageScroll();
      }
      if (sidebar && sidebar.classList.contains("show")) closeSidebar();
    }
  });

  const scheduleForm = document.getElementById("scheduleForm");
  if (scheduleForm) {
    const mentorSelect = scheduleForm.querySelector("[name='mentor_id']");
    const studentSelect = scheduleForm.querySelector("[name='student_id']");
    const dateInput = scheduleForm.querySelector("[name='schedule_date']");
    const timeInput = scheduleForm.querySelector("[name='start_time']");
    const durationInput = scheduleForm.querySelector("[name='duration_minutes']");
    const conflictAlertBox = document.getElementById("conflictAlertBox");

    async function checkConflictLive() {
      if (!mentorSelect || !studentSelect || !dateInput || !timeInput || !conflictAlertBox) return;
      const mId = mentorSelect.value;
      const sId = studentSelect.value;
      const sDate = dateInput.value;
      const sTime = timeInput.value;
      const duration = durationInput ? durationInput.value : 90;
      if (!mId || !sId || !sDate || !sTime) {
        conflictAlertBox.style.display = "none";
        return;
      }
      try {
        const csrfInput = scheduleForm.querySelector("[name='csrf_token']");
        const headers = { "Content-Type": "application/json" };
        if (csrfInput && csrfInput.value) headers["X-CSRF-Token"] = csrfInput.value;
        const resp = await fetch("/admin/api/check-conflict", {
          method: "POST",
          headers,
          body: JSON.stringify({
            mentor_id: mId,
            student_id: sId,
            schedule_date: sDate,
            start_time: sTime,
            duration: duration,
          }),
        });
        const data = await resp.json();
        conflictAlertBox.replaceChildren();
        const strong = document.createElement("strong");
        if (data.has_conflict) {
          conflictAlertBox.className = "alert-box alert-danger";
          strong.textContent = "Peringatan Bentrokan Jadwal: ";
        } else {
          conflictAlertBox.className = "alert-box alert-success";
          strong.textContent = "Waktu Aman: ";
        }
        conflictAlertBox.appendChild(strong);
        conflictAlertBox.appendChild(document.createTextNode(String(data.message || "")));
        conflictAlertBox.style.display = "block";
      } catch (err) {
        console.error("Gagal memeriksa bentrokan:", err);
      }
    }

    [mentorSelect, studentSelect, dateInput, timeInput, durationInput].forEach((el) => {
      if (el) el.addEventListener("change", checkConflictLive);
    });
  }

  window.prepareMentorReplacementModal = async function(scheduleId, currentMentorName) {
    const modal = document.getElementById("replacementModal");
    const schedIdInput = document.getElementById("replaceScheduleId");
    const currentMentorSpan = document.getElementById("currentMentorSpan");
    const mentorSelect = document.getElementById("replacementMentorSelect");
    if (!modal || !schedIdInput || !mentorSelect) return;

    schedIdInput.value = scheduleId;
    if (currentMentorSpan) currentMentorSpan.innerText = currentMentorName;
    mentorSelect.replaceChildren();
    const loadingOpt = document.createElement("option");
    loadingOpt.value = "";
    loadingOpt.textContent = "-- Memuat daftar mentor yang memenuhi syarat... --";
    mentorSelect.appendChild(loadingOpt);
    window.openModal("replacementModal");

    try {
      const resp = await fetch(`/admin/api/eligible-replacements/${scheduleId}`);
      const list = await resp.json();
      mentorSelect.replaceChildren();
      const defOpt = document.createElement("option");
      defOpt.value = "";
      defOpt.textContent = "-- Pilih Mentor Pengganti --";
      mentorSelect.appendChild(defOpt);
      list.forEach((item) => {
        const m = item.mentor;
        const opt = document.createElement("option");
        opt.value = m.id;
        opt.disabled = item.has_conflict;
        opt.textContent = `${m.full_name} (${m.expertise}) ${item.has_conflict ? " [BENTROK]" : " [TERSEDIA]"}`;
        mentorSelect.appendChild(opt);
      });
    } catch (_) {
      mentorSelect.replaceChildren();
      const errOpt = document.createElement("option");
      errOpt.value = "";
      errOpt.textContent = "Gagal memuat mentor pengganti";
      mentorSelect.appendChild(errOpt);
    }
  };
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", initMain);
} else {
  initMain();
}

(function () {
  if (typeof window.initParentSearchPicker === "function") return;
  const pickers = {};
  const SEARCH_ICON_SVG = '<svg class="dp-auto-btn-icon" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>';

  function normalizeDigits(v) {
    return String(v || "").replace(/\D+/g, "");
  }

  function clearState(state, dispatchChange) {
    state.setValue("", dispatchChange !== false);
    state.searchInput.value = "";
    state.searchInput.setCustomValidity("");
    state.clearBtn.hidden = true;
    if (state.pickedBadge) state.pickedBadge.hidden = true;
    state.resultsBox.hidden = true;
    state.resultsBox.replaceChildren();
    state.activeIndex = -1;
  }

  window.clearParentSearchPicker = function (pickerId) {
    const state = pickers[pickerId];
    if (state) clearState(state, true);
  };

  function mountSearchDropdown(cfg) {
    const {
      picker,
      searchInput,
      clearBtn,
      pickedBadge,
      resultsBox,
      items,
      getValue,
      setValue,
      isRequired,
      requiredMessage,
      emptyText,
      compact,
      newParentDivId,
    } = cfg;

    const MAX_RESULTS = 8;
    const state = {
      picker,
      searchInput,
      clearBtn,
      pickedBadge,
      resultsBox,
      items,
      setValue,
      matches: [],
      activeIndex: -1,
    };
    if (cfg.pickerId) pickers[cfg.pickerId] = state;

    function formatDisplay(item) {
      return item.sub ? `${item.name} (${item.sub})` : item.name;
    }

    function applyVisualSelection(item) {
      if (!item) {
        searchInput.value = "";
        clearBtn.hidden = true;
        if (pickedBadge) pickedBadge.hidden = true;
        return;
      }
      searchInput.value = formatDisplay(item);
      searchInput.setCustomValidity("");
      clearBtn.hidden = false;
      if (pickedBadge && !compact) {
        pickedBadge.textContent = item.sub ? `Terpilih: ${item.name} · ${item.sub}` : `Terpilih: ${item.name}`;
        pickedBadge.hidden = false;
      }
    }

    function selectItem(item) {
      setValue(String(item.id), true);
      applyVisualSelection(item);
      resultsBox.hidden = true;
      resultsBox.replaceChildren();
      state.activeIndex = -1;
    }

    function renderResults(rawQuery) {
      const q = (rawQuery || "").trim().toLowerCase();
      const qDigits = normalizeDigits(rawQuery);
      resultsBox.replaceChildren();
      state.activeIndex = -1;

      if (!q) {
        state.matches = [];
        resultsBox.hidden = true;
        return;
      }

      const scored = [];
      for (let i = 0; i < items.length; i++) {
        const it = items[i];
        const nameLower = (it.name || "").toLowerCase();
        const subLower = (it.sub || "").toLowerCase();
        const subDigits = normalizeDigits(it.sub);
        let rank = -1;
        if (nameLower.startsWith(q)) rank = 0;
        else if (nameLower.includes(" " + q)) rank = 1;
        else if (nameLower.includes(q)) rank = 2;
        else if (qDigits && subDigits.includes(qDigits)) rank = 3;
        else if (subLower.includes(q)) rank = 4;
        if (rank !== -1) scored.push({ item: it, rank });
      }
      scored.sort(function (a, b) {
        if (a.rank !== b.rank) return a.rank - b.rank;
        return (a.item.name || "").localeCompare(b.item.name || "", "id");
      });

      const shown = scored.slice(0, MAX_RESULTS).map(function (s) { return s.item; });
      state.matches = shown;

      if (shown.length === 0) {
        const empty = document.createElement("div");
        empty.className = "dp-parent-results-empty";
        empty.textContent = emptyText || "Data tidak ditemukan.";
        resultsBox.appendChild(empty);
        resultsBox.hidden = false;
        return;
      }

      shown.forEach(function (item, idx) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "dp-parent-option";
        btn.setAttribute("data-no-auto-icon", "1");
        btn.dataset.idx = String(idx);

        const nameSpan = document.createElement("span");
        nameSpan.className = "dp-parent-option-name";
        nameSpan.textContent = item.name || "-";

        btn.appendChild(nameSpan);
        if (item.sub) {
          const subSpan = document.createElement("span");
          subSpan.className = "dp-parent-option-phone";
          subSpan.textContent = item.sub;
          btn.appendChild(subSpan);
        }

        btn.addEventListener("mousedown", function (ev) {
          ev.preventDefault();
          selectItem(item);
        });
        resultsBox.appendChild(btn);
      });

      if (scored.length > MAX_RESULTS) {
        const meta = document.createElement("div");
        meta.className = "dp-parent-results-meta";
        meta.textContent = `Menampilkan ${MAX_RESULTS} dari ${scored.length} hasil — ketik lebih spesifik`;
        resultsBox.appendChild(meta);
      }
      resultsBox.hidden = false;
    }

    function syncFromCurrentValue() {
      const cur = String(getValue() || "");
      const found = cur ? items.find(function (it) { return String(it.id) === cur; }) : null;
      applyVisualSelection(found || null);
    }

    syncFromCurrentValue();

    searchInput.addEventListener("input", function () {
      const hadVal = Boolean(getValue());
      setValue("", false);
      if (hadVal) setValue("", false);
      searchInput.setCustomValidity("");
      if (pickedBadge) pickedBadge.hidden = true;
      clearBtn.hidden = searchInput.value.length === 0;
      renderResults(searchInput.value);
    });

    searchInput.addEventListener("keydown", function (ev) {
      if (resultsBox.hidden || state.matches.length === 0) return;
      if (ev.key === "ArrowDown") {
        ev.preventDefault();
        state.activeIndex = (state.activeIndex + 1) % state.matches.length;
      } else if (ev.key === "ArrowUp") {
        ev.preventDefault();
        state.activeIndex = state.activeIndex <= 0 ? state.matches.length - 1 : state.activeIndex - 1;
      } else if (ev.key === "Enter") {
        ev.preventDefault();
        const idx = state.activeIndex >= 0 ? state.activeIndex : 0;
        if (state.matches[idx]) selectItem(state.matches[idx]);
        return;
      } else if (ev.key === "Escape") {
        resultsBox.hidden = true;
        return;
      } else {
        return;
      }
      resultsBox.querySelectorAll(".dp-parent-option").forEach(function (el, i) {
        el.classList.toggle("is-active", i === state.activeIndex);
      });
    });

    clearBtn.addEventListener("click", function () {
      clearState(state, true);
      searchInput.focus();
    });

    document.addEventListener("click", function (ev) {
      if (!picker.contains(ev.target)) {
        resultsBox.hidden = true;
      }
    });

    const form = picker.closest("form");
    if (form && isRequired) {
      form.addEventListener("submit", function (ev) {
        const newDiv = newParentDivId ? document.getElementById(newParentDivId) : null;
        const isCreatingNew = newDiv && newDiv.style.display !== "none";
        if (!isCreatingNew && !getValue()) {
          ev.preventDefault();
          ev.stopImmediatePropagation();
          searchInput.setCustomValidity(requiredMessage || "Pilih salah satu opsi dari hasil pencarian.");
          searchInput.reportValidity();
          searchInput.focus();
        }
      }, true);
    }

    return { syncFromCurrentValue };
  }

  window.initParentSearchPicker = function (cfg) {
    const picker = document.getElementById(cfg.pickerId);
    const hiddenInput = document.getElementById(cfg.hiddenInputId);
    const searchInput = document.getElementById(cfg.searchInputId);
    const clearBtn = document.getElementById(cfg.clearBtnId);
    const pickedBadge = document.getElementById(cfg.pickedBadgeId);
    const resultsBox = document.getElementById(cfg.resultsBoxId);
    const dataEl = document.getElementById(cfg.dataElId);
    if (!picker || !hiddenInput || !searchInput || !clearBtn || !pickedBadge || !resultsBox || !dataEl) return;
    if (picker.dataset.dpPickerReady === "1") return;
    picker.dataset.dpPickerReady = "1";

    let rawItems = [];
    try {
      rawItems = JSON.parse(dataEl.textContent || "[]");
    } catch (_) {
      rawItems = [];
    }
    const items = rawItems.map(function (it) {
      return { id: it.id, name: it.name || "", sub: it.phone || it.sub || "" };
    });

    mountSearchDropdown({
      pickerId: cfg.pickerId,
      picker,
      searchInput,
      clearBtn,
      pickedBadge,
      resultsBox,
      items,
      getValue: function () { return hiddenInput.value; },
      setValue: function (val, fire) {
        hiddenInput.value = val;
        if (fire) hiddenInput.dispatchEvent(new Event("change", { bubbles: true }));
      },
      isRequired: true,
      requiredMessage: "Pilih orang tua / wali murid dari hasil pencarian, atau klik + Wali Baru.",
      emptyText: "Wali tidak ditemukan. Gunakan tombol + Wali Baru jika wali belum terdaftar.",
      compact: false,
      newParentDivId: cfg.newParentDivId,
    });
  };

  window.enhanceSearchableSelect = function (selectEl, opts) {
    if (!selectEl || selectEl.dataset.dpSearchEnhanced === "1") return;
    selectEl.dataset.dpSearchEnhanced = "1";

    const options = opts || {};
    const compact = Boolean(options.compact || selectEl.dataset.searchCompact === "1" || selectEl.closest(".filter-bar"));
    const wasRequired = Boolean(selectEl.required || selectEl.dataset.dpRequired === "1");
    if (selectEl.required) {
      selectEl.required = false;
      selectEl.dataset.dpRequired = "1";
    }

    const items = [];
    Array.from(selectEl.options || []).forEach(function (opt) {
      if (!opt.value) return;
      items.push({ id: opt.value, name: (opt.textContent || "").trim(), sub: opt.dataset.sub || "" });
    });

    const picker = document.createElement("div");
    picker.className = "dp-parent-picker" + (compact ? " dp-parent-picker--compact" : "");
    if (selectEl.closest(".mentor-select-row")) picker.classList.add("dp-mentor-picker-wrap");

    const row = document.createElement("div");
    row.className = "dp-parent-search-row";
    row.innerHTML = '<span class="dp-search-input-icon" aria-hidden="true">' + SEARCH_ICON_SVG + '</span>';

    const searchInput = document.createElement("input");
    searchInput.type = "text";
    searchInput.className = "form-control dp-parent-search-input";
    searchInput.autocomplete = "off";
    searchInput.placeholder = options.placeholder || selectEl.dataset.searchPlaceholder || "Ketik untuk mencari...";

    const clearBtn = document.createElement("button");
    clearBtn.type = "button";
    clearBtn.className = "dp-parent-clear-btn";
    clearBtn.setAttribute("data-no-auto-icon", "1");
    clearBtn.title = "Hapus pilihan";
    clearBtn.setAttribute("aria-label", "Hapus pilihan");
    clearBtn.hidden = true;
    clearBtn.innerHTML = "&times;";

    const resultsBox = document.createElement("div");
    resultsBox.className = "dp-parent-results";
    resultsBox.hidden = true;

    row.appendChild(searchInput);
    row.appendChild(clearBtn);
    picker.appendChild(row);
    picker.appendChild(resultsBox);

    selectEl.hidden = true;
    selectEl.style.display = "none";
    selectEl.parentNode.insertBefore(picker, selectEl);
    picker.appendChild(selectEl);

    const api = mountSearchDropdown({
      picker,
      searchInput,
      clearBtn,
      pickedBadge: null,
      resultsBox,
      items,
      getValue: function () { return selectEl.value; },
      setValue: function (val, fire) {
        selectEl.value = val;
        if (fire) selectEl.dispatchEvent(new Event("change", { bubbles: true }));
      },
      isRequired: wasRequired,
      requiredMessage: selectEl.dataset.searchRequiredMsg || "Ketik dan pilih salah satu opsi terlebih dahulu.",
      emptyText: selectEl.dataset.searchEmpty || "Tidak ada data yang cocok.",
      compact: true,
    });

    selectEl._dpSyncPicker = api.syncFromCurrentValue;
    selectEl._dpPickerEl = picker;
  };

  window.syncSearchableSelect = function (selectEl) {
    if (selectEl && typeof selectEl._dpSyncPicker === "function") {
      selectEl._dpSyncPicker();
    }
  };

  window.initAllSearchableSelects = function (root) {
    const scope = root && root.querySelectorAll ? root : document;
    scope.querySelectorAll("select.dp-search-select, select[data-search-picker]").forEach(function (sel) {
      window.enhanceSearchableSelect(sel);
    });
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", function () { window.initAllSearchableSelects(document); });
  } else {
    window.initAllSearchableSelects(document);
  }
})();
