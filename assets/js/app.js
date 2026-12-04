/* =====================================================================
   THE 007 AWARDS — public nomination logic
   No frameworks, no tracking, no results ever fetched on this page.
   ===================================================================== */
(function () {
  "use strict";

  var CFG = window.BOND_CONFIG || {};
  var API = (CFG.supabaseUrl || "").replace(/\/+$/, "") + "/rest/v1/rpc/";
  var KEY = CFG.supabaseKey || "";
  var TIMEOUT_MS = 15000;
  var LS = { id: "bond007.submissionId", done: "bond007.submittedAt", draft: "bond007.draft" };
  var FIELDS = ["sparkle_outfit", "high_roller", "bond_prop"];
  var reduceMotion = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };

  var hero = $("#welcome"), awards = $("#awards"), done = $("#done"), closed = $("#closed");
  var form = $("#ballot"), submitBtn = $("#submit"), msg = $("#msg");

  /* ---------- Safe storage (private mode / blocked storage tolerant) ---------- */
  var store = {
    get: function (k) { try { return window.localStorage.getItem(k); } catch (e) { return null; } },
    set: function (k, v) { try { window.localStorage.setItem(k, v); } catch (e) { /* ignore */ } },
    del: function (k) { try { window.localStorage.removeItem(k); } catch (e) { /* ignore */ } }
  };

  function uuid() {
    if (window.crypto && typeof window.crypto.randomUUID === "function") return window.crypto.randomUUID();
    var b = new Uint8Array(16);
    (window.crypto || window.msCrypto).getRandomValues(b);
    b[6] = (b[6] & 0x0f) | 0x40; b[8] = (b[8] & 0x3f) | 0x80;
    var h = Array.prototype.map.call(b, function (x) { return (x + 0x100).toString(16).slice(1); }).join("");
    return h.slice(0, 8) + "-" + h.slice(8, 12) + "-" + h.slice(12, 16) + "-" + h.slice(16, 20) + "-" + h.slice(20);
  }
  function submissionId() {
    var id = store.get(LS.id);
    if (!id || !/^[0-9a-f-]{36}$/i.test(id)) { id = uuid(); store.set(LS.id, id); }
    return id;
  }

  /* ---------- Views ---------- */
  function show(view) {
    var isForm = view === "form";
    hero.hidden = !isForm;
    awards.hidden = !isForm;
    done.hidden = view !== "done";
    closed.hidden = view !== "closed";
    if (!isForm) {
      window.scrollTo(0, 0);
      var target = view === "done" ? done : closed;
      target.focus({ preventScroll: true });
    }
  }

  /* ---------- API ---------- */
  function rpc(fn, body) {
    var ctrl = "AbortController" in window ? new AbortController() : null;
    var timer = setTimeout(function () { if (ctrl) ctrl.abort(); }, TIMEOUT_MS);
    return fetch(API + fn, {
      method: "POST",
      headers: { "Content-Type": "application/json", "apikey": KEY, "Authorization": "Bearer " + KEY },
      body: JSON.stringify(body || {}),
      signal: ctrl ? ctrl.signal : undefined,
      cache: "no-store"
    }).then(function (res) {
      clearTimeout(timer);
      return res.text().then(function (t) {
        var data = null;
        try { data = t ? JSON.parse(t) : null; } catch (e) { data = t; }
        if (!res.ok) {
          var err = new Error((data && data.message) || ("HTTP " + res.status));
          err.code = (data && data.message) || "http_" + res.status;
          err.status = res.status;
          throw err;
        }
        return data;
      });
    }, function (e) {
      clearTimeout(timer);
      var err = new Error("network");
      err.code = e && e.name === "AbortError" ? "timeout" : "network";
      throw err;
    });
  }

  /* ---------- Messages ---------- */
  function say(html, kind) {
    msg.innerHTML = html; // only ever our own static strings
    msg.classList.toggle("is-info", kind === "info");
    msg.hidden = false;
    msg.classList.remove("shake"); void msg.offsetWidth; msg.classList.add("shake");
  }
  function hush() { msg.hidden = true; }

  var ERRORS = {
    empty_ballot: "<strong>Your dossier is empty, agent.</strong> Nominate someone in at least one category.",
    invalid_name_length: "<strong>Check the names.</strong> Each nominee needs 2–60 characters.",
    invalid_name_chars: "<strong>Check the names.</strong> Please use letters only — no links or special symbols.",
    nominations_closed: null, // handled by showing the closed screen
    rate_limited: "<strong>The tables are busy.</strong> Too many transmissions from this network — wait a minute and tap submit again.",
    capacity_reached: "<strong>Ballot box full.</strong> Please let one of the organisers know.",
    timeout: "<strong>Signal lost.</strong> HQ didn't reply in time. Your entries are still here — check your connection and tap submit again.",
    network: "<strong>No signal.</strong> We couldn't reach HQ. Your entries are still here — check your connection and tap submit again.",
    config: "<strong>HQ is not configured yet.</strong> Please let one of the organisers know."
  };

  /* ---------- Validation (mirrors server rules) ---------- */
  var BAD = /[<>{}\[\]\\|^~`$=@#%*_+;:\/"]|https?|www\./i;
  function clean(v) { return (v || "").replace(/\s+/g, " ").trim(); }

  function readBallot() {
    var out = {};
    FIELDS.forEach(function (f) { out[f] = clean(form.elements[f].value); });
    return out;
  }
  function validate(b) {
    var any = false, problem = null, field = null;
    FIELDS.forEach(function (f) {
      var v = b[f];
      if (!v) return;
      any = true;
      if (!problem && (v.length < 2 || v.length > 60)) { problem = "invalid_name_length"; field = f; }
      if (!problem && BAD.test(v)) { problem = "invalid_name_chars"; field = f; }
    });
    if (!any) return { code: "empty_ballot", field: FIELDS[0] };
    return problem ? { code: problem, field: field } : null;
  }

  /* ---------- Draft persistence (so a reload never loses typing) ---------- */
  function saveDraft() {
    var b = {};
    FIELDS.forEach(function (f) { b[f] = form.elements[f].value; });
    store.set(LS.draft, JSON.stringify(b));
  }
  function loadDraft() {
    try {
      var b = JSON.parse(store.get(LS.draft) || "null");
      if (b) FIELDS.forEach(function (f) { if (typeof b[f] === "string") form.elements[f].value = b[f].slice(0, 60); });
    } catch (e) { /* ignore */ }
    syncFilled();
  }
  function syncFilled() {
    FIELDS.forEach(function (f) {
      var card = form.elements[f].closest(".card");
      var filled = clean(form.elements[f].value).length > 0;
      if (card.classList.contains("is-filled") !== filled) card.classList.toggle("is-filled", filled);
    });
  }

  /* ---------- Submit ---------- */
  var busy = false;
  function setBusy(on) {
    busy = on;
    submitBtn.setAttribute("aria-busy", on ? "true" : "false");
    submitBtn.disabled = on;
    $$(".field__input", form).forEach(function (i) { i.readOnly = on; });
  }

  form.addEventListener("submit", function (ev) {
    ev.preventDefault();
    if (busy) return;
    hush();

    if (!/^https:\/\/.+/.test(CFG.supabaseUrl || "") || /YOUR-/.test(CFG.supabaseUrl + KEY)) { say(ERRORS.config); return; }

    var ballot = readBallot();
    var bad = validate(ballot);
    if (bad) {
      say(ERRORS[bad.code]);
      var input = form.elements[bad.field];
      if (input) input.focus();
      return;
    }

    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
    setBusy(true);
    var started = Date.now();

    rpc("submit_nominations", {
      p_id: submissionId(),
      p_sparkle_outfit: ballot.sparkle_outfit || null,
      p_high_roller: ballot.high_roller || null,
      p_bond_prop: ballot.bond_prop || null,
      p_website: form.elements.website.value || null
    }).then(function (data) {
      if (!data || (data.status !== "ok" && data.status !== "duplicate")) throw Object.assign(new Error("bad"), { code: "network" });
      // Keep the spinner up a beat so the moment feels deliberate.
      var wait = Math.max(0, 900 - (Date.now() - started));
      setTimeout(function () {
        store.set(LS.done, new Date().toISOString());
        store.del(LS.draft);
        setBusy(false);
        show("done");
        celebrate();
      }, wait);
    }).catch(function (err) {
      setBusy(false);
      var code = err && err.code;
      if (code === "nominations_closed") { show("closed"); return; }
      say(ERRORS[code] || ERRORS.network);
    });
  });

  /* ---------- Hero → form ---------- */
  $("#accept").addEventListener("click", function () {
    awards.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "start" });
    setTimeout(function () { awards.focus({ preventScroll: true }); }, reduceMotion ? 0 : 700);
  });

  $("#another").addEventListener("click", function () {
    if (!window.confirm("Start a fresh, separate ballot for another guest on this phone?")) return;
    store.del(LS.done); store.del(LS.id); store.del(LS.draft);
    form.reset(); syncFilled(); hush();
    show("form");
    awards.scrollIntoView({ behavior: "auto", block: "start" });
  });

  form.addEventListener("input", function () { syncFilled(); saveDraft(); if (!msg.hidden && !busy) hush(); });

  // Enter on a field jumps to the next one rather than submitting early.
  $$(".field__input", form).forEach(function (input, i, all) {
    input.addEventListener("keydown", function (e) {
      if (e.key === "Enter" && i < all.length - 1) { e.preventDefault(); all[i + 1].focus(); }
    });
  });

  /* ---------- Reveal cards on scroll ---------- */
  var cards = $$(".card");
  if (!reduceMotion && "IntersectionObserver" in window) {
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) { if (e.isIntersecting) { e.target.classList.add("is-in"); io.unobserve(e.target); } });
    }, { threshold: 0.12 });
    cards.forEach(function (c) { io.observe(c); });
  } else {
    cards.forEach(function (c) { c.classList.add("is-in"); });
  }

  /* =====================================================================
     Ambient gold sparkles (very light; paused when hidden / reduced motion)
     ===================================================================== */
  (function sparkles() {
    var c = $("#sparkles");
    if (!c || reduceMotion || !c.getContext) return;
    var ctx = c.getContext("2d"), dpr = Math.min(window.devicePixelRatio || 1, 2), W, H, P = [], raf, last = 0;
    function size() {
      W = c.clientWidth; H = c.clientHeight;
      c.width = W * dpr; c.height = H * dpr; ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      var n = Math.round(Math.min(46, (W * H) / 16000));
      P = [];
      for (var i = 0; i < n; i++) P.push(make(true));
    }
    function make(anywhere) {
      return {
        x: Math.random() * W, y: anywhere ? Math.random() * H : H + 10,
        r: Math.random() * 1.6 + .4, vy: -(Math.random() * .25 + .06), vx: (Math.random() - .5) * .12,
        t: Math.random() * Math.PI * 2, s: Math.random() * .03 + .01
      };
    }
    function frame(ts) {
      raf = requestAnimationFrame(frame);
      if (ts - last < 33) return; // ~30fps is plenty
      last = ts;
      ctx.clearRect(0, 0, W, H);
      for (var i = 0; i < P.length; i++) {
        var p = P[i];
        p.x += p.vx; p.y += p.vy; p.t += p.s;
        if (p.y < -10) P[i] = p = make(false);
        var a = (Math.sin(p.t) + 1) / 2;
        ctx.globalAlpha = a * .85;
        ctx.fillStyle = "#f3d989";
        ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2); ctx.fill();
        if (p.r > 1.5 && a > .8) { // star glint
          ctx.globalAlpha = (a - .8) * 3;
          ctx.fillRect(p.x - p.r * 3, p.y - .3, p.r * 6, .6);
          ctx.fillRect(p.x - .3, p.y - p.r * 3, .6, p.r * 6);
        }
      }
    }
    size();
    window.addEventListener("resize", function () { clearTimeout(size.t); size.t = setTimeout(size, 150); });
    document.addEventListener("visibilitychange", function () {
      if (document.hidden) cancelAnimationFrame(raf); else raf = requestAnimationFrame(frame);
    });
    raf = requestAnimationFrame(frame);
  })();

  /* =====================================================================
     Confirmation celebration — gold confetti, chips and card suits
     ===================================================================== */
  function celebrate() {
    var c = $("#confetti");
    if (!c || reduceMotion || !c.getContext) return;
    var ctx = c.getContext("2d"), dpr = Math.min(window.devicePixelRatio || 1, 2);
    var W = c.clientWidth, H = c.clientHeight;
    c.width = W * dpr; c.height = H * dpr; ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    var golds = ["#f6e39b", "#d4af37", "#b98f2e", "#fff3c4", "#8a6a1e"];
    var suits = ["♠", "♥", "♣", "♦"];
    var bits = [], N = Math.min(140, Math.round(W / 3));
    for (var i = 0; i < N; i++) {
      var kind = Math.random();
      bits.push({
        x: W / 2 + (Math.random() - .5) * 60, y: H * .42,
        vx: (Math.random() - .5) * 13, vy: -Math.random() * 14 - 4,
        rot: Math.random() * 6, vr: (Math.random() - .5) * .35,
        w: Math.random() * 7 + 5, h: Math.random() * 4 + 3,
        kind: kind < .72 ? "foil" : kind < .87 ? "chip" : "suit",
        col: golds[(Math.random() * golds.length) | 0],
        suit: suits[(Math.random() * 4) | 0],
        flip: Math.random() * Math.PI
      });
    }
    var start = performance.now();
    (function tick(now) {
      var t = now - start;
      ctx.clearRect(0, 0, W, H);
      var alive = false;
      bits.forEach(function (b) {
        b.vy += .32; b.vx *= .985; b.vy *= .985;
        b.x += b.vx; b.y += b.vy; b.rot += b.vr; b.flip += .12;
        if (b.y < H + 40) alive = true;
        ctx.save();
        ctx.globalAlpha = Math.max(0, Math.min(1, (4200 - t) / 900));
        ctx.translate(b.x, b.y); ctx.rotate(b.rot);
        if (b.kind === "foil") {
          ctx.scale(1, Math.cos(b.flip));
          ctx.fillStyle = b.col; ctx.fillRect(-b.w / 2, -b.h / 2, b.w, b.h);
        } else if (b.kind === "chip") {
          ctx.scale(Math.cos(b.flip), 1);
          ctx.fillStyle = "#7a1426"; ctx.beginPath(); ctx.arc(0, 0, 8, 0, Math.PI * 2); ctx.fill();
          ctx.strokeStyle = "#f3e9d2"; ctx.lineWidth = 2; ctx.setLineDash([3, 3]);
          ctx.beginPath(); ctx.arc(0, 0, 6, 0, Math.PI * 2); ctx.stroke();
        } else {
          ctx.fillStyle = b.suit === "♥" || b.suit === "♦" ? "#c8233c" : "#f6e39b";
          ctx.font = "bold 16px Georgia, serif"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
          ctx.fillText(b.suit, 0, 0);
        }
        ctx.restore();
      });
      if (alive && t < 5000) requestAnimationFrame(tick); else ctx.clearRect(0, 0, W, H);
    })(start);
  }

  /* =====================================================================
     Boot
     ===================================================================== */
  if (store.get(LS.done)) {
    show("done");
  } else {
    loadDraft();
    // Quietly check whether the ballot is open (never blocks the page).
    if (KEY && !/YOUR-/.test(KEY)) {
      rpc("nominations_open", {}).then(function (open) {
        if (open === false && !store.get(LS.done)) show("closed");
      }).catch(function () { /* offline: let them try; submit will report */ });
    }
  }
})();
