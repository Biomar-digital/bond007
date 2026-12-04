/* =====================================================================
   Q BRANCH CONTROL ROOM — admin dashboard logic
   Security model: this page holds NO secrets. Access to results is
   enforced by Supabase Row Level Security: only signed-in users listed
   in public.admins can read nominations or change settings.
   ===================================================================== */
(function () {
  "use strict";

  var CFG = window.BOND_CONFIG || {};
  var REFRESH_MS = 10000;
  var CATS = [
    { key: "sparkle_outfit", num: "01", title: "Best License-to-Sparkle Outfit", short: "Sparkle" },
    { key: "high_roller", num: "02", title: "Casino High Roller of the Night", short: "Roller" },
    { key: "bond_prop", num: "03", title: "Most Convincing Bond Prop", short: "Prop" }
  ];

  var $ = function (id) { return document.getElementById(id); };
  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }
  function store(k, v) {
    try { if (v === undefined) return localStorage.getItem(k); if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (e) { return null; }
  }

  if (!window.supabase || !/^https:\/\//.test(CFG.supabaseUrl || "") || /YOUR-/.test((CFG.supabaseUrl || "") + (CFG.supabaseKey || ""))) {
    document.body.textContent = "Supabase is not configured yet — fill in assets/js/config.js.";
    return;
  }

  var sb = window.supabase.createClient(CFG.supabaseUrl, CFG.supabaseKey, {
    auth: { persistSession: true, autoRefreshToken: true, storageKey: "bond007-admin-auth" }
  });

  var state = {
    rows: [], merges: [], open: null, lastOk: null,
    selected: new Set(), showAll: {}, timer: null, loading: false, model: null
  };

  /* =====================================================================
     AUTH
     ===================================================================== */
  function showLogin(message) {
    stopTimer();
    $("app").hidden = true;
    $("login").hidden = false;
    var m = $("loginMsg");
    if (message) { m.textContent = message; m.hidden = false; } else m.hidden = true;
  }

  function verifyAdmin() {
    return sb.rpc("is_admin").then(function (r) {
      if (r.error) throw r.error;
      return r.data === true;
    });
  }

  $("loginForm").addEventListener("submit", function (e) {
    e.preventDefault();
    var btn = $("loginBtn"), m = $("loginMsg");
    m.hidden = true;
    var email = $("email").value.trim(), pw = $("password").value;
    if (!email || !pw) { m.textContent = "Enter your email and password."; m.hidden = false; return; }
    btn.disabled = true; btn.textContent = "Verifying clearance…";
    sb.auth.signInWithPassword({ email: email, password: pw }).then(function (r) {
      if (r.error) throw r.error;
      return verifyAdmin();
    }).then(function (ok) {
      if (!ok) { return sb.auth.signOut().then(function () { throw new Error("This account does not have administrator clearance."); }); }
      $("password").value = "";
      enter();
    }).catch(function (err) {
      var t = (err && err.message) || "Sign-in failed.";
      if (/invalid login/i.test(t)) t = "Incorrect email or password.";
      if (/fetch|network/i.test(t)) t = "Can't reach the server. Check your connection.";
      m.textContent = t; m.hidden = false;
    }).then(function () { btn.disabled = false; btn.textContent = "Enter control room"; });
  });

  $("logoutBtn").addEventListener("click", function () {
    sb.auth.signOut().finally(function () { state.rows = []; showLogin(); });
  });

  sb.auth.onAuthStateChange(function (evt) {
    if (evt === "SIGNED_OUT") showLogin();
  });

  function enter() {
    $("login").hidden = true;
    $("app").hidden = false;
    var exp = store("bond007.expected");
    if (exp) $("expected").value = exp;
    refresh();
    startTimer();
  }

  /* =====================================================================
     DATA
     ===================================================================== */
  function fetchAllNominations() {
    var page = 1000, all = [];
    function next(from) {
      return sb.from("nominations")
        .select("id,sparkle_outfit,high_roller,bond_prop,created_at")
        .order("created_at", { ascending: true })
        .range(from, from + page - 1)
        .then(function (r) {
          if (r.error) throw r.error;
          all = all.concat(r.data || []);
          return (r.data || []).length === page ? next(from + page) : all;
        });
    }
    return next(0);
  }

  function refresh() {
    if (state.loading) return;
    state.loading = true;
    Promise.all([
      fetchAllNominations(),
      sb.from("name_merges").select("variant_key,canonical_name"),
      sb.from("app_settings").select("nominations_open,updated_at").eq("id", 1).maybeSingle()
    ]).then(function (res) {
      var m = res[1], s = res[2];
      if (m.error) throw m.error;
      if (s.error) throw s.error;
      state.rows = res[0];
      state.merges = m.data || [];
      state.open = s.data ? !!s.data.nominations_open : null;
      state.lastOk = new Date();
      hideAppMsg();
      render();
    }).catch(function (err) {
      var code = err && (err.code || err.status);
      if (code === "PGRST301" || code === 401 || /jwt/i.test((err && err.message) || "")) {
        showLogin("Your session expired. Please sign in again.");
        return;
      }
      setStale("Connection problem — retrying… (" + ((err && err.message) || "network") + ")");
    }).then(function () { state.loading = false; });
  }

  function startTimer() {
    stopTimer();
    state.timer = setInterval(function () { if (!document.hidden) refresh(); }, REFRESH_MS);
  }
  function stopTimer() { if (state.timer) clearInterval(state.timer); state.timer = null; }
  document.addEventListener("visibilitychange", function () { if (!document.hidden && !$("app").hidden) refresh(); });
  $("refreshBtn").addEventListener("click", refresh);

  function setStale(text) {
    $("live").classList.add("is-stale");
    var t = state.lastOk ? " Last good update " + state.lastOk.toLocaleTimeString() + "." : "";
    showAppMsg(text + t);
  }
  function showAppMsg(text, ok) { var m = $("appMsg"); m.textContent = text; m.classList.toggle("is-ok", !!ok); m.hidden = false; }
  function hideAppMsg() { $("appMsg").hidden = true; $("live").classList.remove("is-stale"); }
  function flash(text) { showAppMsg(text, true); setTimeout(hideAppMsg, 2600); }

  /* =====================================================================
     NAME NORMALISATION + MERGES
     ===================================================================== */
  function tidy(s) { return String(s || "").normalize("NFC").replace(/\s+/g, " ").trim(); }
  function norm(s) { return tidy(s).toLocaleLowerCase(); }

  function buildMergeIndex() {
    var map = {};
    state.merges.forEach(function (m) { map[m.variant_key] = m.canonical_name; });
    return map;
  }
  // Resolve a raw name to its group key (follows merge chains safely).
  function resolve(raw, map) {
    var key = norm(raw), name = null, hops = 0;
    while (map[key] && hops < 6) {
      name = tidy(map[key]);
      var nk = norm(name);
      if (nk === key) break;
      key = nk; hops++;
    }
    return { key: key, canonical: name };
  }

  function buildModel() {
    var map = buildMergeIndex();
    var groups = {}; // key -> {key, canonical, variants:{text:count}, rawKeys:Set, counts:[a,b,c], total}
    var catTotals = [0, 0, 0];

    state.rows.forEach(function (row) {
      CATS.forEach(function (c, ci) {
        var raw = row[c.key];
        if (!raw || !tidy(raw)) return;
        catTotals[ci]++;
        var r = resolve(raw, map);
        var g = groups[r.key];
        if (!g) g = groups[r.key] = { key: r.key, canonical: null, variants: {}, rawKeys: new Set(), counts: [0, 0, 0], total: 0 };
        if (r.canonical) g.canonical = r.canonical;
        var t = tidy(raw);
        g.variants[t] = (g.variants[t] || 0) + 1;
        g.rawKeys.add(norm(raw));
        g.counts[ci]++; g.total++;
      });
    });

    Object.keys(groups).forEach(function (k) {
      var g = groups[k];
      if (g.canonical) { g.name = g.canonical; return; }
      // Most common spelling wins; prefer one with capitals on a tie.
      g.name = Object.keys(g.variants).sort(function (a, b) {
        return (g.variants[b] - g.variants[a]) || (cap(b) - cap(a)) || a.localeCompare(b);
      })[0];
    });
    function cap(s) { return /[A-ZÀ-Þ]/.test(s.charAt(0)) ? 1 : 0; }

    var list = Object.keys(groups).map(function (k) { return groups[k]; });
    var boards = CATS.map(function (c, ci) {
      var items = list.filter(function (g) { return g.counts[ci] > 0; })
        .map(function (g) { return { g: g, n: g.counts[ci] }; })
        .sort(function (a, b) { return (b.n - a.n) || a.g.name.localeCompare(b.g.name); });
      return rank(items, catTotals[ci]);
    });
    var people = rank(list.map(function (g) { return { g: g, n: g.total }; })
      .sort(function (a, b) { return (b.n - a.n) || a.g.name.localeCompare(b.g.name); }), 0);

    return { groups: groups, list: list, boards: boards, people: people, catTotals: catTotals, map: map };
  }

  // Standard competition ranking (1, 1, 3) with tie flags.
  function rank(items, total) {
    var counts = {};
    items.forEach(function (it) { counts[it.n] = (counts[it.n] || 0) + 1; });
    var pos = 0, prev = null;
    items.forEach(function (it, i) {
      if (it.n !== prev) { pos = i + 1; prev = it.n; }
      it.rank = pos;
      it.tie = counts[it.n] > 1;
      it.pct = total ? (it.n / total) * 100 : 0;
    });
    return items;
  }

  /* =====================================================================
     RENDER
     ===================================================================== */
  function pct(n) { return (Math.round(n * 10) / 10).toFixed(n >= 10 || n === 0 ? 0 : 1) + "%"; }

  function render() {
    var model = state.model = buildModel();
    var total = state.rows.length;

    $("updated").textContent = "Live · updated " + state.lastOk.toLocaleTimeString();

    // Status
    var pill = $("statusPill"), tbtn = $("toggleBtn");
    pill.className = "pill " + (state.open ? "is-open" : "is-closed");
    pill.textContent = state.open ? "Open" : "Closed";
    $("statusText").textContent = state.open ? "Guests can submit nominations." : "The public site shows “The tables are closed”.";
    tbtn.disabled = false;
    tbtn.textContent = state.open ? "Close nominations" : "Re-open nominations";
    tbtn.className = "btn " + (state.open ? "btn--danger" : "btn--gold");

    // KPIs
    $("kTotal").textContent = total;
    var exp = parseInt($("expected").value, 10);
    $("kRate").textContent = exp > 0 ? pct((total / exp) * 100) + " of " + exp + " expected guests" : "Set expected guests to see response rate";
    CATS.forEach(function (c, i) {
      $("kC" + i).textContent = model.catTotals[i];
      $("kP" + i).textContent = total ? pct((model.catTotals[i] / total) * 100) + " of submissions" : "–";
    });

    renderBoards(model);
    renderPeople(model);
    renderMergeList(model);
  }

  function renderBoards(model) {
    var wrap = $("boards");
    wrap.textContent = "";
    CATS.forEach(function (c, ci) {
      var items = model.boards[ci], total = model.catTotals[ci];
      var sec = el("section", "panel board");
      var head = el("div", "board__head");
      var h = el("h2", "h2");
      h.appendChild(el("span", "board__num", c.num));
      h.appendChild(document.createTextNode(c.title));
      head.appendChild(h);
      head.appendChild(el("span", "board__count", total + " nomination" + (total === 1 ? "" : "s")));
      sec.appendChild(head);

      // Leader card
      var leaders = items.filter(function (it) { return it.rank === 1; });
      var lead = el("div", "leader");
      if (!leaders.length) {
        lead.classList.add("is-empty");
        lead.appendChild(el("div", "leader__label", "Current leader"));
        lead.appendChild(el("p", "leader__name", "No nominations yet"));
      } else if (leaders.length > 1) {
        lead.classList.add("is-tie");
        lead.appendChild(el("div", "leader__label", "⚠ Tie for first · " + leaders.length + " nominees"));
        lead.appendChild(el("p", "leader__name", leaders.map(function (l) { return l.g.name; }).join("  ·  ")));
        lead.appendChild(el("p", "leader__meta", leaders[0].n + " each · " + pct(leaders[0].pct) + " each"));
      } else {
        lead.appendChild(el("div", "leader__label", "♛ Current leader"));
        lead.appendChild(el("p", "leader__name", leaders[0].g.name));
        var gap = items[1] ? " · leads by " + (leaders[0].n - items[1].n) : "";
        lead.appendChild(el("p", "leader__meta", leaders[0].n + " nomination" + (leaders[0].n === 1 ? "" : "s") + " · " + pct(leaders[0].pct) + gap));
      }
      sec.appendChild(lead);

      if (!items.length) { sec.appendChild(el("p", "empty", "Waiting for the first nomination…")); wrap.appendChild(sec); return; }

      var ol = el("ol", "rank");
      var max = items[0].n, limit = state.showAll[ci] ? items.length : 10;
      items.slice(0, limit).forEach(function (it) {
        var li = el("li");
        li.appendChild(el("span", "rank__pos", (it.tie ? "T" : "") + it.rank));
        var nm = el("div", "rank__name");
        nm.appendChild(document.createTextNode(it.g.name));
        if (it.tie) nm.appendChild(el("span", "tie", "TIED"));
        var vs = Object.keys(it.g.variants).filter(function (v) { return v !== it.g.name; });
        if (vs.length) nm.appendChild(el("span", "variants", "incl. " + vs.slice(0, 4).join(", ") + (vs.length > 4 ? " …" : "")));
        var bar = el("span", "rank__bar"), fill = el("i");
        fill.style.width = (it.n / max * 100) + "%";
        bar.appendChild(fill); nm.appendChild(bar);
        li.appendChild(nm);
        var n = el("span", "rank__n", String(it.n));
        n.appendChild(el("small", null, pct(it.pct)));
        li.appendChild(n);
        ol.appendChild(li);
      });
      sec.appendChild(ol);
      if (items.length > 10) {
        var more = el("button", "btn btn--ghost btn--tiny more", state.showAll[ci] ? "Show top 10" : "Show all " + items.length);
        more.type = "button";
        more.addEventListener("click", function () { state.showAll[ci] = !state.showAll[ci]; renderBoards(state.model); });
        sec.appendChild(more);
      }
      wrap.appendChild(sec);
    });
  }

  function renderPeople(model) {
    var tb = $("peopleTbl").querySelector("tbody");
    tb.textContent = "";
    if (!model.people.length) {
      var tr0 = el("tr"), td0 = el("td", "empty", "No nominations yet.");
      td0.colSpan = 6; tr0.appendChild(td0); tb.appendChild(tr0); return;
    }
    model.people.forEach(function (it) {
      var tr = el("tr");
      tr.appendChild(el("td", "num", (it.tie ? "T" : "") + it.rank));
      tr.appendChild(el("td", null, it.g.name));
      it.g.counts.forEach(function (n) { tr.appendChild(el("td", "num", n ? String(n) : "·")); });
      tr.appendChild(el("td", "num total", String(it.n)));
      tb.appendChild(tr);
    });
  }

  function renderMergeList(model) {
    var ul = $("mergeList"), q = norm($("mergeSearch").value);
    ul.textContent = "";
    // Drop selections that no longer exist
    state.selected.forEach(function (k) { if (!model.groups[k]) state.selected.delete(k); });

    var list = model.list.slice().sort(function (a, b) { return a.name.localeCompare(b.name); });
    list.forEach(function (g) {
      if (q && g.key.indexOf(q) === -1 && !Object.keys(g.variants).some(function (v) { return norm(v).indexOf(q) !== -1; })) return;
      var li = el("li"), lab = el("label"), cb = el("input");
      cb.type = "checkbox"; cb.value = g.key; cb.checked = state.selected.has(g.key);
      cb.addEventListener("change", function () {
        if (cb.checked) state.selected.add(g.key); else state.selected.delete(g.key);
        if (cb.checked && !$("mergeName").value) $("mergeName").value = g.name;
        updateMergeBtn();
      });
      lab.appendChild(cb);
      var nm = el("span", "nm", g.name);
      var vs = Object.keys(g.variants).map(function (v) { return v + " (" + g.variants[v] + ")"; });
      if (vs.length > 1 || g.canonical) nm.appendChild(el("span", "merged", (g.canonical ? "Merged: " : "Variants: ") + vs.join(", ")));
      lab.appendChild(nm);
      lab.appendChild(el("span", "ct", g.total + "×"));
      li.appendChild(lab);
      if (g.canonical) {
        var un = el("button", "btn btn--ghost btn--tiny", "Unmerge");
        un.type = "button";
        un.addEventListener("click", function () { unmerge(g); });
        li.appendChild(un);
      }
      ul.appendChild(li);
    });
    if (!ul.children.length) ul.appendChild(el("li", "empty", model.list.length ? "No names match the filter." : "Names will appear here as nominations arrive."));
    updateMergeBtn();
  }

  function updateMergeBtn() {
    var b = $("mergeBtn");
    b.disabled = state.selected.size < 2 || !tidy($("mergeName").value);
    b.textContent = state.selected.size >= 2 ? "Merge " + state.selected.size + " selected" : "Merge selected";
  }

  $("mergeSearch").addEventListener("input", function () { if (state.model) renderMergeList(state.model); });
  $("mergeName").addEventListener("input", updateMergeBtn);
  $("expected").addEventListener("input", function () { store("bond007.expected", this.value || null); if (state.model) render(); });

  /* ---------- Merge actions ---------- */
  $("mergeBtn").addEventListener("click", function () {
    var name = tidy($("mergeName").value);
    if (state.selected.size < 2 || !name) return;
    var model = state.model, keys = new Set();
    state.selected.forEach(function (k) {
      var g = model.groups[k]; if (!g) return;
      keys.add(g.key);
      g.rawKeys.forEach(function (rk) { keys.add(rk); });
      // Also re-point any existing merge rows that led into this group
      Object.keys(model.map).forEach(function (vk) { if (resolve(vk, model.map).key === g.key) keys.add(vk); });
    });
    var rows = Array.from(keys).map(function (k) { return { variant_key: k, canonical_name: name }; });
    var btn = this; btn.disabled = true;
    sb.from("name_merges").upsert(rows, { onConflict: "variant_key" }).then(function (r) {
      if (r.error) throw r.error;
      state.selected.clear(); $("mergeName").value = "";
      flash("Merged into “" + name + "”.");
      refresh();
    }).catch(function (e) { showAppMsg("Merge failed: " + (e.message || e)); updateMergeBtn(); });
  });

  function unmerge(g) {
    if (!confirm("Split “" + g.name + "” back into its original spellings?")) return;
    var model = state.model;
    var keys = Object.keys(model.map).filter(function (vk) { return resolve(vk, model.map).key === g.key; });
    if (!keys.length) return;
    sb.from("name_merges").delete().in("variant_key", keys).then(function (r) {
      if (r.error) throw r.error;
      flash("Unmerged “" + g.name + "”.");
      refresh();
    }).catch(function (e) { showAppMsg("Unmerge failed: " + (e.message || e)); });
  }

  /* ---------- Open / close ---------- */
  $("toggleBtn").addEventListener("click", function () {
    if (state.open === null) return;
    var next = !state.open;
    var q = next ? "Re-open nominations? Guests will be able to submit again." : "Close nominations now? Guests will no longer be able to submit.";
    if (!confirm(q)) return;
    var btn = this; btn.disabled = true; btn.textContent = "Updating…";
    sb.from("app_settings").update({ nominations_open: next, updated_at: new Date().toISOString() }).eq("id", 1).select().then(function (r) {
      if (r.error) throw r.error;
      if (!r.data || !r.data.length) throw new Error("No permission to change settings.");
      state.open = !!r.data[0].nominations_open;
      flash(state.open ? "Nominations are OPEN." : "Nominations are CLOSED.");
      refresh();
    }).catch(function (e) { showAppMsg("Could not update: " + (e.message || e)); btn.disabled = false; });
  });

  /* =====================================================================
     CSV EXPORT
     ===================================================================== */
  function csvCell(v) {
    var s = v == null ? "" : String(v);
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; // neutralise spreadsheet formulas
    return '"' + s.replace(/"/g, '""') + '"';
  }
  function download(name, rows) {
    var csv = "﻿" + rows.map(function (r) { return r.map(csvCell).join(","); }).join("\r\n");
    var blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    var a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  }
  function stamp() { return new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-"); }

  $("csvBtn").addEventListener("click", function () {
    var model = state.model || buildModel();
    var head = ["submission_id", "submitted_at_utc"];
    CATS.forEach(function (c) { head.push(c.key + "_original", c.key + "_counted_as"); });
    var out = [head];
    state.rows.forEach(function (r) {
      var line = [r.id, r.created_at];
      CATS.forEach(function (c) {
        var raw = r[c.key] || "";
        var counted = raw ? model.groups[resolve(raw, model.map).key] : null;
        line.push(raw, counted ? counted.name : "");
      });
      out.push(line);
    });
    download("007-awards-nominations-" + stamp() + ".csv", out);
  });

  $("csvSumBtn").addEventListener("click", function () {
    var model = state.model || buildModel();
    var out = [["award", "rank", "nominee", "nominations", "share_of_category_pct", "tied"]];
    CATS.forEach(function (c, ci) {
      model.boards[ci].forEach(function (it) {
        out.push([c.title, it.rank, it.g.name, it.n, (Math.round(it.pct * 10) / 10).toFixed(1), it.tie ? "yes" : "no"]);
      });
    });
    download("007-awards-results-" + stamp() + ".csv", out);
  });

  /* =====================================================================
     BOOT
     ===================================================================== */
  sb.auth.getSession().then(function (r) {
    if (!r.data || !r.data.session) return showLogin();
    return verifyAdmin().then(function (ok) {
      if (ok) enter(); else sb.auth.signOut().then(function () { showLogin("This account does not have administrator clearance."); });
    });
  }).catch(function () { showLogin("Can't reach the server. Check your connection and reload."); });
})();
