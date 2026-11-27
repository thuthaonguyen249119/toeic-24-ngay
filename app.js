/* 300 từ TOEIC trong 24 ngày — ứng dụng học tĩnh, không cần server. */
(function () {
  "use strict";

  const DATA = window.TOEIC_DATA || [];
  const TOTAL_WORDS = DATA.reduce((s, d) => s + d.vocab.length, 0);
  const main = document.getElementById("main");
  const GUEST_KEY = "toeic24:v1";
  const LAST_USER_KEY = "toeic24:lastUser";
  const userKey = (uid) => "toeic24:v1:u:" + uid;

  /* ---------------- storage ----------------
     Khách: tiến độ lưu trong localStorage (GUEST_KEY).
     Đăng nhập: bản sao cục bộ theo từng tài khoản (userKey) + đồng bộ lên Firestore. */
  const emptyMem = () => ({ days: {}, mistakes: {}, updatedAt: 0 });
  function clean(obj) {
    const m = emptyMem();
    if (obj && typeof obj === "object") {
      if (obj.days && typeof obj.days === "object") m.days = obj.days;
      if (obj.mistakes && typeof obj.mistakes === "object") m.mistakes = obj.mistakes;
      m.updatedAt = +obj.updatedAt || 0;
    }
    return m;
  }
  function lsGet(key) { try { return localStorage.getItem(key); } catch (e) { return null; } }
  function lsSet(key, val) { try { if (val === null) localStorage.removeItem(key); else localStorage.setItem(key, val); } catch (e) { /* ignore */ } }
  function readLocal(key) { try { return clean(JSON.parse(lsGet(key) || "null")); } catch (e) { return emptyMem(); } }
  function hasProgress(m) { return Object.keys(m.days).length > 0 || Object.keys(m.mistakes).length > 0; }

  let user = null; // { uid, username }
  try { user = JSON.parse(lsGet(LAST_USER_KEY) || "null"); } catch (e) { user = null; }
  let mem = user ? readLocal(userKey(user.uid)) : readLocal(GUEST_KEY);
  let syncState = user ? "saved" : "local";
  let pushTimer = null, pushing = null, dirty = false;
  let wantMigrate = false;

  function setSync(state) {
    syncState = state;
    const dot = document.querySelector(".acct-dot");
    if (dot) dot.dataset.state = state;
    const label = document.getElementById("sync-label");
    if (label) label.textContent = SYNC_TEXT[state] || "";
  }
  const SYNC_TEXT = {
    local: "Đang lưu trên trình duyệt này",
    saving: "Đang lưu lên tài khoản…",
    saved: "Đã lưu lên tài khoản",
    error: "Chưa lưu được lên tài khoản (mất mạng?). Tiến độ vẫn được giữ trên máy và sẽ thử lại.",
  };

  function save() {
    mem.updatedAt = Date.now();
    lsSet(user ? userKey(user.uid) : GUEST_KEY, JSON.stringify(mem));
    if (user && window.Cloud && window.Cloud.configured) {
      dirty = true;
      setSync("saving");
      clearTimeout(pushTimer);
      pushTimer = setTimeout(push, 1200);
    }
  }
  async function push() {
    clearTimeout(pushTimer);
    if (!user || !dirty || !window.Cloud || !window.Cloud.configured) return;
    if (pushing) { await pushing; if (!dirty) return; }
    dirty = false;
    const uid = user.uid;
    pushing = window.Cloud.save(uid, { username: user.username, json: JSON.stringify(mem), clientUpdatedAt: mem.updatedAt })
      .then(() => { if (user && user.uid === uid && !dirty) setSync("saved"); })
      .catch((e) => { console.warn("Lưu lên Firebase thất bại", e); dirty = true; setSync("error"); })
      .finally(() => { pushing = null; });
    return pushing;
  }
  window.addEventListener("online", () => { if (dirty) push(); });
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden" && dirty) push(); });

  async function onCloudUser(u) {
    if (!u) {
      if (user) { user = null; lsSet(LAST_USER_KEY, null); }
      mem = readLocal(GUEST_KEY);
      setSync("local");
      refreshAccountChip();
      route();
      return;
    }
    const switched = !user || user.uid !== u.uid;
    user = { uid: u.uid, username: u.username };
    lsSet(LAST_USER_KEY, JSON.stringify(user));
    const local = readLocal(userKey(u.uid));
    if (switched) mem = local;
    refreshAccountChip();
    setSync("saving");
    try {
      const doc = await window.Cloud.load(u.uid);
      const remote = doc && doc.json ? clean(JSON.parse(doc.json)) : null;
      const guest = readLocal(GUEST_KEY);
      if (!remote && !hasProgress(local) && wantMigrate && hasProgress(guest)) {
        mem = guest;
        toast("Đã chuyển tiến độ trên máy này vào tài khoản " + u.username + ".");
        save();
      } else if (remote && remote.updatedAt >= local.updatedAt) {
        mem = remote;
        lsSet(userKey(u.uid), JSON.stringify(mem));
        setSync("saved");
      } else if (hasProgress(local)) {
        mem = local;
        save();
      } else {
        setSync("saved");
      }
    } catch (e) {
      console.warn("Không tải được tiến độ từ Firebase", e);
      setSync("error");
    }
    wantMigrate = false;
    route();
  }
  window.addEventListener("cloud-user", (e) => onCloudUser(e.detail));
  window.addEventListener("cloud-ready", () => {
    if (!window.Cloud.configured && user) { user = null; mem = readLocal(GUEST_KEY); setSync("local"); }
    refreshAccountChip();
    if (location.hash.startsWith("#/account")) route();
  });
  function dayState(n) {
    if (!mem.days[n]) mem.days[n] = {};
    const s = mem.days[n];
    s.known = s.known || [];
    s.seen = s.seen || [];
    s.vi = s.vi || {};
    s.write = s.write || {};
    s.fill = s.fill || {};
    s.mcq = s.mcq || {};
    s.copy = s.copy || {};
    s.steps = s.steps || {};
    return s;
  }
  function peekDay(n) { return mem.days[n] || null; }

  /* ---------------- helpers ---------------- */
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  function esc(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }
  function norm(s) {
    return String(s || "").toLowerCase().replace(/[’‘`]/g, "'").replace(/[.,!?;:]+$/g, "").replace(/\s+/g, " ").trim();
  }
  function variants(word) {
    const w = norm(word);
    const out = new Set([w]);
    w.split("=").forEach((p) => out.add(p.trim()));
    [...out].forEach((v) => {
      if (v.startsWith("a ")) out.add(v.slice(2));
      if (v.startsWith("be ")) out.add(v.slice(3));
    });
    out.delete("");
    return [...out];
  }
  function primary(word) { return word.split("=")[0].trim(); }
  function stem(s) { const t = norm(s).split(" ")[0]; return t.length <= 4 ? t : t.slice(0, 4); }
  function seeded(seed) {
    let x = seed * 9301 + 49297;
    return () => { x = (x * 9301 + 49297) % 233280; return x / 233280; };
  }
  function shuffle(arr, rnd = Math.random) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    return a;
  }
  function toast(msg) {
    const t = $(".toast");
    t.textContent = msg;
    t.classList.add("show");
    clearTimeout(toast._t);
    toast._t = setTimeout(() => t.classList.remove("show"), 2200);
  }
  function recordMistake(day, idx, wrong) {
    const key = day + ":" + idx;
    mem.mistakes[key] = Math.max(0, (mem.mistakes[key] || 0) + (wrong ? 1 : -1));
    if (!mem.mistakes[key]) delete mem.mistakes[key];
  }
  function vocabIndexFor(day, answer) {
    const st = stem(answer);
    return DATA[day - 1].vocab.findIndex((v) => variants(v.word).some((x) => stem(x) === st));
  }

  /* ---------------- speech ---------------- */
  const canSpeak = "speechSynthesis" in window;
  let enVoice = null;
  function pickVoice() {
    if (!canSpeak) return;
    const vs = speechSynthesis.getVoices();
    enVoice = vs.find((v) => /en[-_]US/i.test(v.lang) && /Google|Samantha|Aria|Jenny/i.test(v.name)) ||
      vs.find((v) => /en[-_]US/i.test(v.lang)) || vs.find((v) => /^en/i.test(v.lang)) || null;
  }
  if (canSpeak) { pickVoice(); speechSynthesis.onvoiceschanged = pickVoice; }
  function speak(text, rate = 0.9) {
    if (!canSpeak) { toast("Trình duyệt này chưa hỗ trợ đọc phát âm."); return; }
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = "en-US";
    if (enVoice) u.voice = enVoice;
    u.rate = rate;
    speechSynthesis.speak(u);
  }
  const ICON_SOUND = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11 5 6 9H3v6h3l5 4V5z"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/><path d="M18.5 5.5a9 9 0 0 1 0 13"/></svg>';
  function soundBtn(text, label) {
    return `<button type="button" class="icon-btn" data-say="${esc(text)}" aria-label="${esc(label || "Nghe phát âm " + text)}">${ICON_SOUND}</button>`;
  }
  document.addEventListener("click", (e) => {
    const b = e.target.closest("[data-say]");
    if (b) { e.stopPropagation(); speak(b.dataset.say); }
  });

  /* ---------------- step model ---------------- */
  const STEPS = [
    { id: "learn", session: "day", n: 1, title: "Học từ mới" },
    { id: "vi", session: "day", n: 2, title: "Việt → Anh" },
    { id: "write", session: "day", n: 3, title: "Tự đặt câu" },
    { id: "fill", session: "night", n: 1, title: "Điền từ" },
    { id: "mcq", session: "night", n: 2, title: "Trắc nghiệm" },
    { id: "copy", session: "night", n: 3, title: "Chép 3 lần" },
  ];
  function stepsDone(n) {
    const s = peekDay(n);
    if (!s || !s.steps) return 0;
    return STEPS.filter((st) => s.steps[st.id]).length;
  }
  function markStep(n, id) {
    const s = dayState(n);
    if (!s.steps[id]) { s.steps[id] = true; save(); refreshStepNav(n); }
  }
  function nextUndoneDay() {
    for (const d of DATA) { const s = peekDay(d.day); if (!s || !s.done) return d.day; }
    return null;
  }

  /* ---------------- router ---------------- */
  function route() {
    const h = location.hash.replace(/^#\/?/, "");
    const parts = h.split("/").filter(Boolean);
    if (canSpeak) speechSynthesis.cancel();
    let nav = "home";
    if (parts[0] === "day" && DATA[+parts[1] - 1]) {
      renderDay(+parts[1], STEPS.some((s) => s.id === parts[2]) ? parts[2] : "learn");
      nav = "";
    } else if (parts[0] === "review") { renderReview(); nav = "review"; }
    else if (parts[0] === "notes") { renderNotes(); nav = "notes"; }
    else if (parts[0] === "account") { renderAccount(parts[1] === "signup" ? "signup" : "login"); nav = "account"; }
    else renderHome();
    $$("[data-nav]").forEach((a) => { if (a.dataset.nav === nav) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current"); });
  }
  window.addEventListener("hashchange", () => { route(); window.scrollTo(0, 0); main.focus({ preventScroll: true }); });

  /* ================= HOME ================= */
  function renderHome() {
    const doneDays = DATA.filter((d) => peekDay(d.day) && peekDay(d.day).done).length;
    const known = DATA.reduce((s, d) => s + ((peekDay(d.day) || {}).known || []).length, 0);
    const mistakes = Object.keys(mem.mistakes).length;
    const next = nextUndoneDay();
    const anyStarted = DATA.some((d) => stepsDone(d.day) > 0 || (peekDay(d.day) || {}).done);

    main.innerHTML = `
      <section class="home-head">
        <h1>300 từ vựng TOEIC trong 24 ngày</h1>
        <p class="epigraph">A journey of a thousand miles begins with a single step.</p>
        <p class="muted">Mỗi ngày 12–14 từ. Ban ngày học từ và tự đặt câu, buổi tối dành 15 phút làm bài tập.</p>
        <p class="muted small">${user ? `Đang học bằng tài khoản <b>${esc(user.username)}</b>. Tiến độ được lưu vào tài khoản, đăng nhập ở máy khác là học tiếp được.` : `Bạn đang học ở chế độ khách, tiến độ chỉ lưu trên trình duyệt này. <a href="#/account/signup">Tạo tài khoản</a> để lưu và học tiếp trên mọi máy.`}</p>
      </section>
      <div class="stats" aria-label="Tiến độ">
        <div class="stat"><b>${doneDays}/24</b><span>ngày đã hoàn thành</span></div>
        <div class="stat"><b>${known}/${TOTAL_WORDS}</b><span>từ đánh dấu đã thuộc</span></div>
        <div class="stat"><b>${mistakes}</b><span>từ hay sai cần ôn</span></div>
      </div>
      <div class="row home-actions">
        ${next ? `<a class="btn marker" href="#/day/${next}">${anyStarted ? "Học tiếp ngày " + next : "Bắt đầu ngày 1"}</a>` : `<span class="btn marker" aria-disabled="true">Bạn đã xong 24 ngày</span>`}
        <a class="btn ghost" href="#/review">Ôn tập tổng hợp</a>
      </div>
      <div class="trail-wrap">
        <svg class="trail-svg" aria-hidden="true"><path class="road"/><path class="road-done"/></svg>
        <ol class="trail">
          ${DATA.map((d) => {
            const s = peekDay(d.day) || {};
            const sd = stepsDone(d.day);
            const cls = s.done ? "done" : d.day === next ? "next" : sd ? "started" : "";
            const status = s.done ? "đã xong" : sd ? sd + "/6 bước" : "chưa học";
            return `<li class="stop ${cls}" data-day="${d.day}">
              <a href="#/day/${d.day}" aria-label="Ngày ${d.day}, ${status}">
                <span class="dot">${d.day}</span>
                <span class="preview">${esc(d.vocab.slice(0, 3).map((v) => primary(v.word)).join(", "))}…</span>
                <span class="prog">${s.done ? "Đã xong" : sd ? sd + "/6" : d.vocab.length + " từ"}</span>
              </a></li>`;
          }).join("")}
        </ol>
      </div>
      <section class="backup">
        <h3>Sao lưu tiến độ</h3>
        <p class="muted small">${user ? "Tải về một bản sao tiến độ của tài khoản để cất giữ, hoặc khôi phục từ file đã tải." : "Ở chế độ khách, tiến độ chỉ nằm trên trình duyệt này. Có thể tải file sao lưu rồi khôi phục ở máy khác, hoặc tạo tài khoản để tự đồng bộ."}</p>
        <div class="row">
          <button class="btn ghost small" id="export">Tải file sao lưu</button>
          <label class="btn ghost small" for="import">Khôi phục từ file</label>
          <input type="file" id="import" accept="application/json" hidden>
          <button class="btn ghost small" id="reset">Xoá toàn bộ tiến độ</button>
        </div>
        <p class="small muted"><a href="#/notes">Ghi chú về dữ liệu và cách chấm</a></p>
      </section>`;
    drawTrail();
    $("#export").onclick = () => {
      const blob = new Blob([JSON.stringify(mem, null, 1)], { type: "application/json" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = "toeic-24-ngay-tien-do.json";
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    };
    $("#import").onchange = (e) => {
      const f = e.target.files[0];
      if (!f) return;
      f.text().then((txt) => {
        try {
          const obj = JSON.parse(txt);
          if (!obj || typeof obj.days !== "object") throw new Error("bad");
          mem = clean(obj);
          save(); renderHome(); toast("Đã khôi phục tiến độ.");
        } catch (err) { toast("File không đúng định dạng sao lưu của trang này."); }
      });
    };
    $("#reset").onclick = () => {
      if (confirm(user ? "Xoá toàn bộ tiến độ của tài khoản " + user.username + "?" : "Xoá toàn bộ tiến độ đã lưu trên trình duyệt này?")) {
        mem = emptyMem(); save(); renderHome(); toast("Đã xoá tiến độ.");
      }
    };
  }

  function drawTrail() {
    const wrap = $(".trail-wrap");
    if (!wrap) return;
    const trail = $(".trail", wrap);
    const cols = getComputedStyle(trail).gridTemplateColumns.split(" ").filter(Boolean).length || 6;
    // Lay the stops out as a serpentine: odd rows run right-to-left so day n+1 sits next to day n.
    $$(".stop", trail).forEach((li, i) => {
      const r = Math.floor(i / cols);
      let c = i % cols;
      if (r % 2 === 1) c = cols - 1 - c;
      li.style.gridRow = r + 1;
      li.style.gridColumn = c + 1;
    });
    const box = wrap.getBoundingClientRect();
    const pts = $$(".stop .dot", wrap).map((el) => {
      const r = el.getBoundingClientRect();
      return [r.left - box.left + r.width / 2, r.top - box.top + r.height / 2];
    });
    function build(points) {
      if (points.length < 2) return "";
      let d = `M${points[0][0]},${points[0][1]}`;
      for (let i = 1; i < points.length; i++) {
        const [x0, y0] = points[i - 1], [x1, y1] = points[i];
        if (Math.abs(y1 - y0) < 4) d += ` L${x1},${y1}`;
        else {
          const bulge = x0 > box.width / 2 ? 46 : -46;
          d += ` C${x0 + bulge},${y0} ${x1 + bulge},${y1} ${x1},${y1}`;
        }
      }
      return d;
    }
    $(".road", wrap).setAttribute("d", build(pts));
    let lastDone = 0;
    DATA.forEach((d, i) => { if ((peekDay(d.day) || {}).done) lastDone = i + 1; });
    $(".road-done", wrap).setAttribute("d", build(pts.slice(0, lastDone)));
  }
  window.addEventListener("resize", () => { clearTimeout(drawTrail._t); drawTrail._t = setTimeout(drawTrail, 120); });

  /* ================= DAY ================= */
  function renderDay(n, stepId) {
    const d = DATA[n - 1];
    const s = dayState(n);
    main.innerHTML = `
      <div class="day-head">
        <a class="crumb" href="#/">‹ Lộ trình 24 ngày</a>
        <div class="day-title"><h1>Ngày ${n}</h1><span class="muted"><span class="wc">${d.vocab.length} từ</span><span class="wl">: ${esc(d.vocab.map((v) => primary(v.word)).join(", "))}</span></span></div>
      </div>
      <div class="pledge">
        <label for="pledge">Today, I will learn these ${d.vocab.length} words by heart! Viết một câu tiếng Việt thể hiện quyết tâm của bạn:</label>
        <input id="pledge" type="text" maxlength="160" placeholder="Ví dụ: Hôm nay mình sẽ thuộc hết ${d.vocab.length} từ trước 10 giờ tối." value="${esc(s.pledge || "")}">
      </div>
      <nav class="steps" aria-label="Các bước trong ngày">
        ${["day", "night"].map((ses) => `
          <div class="session ${ses}">
            <span class="session-name"><span class="long">${ses === "day" ? "Ban ngày: học từ" : "Buổi tối: 15 phút bài tập"}</span><span class="short">${ses === "day" ? "Ngày" : "Tối"}</span></span>
            <ol>${STEPS.filter((st) => st.session === ses).map((st) => `
              <li><a class="step-link" href="#/day/${n}/${st.id}" data-step="${st.id}" ${st.id === stepId ? 'aria-current="step"' : ""}>
                <span class="n">${ses === "day" ? "Hoạt động" : "Bài"} ${st.n} <span class="tick-slot"></span></span>
                <span class="t">${st.title}</span></a></li>`).join("")}
            </ol>
          </div>`).join("")}
      </nav>
      <section class="panel" id="panel"></section>
      <div id="finish"></div>`;
    $("#pledge").addEventListener("input", (e) => { s.pledge = e.target.value; save(); });
    refreshStepNav(n);
    const cur = $(".step-link[aria-current]");
    const strip = $(".steps");
    if (cur && strip && strip.scrollWidth > strip.clientWidth) strip.scrollLeft = cur.parentElement.offsetLeft - 60;
    const panel = $("#panel");
    ({ learn: stepLearn, vi: stepVi, write: stepWrite, fill: stepFill, mcq: stepMcq, copy: stepCopy })[stepId](n, d, s, panel);
    renderFinish(n);
  }

  function refreshStepNav(n) {
    const s = peekDay(n) || {};
    $$(".step-link").forEach((a) => {
      const slot = $(".tick-slot", a);
      if (slot) slot.innerHTML = s.steps && s.steps[a.dataset.step] ? '<span class="tick" aria-label="đã xong">✓</span>' : "";
    });
    renderFinish(n);
  }

  function nextStepLink(n, stepId) {
    const i = STEPS.findIndex((s) => s.id === stepId);
    const nx = STEPS[i + 1];
    if (nx) return `<a class="btn ghost" href="#/day/${n}/${nx.id}">Tiếp: ${nx.session === "night" && STEPS[i].session === "day" ? "buổi tối, " : ""}${nx.title}</a>`;
    return "";
  }

  function renderFinish(n) {
    const box = $("#finish");
    if (!box) return;
    const d = DATA[n - 1];
    const s = dayState(n);
    const sd = stepsDone(n);
    if (s.done) {
      const nx = DATA[n] ? `<a class="btn marker" href="#/day/${n + 1}">Sang ngày ${n + 1}</a>` : `<a class="btn marker" href="#/review">Ôn tập tổng hợp</a>`;
      box.innerHTML = `<div class="finish is-done"><div><h3>Hôm nay bạn đã thuộc ${d.vocab.length} từ của ngày ${n}.</h3><p style="color:#E3F4EC">Excellent! Xuất sắc! <button class="linkish" style="color:#fff" id="undo-done">Bỏ đánh dấu</button></p></div>${nx}</div>`;
      $("#undo-done").onclick = () => { s.done = false; save(); renderFinish(n); };
    } else {
      box.innerHTML = `<div class="finish"><div><h3>Đánh dấu hoàn thành ngày ${n}</h3><p>Đã xong ${sd}/6 bước. Bạn có thể đánh dấu bất cứ lúc nào thấy mình đã thuộc.</p></div>
        <button class="btn marker" id="mark-done">Tôi đã thuộc ${d.vocab.length} từ của ngày ${n}</button></div>`;
      $("#mark-done").onclick = () => {
        s.done = true; s.doneAt = new Date().toISOString(); save(); renderFinish(n); toast("Xuất sắc! Đã lưu ngày " + n + ".");
      };
    }
  }

  /* ---- Step 1: flashcards + word list ---- */
  function stepLearn(n, d, s, panel) {
    let i = 0;
    panel.innerHTML = `
      <div class="panel-head">
        <div><h2>Đọc lớn và học thuộc</h2><p class="muted">Bấm vào thẻ để lật xem nghĩa.<span class="kbd-hint"> Phím Space để lật, mũi tên trái/phải để chuyển thẻ.</span></p></div>
        <button class="btn ghost small" id="shuffle">Trộn thẻ</button>
      </div>
      <div class="fc-area">
        <button class="flashcard" id="card" aria-live="polite"></button>
        <div class="fc-controls">
          <button class="icon-btn" id="prev" aria-label="Thẻ trước"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="m15 18-6-6 6-6"/></svg></button>
          <span class="fc-count" id="count"></span>
          <button class="icon-btn" id="next" aria-label="Thẻ sau"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="m9 18 6-6-6-6"/></svg></button>
          <span id="say-slot"></span>
          <button class="btn ghost small known-toggle" id="known" aria-pressed="false">Đã thuộc từ này</button>
        </div>
      </div>
      <table class="wordlist">
        <thead><tr><th>Từ</th><th>Nghĩa</th><th>Ví dụ</th><th><span class="sr">Nghe</span></th></tr></thead>
        <tbody>${d.vocab.map((v, k) => `
          <tr data-k="${k}" class="${s.known.includes(k) ? "is-known" : ""}">
            <td><div class="w">${esc(v.word)}</div><div class="ipa">${esc([v.pos ? "(" + v.pos + ")" : "", v.ipa].filter(Boolean).join(" "))}</div></td>
            <td>${esc(v.meaning)}</td>
            <td class="c-ex ex">${esc(v.example)}</td>
            <td class="c-play">${soundBtn(primary(v.word))}</td>
          </tr>`).join("")}</tbody>
      </table>
      <div class="next-step">${nextStepLink(n, "learn")}</div>`;
    let order = d.vocab.map((_, k) => k);
    const card = $("#card", panel);
    function show(flip) {
      const k = order[i];
      const v = d.vocab[k];
      card.classList.toggle("flipped", !!flip);
      card.innerHTML = `<div class="fc-inner">
        <div class="fc-face fc-front"><div class="fc-word"><span class="hl">${esc(v.word)}</span></div>
          <div class="fc-meta">${esc([v.pos ? "(" + v.pos + ")" : "", v.ipa].filter(Boolean).join("  "))}</div><span class="fc-hint">${matchMedia("(hover: none)").matches ? "Chạm để lật, vuốt ngang để đổi thẻ" : "Bấm để xem nghĩa"}</span></div>
        <div class="fc-face fc-back"><div class="fc-meaning">${esc(v.meaning)}</div><div class="fc-example">${esc(v.example)}</div><span class="fc-hint">${esc(v.word)}</span></div>
      </div>`;
      card.setAttribute("aria-label", `Thẻ ${i + 1}: ${v.word}${flip ? ", nghĩa: " + v.meaning : ""}`);
      $("#count", panel).textContent = `${i + 1} / ${order.length}`;
      $("#say-slot", panel).innerHTML = soundBtn(primary(v.word));
      const kb = $("#known", panel);
      kb.setAttribute("aria-pressed", s.known.includes(k) ? "true" : "false");
      kb.textContent = s.known.includes(k) ? "Đã thuộc ✓" : "Đã thuộc từ này";
      if (!s.seen.includes(k)) { s.seen.push(k); save(); }
      if (s.seen.length >= d.vocab.length) markStep(n, "learn");
    }
    let touchX = null, touchY = null, swiped = false;
    card.addEventListener("touchstart", (e) => { touchX = e.touches[0].clientX; touchY = e.touches[0].clientY; swiped = false; }, { passive: true });
    card.addEventListener("touchend", (e) => {
      if (touchX === null) return;
      const dx = e.changedTouches[0].clientX - touchX, dy = e.changedTouches[0].clientY - touchY;
      touchX = null;
      if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) {
        swiped = true;
        i = (i + (dx < 0 ? 1 : -1) + order.length) % order.length;
        show();
      }
    }, { passive: true });
    card.onclick = () => {
      if (swiped) { swiped = false; return; }
      card.classList.toggle("flipped");
      if (card.classList.contains("flipped")) speak(primary(d.vocab[order[i]].word));
    };
    $("#prev", panel).onclick = () => { i = (i - 1 + order.length) % order.length; show(); };
    $("#next", panel).onclick = () => { i = (i + 1) % order.length; show(); };
    $("#shuffle", panel).onclick = () => { order = shuffle(order); i = 0; show(); toast("Đã trộn thẻ."); };
    $("#known", panel).onclick = () => {
      const k = order[i];
      const at = s.known.indexOf(k);
      if (at >= 0) s.known.splice(at, 1); else s.known.push(k);
      save(); show(card.classList.contains("flipped"));
      const tr = $(`tr[data-k="${k}"]`, panel);
      if (tr) tr.classList.toggle("is-known", s.known.includes(k));
    };
    const onKey = (e) => {
      if (!document.body.contains(card)) { document.removeEventListener("keydown", onKey); return; }
      if (/INPUT|TEXTAREA/.test(document.activeElement.tagName)) return;
      if (e.key === "ArrowRight") { e.preventDefault(); $("#next", panel).click(); }
      else if (e.key === "ArrowLeft") { e.preventDefault(); $("#prev", panel).click(); }
      else if (e.key === " " && document.activeElement !== card) { e.preventDefault(); card.click(); }
    };
    document.addEventListener("keydown", onKey);
    show();
  }

  /* ---- Step 2: Vietnamese -> English ---- */
  function stepVi(n, d, s, panel) {
    const rnd = seeded(n * 31 + 7);
    const order = shuffle(d.vocab.map((_, k) => k), rnd);
    panel.innerHTML = `
      <div class="panel-head"><div><h2>Ghi từ tiếng Anh tương ứng</h2><p class="muted">Nhìn nghĩa tiếng Việt, gõ từ tiếng Anh. Không cần viết hoa.</p></div></div>
      <form id="viform" class="vi-grid" autocomplete="off">
        ${order.map((k) => `<div class="vi-item"><label for="vi-${k}">${esc(d.vocab[k].meaning)}</label>
          <input id="vi-${k}" data-k="${k}" autocapitalize="none" spellcheck="false" value="${esc(s.vi[k] || "")}"><span class="feedback small" id="vf-${k}"></span></div>`).join("")}
      </form>
      <div class="row actionbar"><button class="btn" id="check">Kiểm tra</button><button class="btn ghost" id="clear">Làm lại</button></div>
      <div id="vires"></div>
      <div class="next-step">${nextStepLink(n, "vi")}</div>`;
    $$("input", panel).forEach((inp) => inp.addEventListener("input", () => { s.vi[inp.dataset.k] = inp.value; inp.className = ""; save(); }));
    function accepted(k) {
      const m = norm(d.vocab[k].meaning);
      const pool = d.vocab.filter((v) => norm(v.meaning) === m);
      return pool.flatMap((v) => variants(v.word));
    }
    function check() {
      let ok = 0;
      order.forEach((k) => {
        const inp = $("#vi-" + k, panel);
        const fb = $("#vf-" + k, panel);
        const good = accepted(k).includes(norm(inp.value));
        inp.className = good ? "ok" : "bad";
        fb.className = "feedback small " + (good ? "ok" : "bad");
        fb.textContent = good ? "Đúng" : `Đáp án: ${d.vocab[k].word}`;
        if (good) ok++;
        recordMistake(n, k, !good);
      });
      $("#vires", panel).innerHTML = `<div class="result ${ok === order.length ? "good" : ""}"><span class="score">${ok}/${order.length}</span><span>${ok === order.length ? "Chính xác hết!" : "Xem lại các từ màu đỏ rồi bấm Làm lại để thử lần nữa."}</span></div>`;
      if (ok === order.length) markStep(n, "vi");
      save();
    }
    $("#viform", panel).onsubmit = (e) => { e.preventDefault(); check(); };
    $("#check", panel).onclick = check;
    $("#clear", panel).onclick = () => { s.vi = {}; save(); stepVi(n, d, s, panel); };
  }

  /* ---- Step 3: write own sentences ---- */
  function stepWrite(n, d, s, panel) {
    panel.innerHTML = `
      <div class="panel-head"><div><h2>Tự đặt câu</h2><p class="muted">Mỗi từ một câu tiếng Anh của riêng bạn. Câu được lưu tự động. Trang chỉ kiểm tra câu có dùng đúng từ hay chưa, không chấm ngữ pháp.</p></div>
      <span class="muted small" id="wcount"></span></div>
      <div>${d.vocab.map((v, k) => `
        <div class="write-item">
          <div class="top"><label for="w-${k}"><b>${k + 1}. ${esc(v.word)}</b> <span class="muted small">${esc(v.meaning)}</span></label>${soundBtn(primary(v.word))}</div>
          <textarea id="w-${k}" data-k="${k}" placeholder="Viết câu có từ “${esc(primary(v.word))}”…">${esc(s.write[k] || "")}</textarea>
          <div class="row"><span class="status" id="ws-${k}"></span><button class="linkish" data-sample="${k}">Xem câu mẫu</button></div>
          <p class="sample" id="sm-${k}" hidden>${esc(v.example)}</p>
        </div>`).join("")}</div>
      <div class="next-step">${nextStepLink(n, "write")}</div>`;
    function status(k) {
      const txt = norm(s.write[k] || "");
      const el = $("#ws-" + k, panel);
      if (!txt) { el.textContent = ""; el.className = "status"; return false; }
      const words = txt.replace(/[^a-z' ]/g, " ").split(/\s+/);
      const has = variants(d.vocab[k].word).some((v) => {
        const first = v.split(" ")[0];
        const st = first.length <= 4 ? first : first.slice(0, Math.max(4, first.length - 2));
        return words.some((w) => w.startsWith(st));
      });
      el.textContent = has ? "Câu đã dùng từ này" : `Câu chưa có từ “${primary(d.vocab[k].word)}”`;
      el.className = "status " + (has ? "ok" : "bad");
      return has;
    }
    function count() {
      const c = d.vocab.filter((_, k) => status(k)).length;
      $("#wcount", panel).textContent = `${c}/${d.vocab.length} câu`;
      if (c === d.vocab.length) markStep(n, "write");
    }
    $$("textarea", panel).forEach((t) => t.addEventListener("input", () => { s.write[t.dataset.k] = t.value; save(); count(); }));
    $$("[data-sample]", panel).forEach((b) => b.onclick = () => { const p = $("#sm-" + b.dataset.sample, panel); p.hidden = !p.hidden; b.textContent = p.hidden ? "Xem câu mẫu" : "Ẩn câu mẫu"; });
    count();
  }

  /* ---- Night 1: fill in blanks ---- */
  function judgeFill(item, value) {
    const v = norm(value);
    if (!v) return "empty";
    const keys = [item.key, ...(item.alt || [])].map(norm);
    if (keys.includes(v)) return "ok";
    if (stem(v) === stem(item.key)) return "near";
    return "bad";
  }
  function stepFill(n, d, s, panel) {
    panel.innerHTML = `
      <div class="panel-head"><div><h2>Bài tập 1: Điền từ vào chỗ trống</h2><p class="muted">Dùng ${d.vocab.length} từ đã học, chia đúng dạng (thì, số nhiều…) cho hợp câu.</p></div></div>
      <div class="bank" aria-label="Từ gợi ý">${d.vocab.map((v) => `<span class="chip">${esc(primary(v.word).toLowerCase())}</span>`).join("")}</div>
      <ol class="qlist">${d.fill.map((it, k) => {
        const parts = it.text.split("___");
        return `<li class="q"><div class="sentence">${parts.map((p, j) => esc(p) + (j < parts.length - 1 ? `<input class="blank" enterkeyhint="next" data-k="${k}" aria-label="Chỗ trống câu ${k + 1}" autocapitalize="none" spellcheck="false" value="${esc(s.fill[k] || "")}">` : "")).join("")}</div>
          <div class="feedback" id="ff-${k}"></div></li>`;
      }).join("")}</ol>
      <div class="row actionbar"><button class="btn" id="check">Nộp bài và xem đáp án</button><button class="btn ghost" id="clear">Làm lại</button></div>
      <div id="fres"></div>
      <div class="next-step">${nextStepLink(n, "fill")}</div>`;
    $$(".blank", panel).forEach((inp) => {
      inp.addEventListener("input", () => { s.fill[inp.dataset.k] = inp.value; inp.classList.remove("ok", "bad", "near"); save(); });
      inp.addEventListener("keydown", (e) => {
        if (e.key === "Enter") { e.preventDefault(); const all = $$(".blank", panel); const nx = all[all.indexOf(inp) + 1]; if (nx) nx.focus(); else $("#check", panel).click(); }
      });
    });
    function check() {
      let ok = 0;
      d.fill.forEach((it, k) => {
        const inp = $(`.blank[data-k="${k}"]`, panel);
        const fb = $("#ff-" + k, panel);
        const r = judgeFill(it, inp.value);
        inp.classList.remove("ok", "bad", "near");
        if (r === "ok") { inp.classList.add("ok"); fb.className = "feedback ok"; fb.textContent = "Đúng"; ok++; }
        else if (r === "near") { inp.classList.add("near"); fb.className = "feedback near"; fb.innerHTML = `Đúng từ nhưng sai dạng. Đáp án: <span class="answer-line">${esc(it.key)}</span>`; }
        else { inp.classList.add("bad"); fb.className = "feedback bad"; fb.innerHTML = `${r === "empty" ? "Chưa điền. " : ""}Đáp án: <span class="answer-line">${esc(it.key)}</span>`; }
        const vi = vocabIndexFor(n, it.key);
        if (vi >= 0) recordMistake(n, vi, r !== "ok");
      });
      s.fillScore = ok;
      markStep(n, "fill");
      save();
      $("#fres", panel).innerHTML = `<div class="result ${ok === d.fill.length ? "good" : ""}"><span class="score">${ok}/${d.fill.length}</span><span>${ok === d.fill.length ? "Tuyệt vời, đúng hết!" : "Câu vàng là đúng từ nhưng sai dạng; câu đỏ cần xem lại nghĩa của từ."}</span></div>`;
    }
    $("#check", panel).onclick = check;
    $("#clear", panel).onclick = () => { s.fill = {}; save(); stepFill(n, d, s, panel); };
  }

  /* ---- Night 2: multiple choice ---- */
  function stepMcq(n, d, s, panel) {
    panel.innerHTML = `
      <div class="panel-head"><div><h2>Bài tập 2: Trắc nghiệm chọn từ đúng</h2><p class="muted">Chọn một đáp án cho mỗi câu. Đáp án hiện ngay sau khi chọn.</p></div><span class="muted small" id="mprog"></span></div>
      <ol class="qlist">${d.mcq.map((q, k) => `
        <li class="q"><div class="sentence">${esc(q.q).replace(/___/g, '<span class="blank" style="display:inline-block;min-width:7ch" aria-label="chỗ trống">&nbsp;</span>')}</div>
          <div class="options" role="group" aria-label="Đáp án câu ${k + 1}">${q.options.map((o, j) => `
            <button type="button" class="opt" data-k="${k}" data-j="${j}"><span class="letter">${"ABCD"[j]}</span>${esc(o)}</button>`).join("")}</div></li>`).join("")}</ol>
      <div id="mres"></div>
      <div class="row" style="margin-top:18px"><button class="btn ghost" id="clear">Làm lại</button></div>
      <div class="next-step">${nextStepLink(n, "mcq")}</div>`;
    function paint(k) {
      const q = d.mcq[k];
      const pick = s.mcq[k];
      $$(`.opt[data-k="${k}"]`, panel).forEach((b) => {
        const j = +b.dataset.j;
        b.disabled = pick !== undefined;
        b.classList.toggle("correct", pick !== undefined && j === q.answer);
        b.classList.toggle("wrong", pick !== undefined && j === pick && pick !== q.answer);
      });
      if (pick !== undefined) {
        const blanks = $$(`.q:nth-child(${k + 1}) .sentence .blank`, panel);
        blanks.forEach((bl) => { bl.textContent = q.options[q.answer]; bl.classList.add(pick === q.answer ? "ok" : "bad"); });
      }
    }
    function summary() {
      const answered = Object.keys(s.mcq).length;
      const ok = d.mcq.filter((q, k) => s.mcq[k] === q.answer).length;
      $("#mprog", panel).textContent = `${answered}/${d.mcq.length} câu`;
      if (answered === d.mcq.length) {
        markStep(n, "mcq");
        $("#mres", panel).innerHTML = `<div class="result ${ok === d.mcq.length ? "good" : ""}"><span class="score">${ok}/${d.mcq.length}</span><span>${ok === d.mcq.length ? "Chính xác hết!" : "Xem lại những câu tô đỏ."}</span></div>`;
      } else $("#mres", panel).innerHTML = "";
    }
    $$(".opt", panel).forEach((b) => b.onclick = () => {
      const k = +b.dataset.k, j = +b.dataset.j;
      if (s.mcq[k] !== undefined) return;
      s.mcq[k] = j;
      const q = d.mcq[k];
      const vi = vocabIndexFor(n, q.options[q.answer]);
      if (vi >= 0) recordMistake(n, vi, j !== q.answer);
      save(); paint(k); summary();
    });
    d.mcq.forEach((_, k) => paint(k));
    summary();
    $("#clear", panel).onclick = () => { s.mcq = {}; save(); stepMcq(n, d, s, panel); };
  }

  /* ---- Night 3: copy each word 3 times ---- */
  function stepCopy(n, d, s, panel) {
    panel.innerHTML = `
      <div class="panel-head"><div><h2>Bài tập 3: Chép lại ${d.vocab.length} từ, mỗi từ 3 lần</h2><p class="muted">Vừa gõ vừa đọc thầm nghĩa. Ô chuyển xanh khi gõ đúng.</p></div><span class="muted small" id="cprog"></span></div>
      <div class="copy-list">${d.vocab.map((v, k) => `
        <div class="copy-row"><div class="lbl"><b>${esc(primary(v.word))}</b><span>${esc(v.meaning)}</span></div>
          ${[0, 1, 2].map((r) => `<input data-k="${k}" data-r="${r}" aria-label="${esc(primary(v.word))}, lần ${r + 1}" autocapitalize="none" spellcheck="false" autocomplete="off" value="${esc((s.copy[k] || [])[r] || "")}">`).join("")}
        </div>`).join("")}</div>
      <div class="next-step">${nextStepLink(n, "copy")}</div>`;
    function paint() {
      let good = 0;
      $$("input", panel).forEach((inp) => {
        const ok = norm(inp.value) === norm(primary(d.vocab[inp.dataset.k].word));
        inp.classList.toggle("ok", ok);
        if (ok) good++;
      });
      const total = d.vocab.length * 3;
      $("#cprog", panel).textContent = `${good}/${total} ô`;
      if (good === total) markStep(n, "copy");
    }
    $$("input", panel).forEach((inp) => inp.addEventListener("input", () => {
      const k = inp.dataset.k;
      s.copy[k] = s.copy[k] || ["", "", ""];
      s.copy[k][inp.dataset.r] = inp.value;
      save(); paint();
      if (norm(inp.value) === norm(primary(d.vocab[k].word))) {
        const all = $$("input", panel); const nx = all[all.indexOf(inp) + 1];
        if (nx && !nx.value) nx.focus();
      }
    }));
    paint();
  }

  /* ================= REVIEW ================= */
  let reviewSel = null;
  function renderReview() {
    const doneDays = DATA.filter((d) => (peekDay(d.day) || {}).done).map((d) => d.day);
    const startedDays = DATA.filter((d) => stepsDone(d.day) > 0 || (peekDay(d.day) || {}).done).map((d) => d.day);
    if (!reviewSel) reviewSel = new Set(doneDays.length ? doneDays : startedDays.length ? startedDays : [1]);
    const mistakeCount = Object.keys(mem.mistakes).length;
    main.innerHTML = `
      <div class="home-head"><h1>Ôn tập tổng hợp</h1>
        <p class="muted">20 câu ngẫu nhiên trộn bốn dạng: chọn nghĩa, chọn từ, nghe chọn từ và gõ từ. Câu sai được ghi lại để ôn tiếp.</p></div>
      <div class="scope">
        <div class="row">
          <button class="btn ghost small" data-pick="done">Các ngày đã xong (${doneDays.length})</button>
          <button class="btn ghost small" data-pick="all">Cả 24 ngày</button>
          <button class="btn ghost small" data-pick="none">Bỏ chọn</button>
        </div>
        <div class="daychips" role="group" aria-label="Chọn ngày để ôn">
          ${DATA.map((d) => `<button class="daychip" data-day="${d.day}" aria-pressed="${reviewSel.has(d.day)}">${d.day}</button>`).join("")}
        </div>
        <div class="row">
          <button class="btn marker" id="start">Bắt đầu ôn các ngày đã chọn</button>
          <button class="btn ghost" id="start-mis" ${mistakeCount ? "" : "disabled"}>Ôn ${mistakeCount} từ hay sai</button>
        </div>
      </div>
      <section id="quiz"></section>`;
    $$(".daychip").forEach((b) => b.onclick = () => {
      const dn = +b.dataset.day;
      if (reviewSel.has(dn)) reviewSel.delete(dn); else reviewSel.add(dn);
      b.setAttribute("aria-pressed", reviewSel.has(dn));
    });
    $$("[data-pick]").forEach((b) => b.onclick = () => {
      const p = b.dataset.pick;
      reviewSel = new Set(p === "all" ? DATA.map((d) => d.day) : p === "done" ? doneDays : []);
      $$(".daychip").forEach((c) => c.setAttribute("aria-pressed", reviewSel.has(+c.dataset.day)));
    });
    $("#start").onclick = () => {
      const pool = [];
      [...reviewSel].sort((a, b) => a - b).forEach((dn) => DATA[dn - 1].vocab.forEach((v, k) => pool.push({ day: dn, k, v })));
      if (pool.length < 4) { toast("Hãy chọn ít nhất một ngày để ôn."); return; }
      startQuiz(pool);
    };
    $("#start-mis").onclick = () => {
      const pool = Object.keys(mem.mistakes).map((key) => { const [dn, k] = key.split(":").map(Number); return { day: dn, k, v: DATA[dn - 1].vocab[k] }; }).filter((x) => x.v);
      startQuiz(pool);
    };
  }

  function startQuiz(pool) {
    const all = DATA.flatMap((d) => d.vocab.map((v, k) => ({ day: d.day, k, v })));
    const picks = shuffle(pool).slice(0, Math.min(20, pool.length));
    while (picks.length < Math.min(20, pool.length * 2) && picks.length < 20) picks.push(pool[Math.floor(Math.random() * pool.length)]);
    const kinds = canSpeak ? ["meaning", "word", "listen", "type"] : ["meaning", "word", "type"];
    const qs = picks.map((p, i) => ({ ...p, kind: kinds[i % kinds.length] }));
    const box = $("#quiz");
    let idx = 0, score = 0;
    const missed = [];
    function distractors(item, field) {
      const target = norm(item.v[field]);
      const others = shuffle(all.filter((x) => norm(x.v[field]) !== target && norm(x.v.meaning) !== norm(item.v.meaning)));
      const near = others.filter((x) => Math.abs(x.day - item.day) <= 1);
      const uniq = [];
      for (const x of near.concat(others)) {
        if (!uniq.some((u) => norm(u.v[field]) === norm(x.v[field]))) uniq.push(x);
        if (uniq.length === 3) break;
      }
      return uniq;
    }
    function render() {
      if (idx >= qs.length) return finish();
      const q = qs[idx];
      const pct = Math.round((idx / qs.length) * 100);
      let prompt = "", body = "";
      if (q.kind === "meaning") {
        prompt = `<span class="kind">Chọn nghĩa đúng</span><div class="big"><span class="hl">${esc(q.v.word)}</span></div>${soundBtn(primary(q.v.word))}`;
        const opts = shuffle([q, ...distractors(q, "meaning")]);
        body = `<div class="options">${opts.map((o, j) => `<button class="opt" data-ok="${o === q}"><span class="letter">${"ABCD"[j]}</span>${esc(o.v.meaning)}</button>`).join("")}</div>`;
      } else if (q.kind === "word" || q.kind === "listen") {
        prompt = q.kind === "word"
          ? `<span class="kind">Từ tiếng Anh nào có nghĩa là</span><div class="big vi">${esc(q.v.meaning)}</div>`
          : `<span class="kind">Nghe và chọn từ đúng</span><button class="btn marker" data-say="${esc(primary(q.v.word))}">${ICON_SOUND.replace('aria-hidden="true"', 'aria-hidden="true" width="20" height="20"')} Nghe lại</button>`;
        const opts = shuffle([q, ...distractors(q, "word")]);
        body = `<div class="options">${opts.map((o, j) => `<button class="opt" data-ok="${o === q}"><span class="letter">${"ABCD"[j]}</span>${esc(primary(o.v.word))}</button>`).join("")}</div>`;
      } else {
        prompt = `<span class="kind">Gõ từ tiếng Anh có nghĩa là</span><div class="big vi">${esc(q.v.meaning)}</div>`;
        body = `<form class="typing" id="typing"><input id="typed" autocomplete="off" autocapitalize="none" spellcheck="false" aria-label="Từ tiếng Anh"><button class="btn">Trả lời</button></form>`;
      }
      box.innerHTML = `<div class="panel quiz">
        <div class="quiz-top"><span>Câu ${idx + 1}/${qs.length}</span><span>Đúng ${score}</span></div>
        <div class="bar"><i style="width:${pct}%"></i></div>
        <div class="prompt">${prompt}</div>${body}
        <div class="qfeedback" id="qf" aria-live="polite"></div>
        <div class="row" style="justify-content:flex-end"><button class="btn" id="qnext" hidden>Câu tiếp</button></div></div>`;
      box.scrollIntoView({ behavior: "smooth", block: "start" });
      if (q.kind === "listen") setTimeout(() => speak(primary(q.v.word)), 250);
      const done = (ok, chosenEl) => {
        const fb = $("#qf", box);
        fb.className = "qfeedback " + (ok ? "ok" : "bad");
        fb.textContent = ok ? "Chính xác!" : `Chưa đúng. ${q.v.word}: ${q.v.meaning}`;
        if (ok) score++; else missed.push(q);
        recordMistake(q.day, q.k, !ok); save();
        const nx = $("#qnext", box); nx.hidden = false; nx.focus();
        nx.onclick = () => { idx++; render(); };
        if (chosenEl) chosenEl.classList.add(ok ? "correct" : "wrong");
      };
      $$(".opt", box).forEach((b) => b.onclick = () => {
        $$(".opt", box).forEach((x) => { x.disabled = true; if (x.dataset.ok === "true") x.classList.add("correct"); });
        done(b.dataset.ok === "true", b);
        if (q.kind !== "meaning") speak(primary(q.v.word));
      });
      const form = $("#typing", box);
      if (form) {
        const inp = $("#typed", box); inp.focus();
        form.onsubmit = (e) => {
          e.preventDefault();
          if (!$("#qnext", box).hidden) { $("#qnext", box).click(); return; }
          const ok = variants(q.v.word).includes(norm(inp.value));
          inp.classList.add(ok ? "ok" : "bad"); inp.disabled = true;
          $("button", form).disabled = true;
          done(ok); speak(primary(q.v.word));
        };
      }
    }
    function finish() {
      box.innerHTML = `<div class="panel quiz">
        <div class="result ${score === qs.length ? "good" : ""}"><span class="score">${score}/${qs.length}</span><span>${score === qs.length ? "Tuyệt vời, không sai câu nào!" : "Những từ dưới đây đã được thêm vào danh sách từ hay sai."}</span></div>
        ${missed.length ? `<ul class="missed">${missed.map((m) => `<li>${soundBtn(primary(m.v.word))}<b>${esc(m.v.word)}</b><span class="muted">${esc(m.v.meaning)}</span><a class="small" style="margin-left:auto" href="#/day/${m.day}">Ngày ${m.day}</a></li>`).join("")}</ul>` : ""}
        <div class="row"><button class="btn marker" id="again">Ôn lượt mới</button></div></div>`;
      $("#again", box).onclick = () => startQuiz(pool);
      const mis = $("#start-mis");
      if (mis) { const c = Object.keys(mem.mistakes).length; mis.disabled = !c; mis.textContent = `Ôn ${c} từ hay sai`; }
    }
    render();
  }

  /* ================= ACCOUNT ================= */
  const PW_SYMBOLS = "^$*.[]{}()?\"!@#%&/\\,><':;|_~`=+-";
  const PW_RULES = [
    { id: "len", text: "Ít nhất 8 ký tự", test: (p) => p.length >= 8 },
    { id: "lower", text: "Có chữ thường (a–z)", test: (p) => /[a-z]/.test(p) },
    { id: "upper", text: "Có chữ hoa (A–Z)", test: (p) => /[A-Z]/.test(p) },
    { id: "sym", text: "Có ký tự đặc biệt, ví dụ ! @ # $ % & *", test: (p) => [...p].some((c) => PW_SYMBOLS.includes(c)) },
  ];
  const pwOk = (p) => PW_RULES.every((r) => r.test(p));
  const USERNAME_RE = /^[a-z0-9._]{3,20}$/;
  function cleanUsername(v) { return String(v || "").trim().toLowerCase(); }
  function authMessage(e) {
    const code = (e && e.code) || "";
    const map = {
      "auth/invalid-credential": "Sai tên đăng nhập hoặc mật khẩu.",
      "auth/invalid-login-credentials": "Sai tên đăng nhập hoặc mật khẩu.",
      "auth/wrong-password": "Sai mật khẩu.",
      "auth/user-not-found": "Không có tài khoản với tên đăng nhập này.",
      "auth/email-already-in-use": "Tên đăng nhập này đã có người dùng. Hãy chọn tên khác.",
      "auth/invalid-email": "Tên đăng nhập không hợp lệ.",
      "auth/weak-password": "Mật khẩu chưa đủ mạnh.",
      "auth/password-does-not-meet-requirements": "Mật khẩu chưa đáp ứng yêu cầu: ít nhất 8 ký tự, có chữ thường, chữ hoa và ký tự đặc biệt.",
      "auth/too-many-requests": "Thử sai quá nhiều lần. Đợi vài phút rồi thử lại.",
      "auth/network-request-failed": "Không kết nối được mạng. Kiểm tra Internet rồi thử lại.",
      "auth/operation-not-allowed": "Firebase chưa bật đăng nhập bằng Email/Password.",
      "auth/requires-recent-login": "Phiên đăng nhập đã cũ. Đăng xuất rồi đăng nhập lại để đổi mật khẩu.",
    };
    return map[code] || "Có lỗi xảy ra" + (code ? ` (${code})` : "") + ". Thử lại sau.";
  }
  const EYE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>';
  function pwField(id, label, autocomplete) {
    return `<div class="field"><label for="${id}">${label}</label>
      <div class="pw-wrap"><input id="${id}" type="password" autocomplete="${autocomplete}" required>
      <button type="button" class="icon-btn pw-toggle" data-for="${id}" aria-label="Hiện mật khẩu" aria-pressed="false">${EYE}</button></div></div>`;
  }
  function rulesList(id) {
    return `<ul class="pw-rules" id="${id}" aria-live="polite">${PW_RULES.map((r) => `<li data-rule="${r.id}">${r.text}</li>`).join("")}</ul>`;
  }
  function bindRules(input, listId) {
    const paint = () => PW_RULES.forEach((r) => {
      const li = $(`#${listId} [data-rule="${r.id}"]`);
      if (li) li.classList.toggle("met", r.test(input.value));
    });
    input.addEventListener("input", paint);
    paint();
  }
  function bindToggles(root) {
    $$(".pw-toggle", root).forEach((b) => b.onclick = () => {
      const inp = document.getElementById(b.dataset.for);
      const show = inp.type === "password";
      inp.type = show ? "text" : "password";
      b.setAttribute("aria-pressed", show);
      b.setAttribute("aria-label", show ? "Ẩn mật khẩu" : "Hiện mật khẩu");
    });
  }

  function refreshAccountChip() {
    const chip = $(".acct");
    if (!chip) return;
    const label = $(".acct-name", chip);
    if (user) {
      label.textContent = user.username;
      chip.setAttribute("aria-label", "Tài khoản " + user.username);
    } else {
      label.textContent = "Đăng nhập";
      chip.setAttribute("aria-label", "Đăng nhập hoặc tạo tài khoản");
    }
    chip.classList.toggle("signed-in", !!user);
    setSync(syncState);
  }

  function renderAccount(mode) {
    const cloud = window.Cloud;
    if (!cloud) {
      main.innerHTML = `<div class="account"><h1>Tài khoản</h1><p class="muted">Đang kết nối…</p></div>`;
      return;
    }
    if (!cloud.configured) {
      main.innerHTML = `<div class="account"><h1>Tài khoản</h1>
        <div class="panel"><h2>Chưa dùng được đăng nhập</h2>
        <p class="muted">Trang chưa được kết nối với máy chủ lưu tài khoản${cloud.error ? " (lỗi kết nối Firebase)" : ""}. Bạn vẫn học bình thường được, tiến độ lưu trên trình duyệt này.</p>
        <div class="row" style="margin-top:16px"><a class="btn" href="#/">Về lộ trình</a></div></div></div>`;
      return;
    }
    if (user) return renderSignedIn();
    const guest = readLocal(GUEST_KEY);
    const guestHas = hasProgress(guest);
    const guestDays = Object.values(guest.days).filter((d) => d && d.done).length;
    const isUp = mode === "signup";
    main.innerHTML = `<div class="account">
      <h1>${isUp ? "Tạo tài khoản" : "Đăng nhập"}</h1>
      <p class="muted">${isUp ? "Tài khoản giúp lưu tiến độ học và học tiếp trên điện thoại hay máy tính khác." : "Đăng nhập để học tiếp đúng chỗ bạn đã dừng, trên bất kỳ máy nào."}</p>
      <div class="tabs" role="tablist">
        <a role="tab" href="#/account" aria-selected="${!isUp}">Đăng nhập</a>
        <a role="tab" href="#/account/signup" aria-selected="${isUp}">Tạo tài khoản</a>
      </div>
      <form class="panel auth-form" id="auth" novalidate>
        <div class="field"><label for="username">Tên đăng nhập</label>
          <input id="username" autocomplete="username" autocapitalize="none" spellcheck="false" required maxlength="20" placeholder="vd: moon2026">
          ${isUp ? '<span class="hint">3–20 ký tự: chữ thường không dấu, số, dấu chấm hoặc gạch dưới.</span>' : ""}</div>
        ${pwField("password", "Mật khẩu", isUp ? "new-password" : "current-password")}
        ${isUp ? rulesList("rules") + pwField("password2", "Nhập lại mật khẩu", "new-password") : ""}
        ${guestHas ? `<label class="check"><input type="checkbox" id="migrate" checked> Chuyển tiến độ đang có trên máy này (${guestDays} ngày đã xong) vào tài khoản nếu tài khoản chưa có tiến độ</label>` : ""}
        ${isUp ? '<p class="hint">Trang không dùng email nên không thể tự lấy lại mật khẩu. Hãy ghi nhớ hoặc lưu mật khẩu ở nơi an toàn.</p>' : ""}
        <p class="form-error" id="err" role="alert"></p>
        <button class="btn marker" id="submit">${isUp ? "Tạo tài khoản" : "Đăng nhập"}</button>
      </form></div>`;
    bindToggles(main);
    if (isUp) bindRules($("#password"), "rules");
    $("#username").focus();
    $("#auth").onsubmit = async (e) => {
      e.preventDefault();
      const err = $("#err");
      err.textContent = "";
      const name = cleanUsername($("#username").value);
      const pw = $("#password").value;
      if (!USERNAME_RE.test(name)) { err.textContent = "Tên đăng nhập cần 3–20 ký tự: chữ thường không dấu, số, dấu chấm hoặc gạch dưới."; $("#username").focus(); return; }
      if (isUp) {
        if (!pwOk(pw)) { err.textContent = "Mật khẩu chưa đủ yêu cầu ở danh sách phía trên."; $("#password").focus(); return; }
        if (pw !== $("#password2").value) { err.textContent = "Hai lần nhập mật khẩu chưa giống nhau."; $("#password2").focus(); return; }
      } else if (!pw) { err.textContent = "Nhập mật khẩu."; $("#password").focus(); return; }
      const btn = $("#submit");
      btn.disabled = true;
      btn.textContent = isUp ? "Đang tạo tài khoản…" : "Đang đăng nhập…";
      wantMigrate = !!($("#migrate") && $("#migrate").checked);
      try {
        await (isUp ? cloud.signUp(name, pw) : cloud.signIn(name, pw));
        toast(isUp ? "Đã tạo tài khoản " + name + "." : "Chào mừng " + name + " quay lại!");
        location.hash = "#/";
      } catch (ex) {
        wantMigrate = false;
        err.textContent = authMessage(ex);
        btn.disabled = false;
        btn.textContent = isUp ? "Tạo tài khoản" : "Đăng nhập";
      }
    };
  }

  function renderSignedIn() {
    const done = DATA.filter((d) => (peekDay(d.day) || {}).done).length;
    main.innerHTML = `<div class="account">
      <h1>Tài khoản ${esc(user.username)}</h1>
      <p class="muted"><span class="acct-dot inline" data-state="${syncState}"></span> <span id="sync-label">${SYNC_TEXT[syncState] || ""}</span></p>
      <p class="muted">${done}/24 ngày đã hoàn thành.</p>
      <form class="panel auth-form" id="pwform" novalidate>
        <h2>Đổi mật khẩu</h2>
        ${pwField("cur", "Mật khẩu hiện tại", "current-password")}
        ${pwField("new1", "Mật khẩu mới", "new-password")}
        ${rulesList("rules")}
        ${pwField("new2", "Nhập lại mật khẩu mới", "new-password")}
        <p class="form-error" id="err" role="alert"></p>
        <button class="btn" id="pwsubmit">Đổi mật khẩu</button>
      </form>
      <div class="row"><button class="btn ghost" id="logout">Đăng xuất</button></div>
    </div>`;
    bindToggles(main);
    bindRules($("#new1"), "rules");
    $("#pwform").onsubmit = async (e) => {
      e.preventDefault();
      const err = $("#err");
      err.textContent = "";
      const cur = $("#cur").value, n1 = $("#new1").value;
      if (!cur) { err.textContent = "Nhập mật khẩu hiện tại."; return; }
      if (!pwOk(n1)) { err.textContent = "Mật khẩu mới chưa đủ yêu cầu ở danh sách phía trên."; return; }
      if (n1 !== $("#new2").value) { err.textContent = "Hai lần nhập mật khẩu mới chưa giống nhau."; return; }
      const b = $("#pwsubmit"); b.disabled = true;
      try {
        await window.Cloud.changePassword(cur, n1);
        toast("Đã đổi mật khẩu.");
        $("#pwform").reset(); bindRules($("#new1"), "rules");
      } catch (ex) {
        const c = ex && ex.code;
        err.textContent = c === "auth/invalid-credential" || c === "auth/wrong-password" || c === "auth/invalid-login-credentials" ? "Mật khẩu hiện tại không đúng." : authMessage(ex);
      }
      b.disabled = false;
    };
    $("#logout").onclick = async () => {
      const b = $("#logout"); b.disabled = true; b.textContent = "Đang lưu và đăng xuất…";
      try { if (dirty) await push(); } catch (e) { /* ignore */ }
      try { await window.Cloud.signOut(); } catch (e) { toast(authMessage(e)); b.disabled = false; b.textContent = "Đăng xuất"; return; }
      toast("Đã đăng xuất.");
      location.hash = "#/";
    };
  }

  /* ================= NOTES ================= */
  function renderNotes() {
    main.innerHTML = `<article class="notes">
      <h1>Ghi chú</h1>
      <p>Nội dung lấy từ tài liệu “Tổng hợp 300 từ vựng TOEIC cho trình độ mất gốc”: 24 ngày, 300 từ, ${DATA.reduce((s, d) => s + d.fill.length, 0)} câu điền từ và ${DATA.reduce((s, d) => s + d.mcq.length, 0)} câu trắc nghiệm, giữ nguyên câu và đáp án gốc.</p>
      <h2>Những chỗ đã sửa so với tài liệu gốc</h2>
      <ul>
        <li>Ngày 5, trắc nghiệm câu 6 (“He is an ___ worker”): đáp án gốc ghi C (committed), sửa thành A (efficient).</li>
        <li>Ngày 5, điền từ câu 1 (“My grandfather ___ a shoe business”): đáp án gốc ghi “run”, sửa thành “ran” cho đúng thì quá khứ.</li>
        <li>Ngày 23, điền từ câu 14: đáp án “handle” sửa thành “handled”. Ngày 13 câu 3 và ngày 15 câu 10 chấp nhận cả hai dạng (related/relates, determined/determine).</li>
        <li>Sửa lỗi chính tả trong đáp án: submiited → submitted, appreared → appeared, refered → referred, skycraper → skyscraper.</li>
        <li>Phiên âm của “learn” trong tài liệu ghi /liːv/ (là phiên âm của “leave”), đã sửa thành /lɜːn/. Bổ sung phiên âm thiếu của “highway”, “skyscraper”, “pile”.</li>
        <li>Ngày 6: các câu điền từ bị mất chỗ trống trong tài liệu, đã thêm lại chỗ trống đúng vị trí đáp án.</li>
        <li>Ngày 20: “The potato are…”, “The kid are…” sửa thành “The potatoes are…”, “The kids are…”.</li>
      </ul>
      <h2>Cách chấm</h2>
      <ul>
        <li>Không phân biệt chữ hoa, chữ thường và dấu chấm cuối câu.</li>
        <li>Điền từ: nếu gõ đúng từ nhưng sai dạng (vd. “promise” thay vì “promised”), ô chuyển màu vàng và không tính điểm.</li>
        <li>Phát âm dùng giọng đọc có sẵn của trình duyệt/điện thoại, chất lượng tuỳ thiết bị.</li>
      </ul>
    </article>`;
  }

  function measureTopbar() {
    const tb = document.querySelector(".topbar");
    if (tb) document.documentElement.style.setProperty("--topbar-h", tb.offsetHeight + "px");
  }
  window.addEventListener("resize", measureTopbar);
  measureTopbar();
  refreshAccountChip();
  route();
})();
