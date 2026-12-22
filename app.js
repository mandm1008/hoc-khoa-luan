{
const $ = id => document.getElementById(id), DAY = 864e5, now = () => Date.now();
const esc = t => String(t).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const mix = a => { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const byId = new Map(CARDS.map(c => [c.id, c]));
const VIEWS = ["the-lat", "hoc", "ghep-cap", "thi-thu", "so-do"];

// ===== Dữ liệu người học =====
// S: tiến độ, lưu lâu dài. c[id] = [mức 0–6, hạn ôn, lần học cuối, số lần sai]
// U: màn hình đang mở, chỉ lưu trên trình duyệt này.
let S = { c: {}, exam: { d: "", t: 0 }, reset: 0, best: {} };
let U = { view: "", topic: 0, core: false, ses: null, test: null, match: null, set: Object.keys(PAIRS)[0], sel: "ATT", hide: false, mute: false };
const KS = "hoc-kl-v2", KU = "hoc-kl-u";
const read = k => { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } };
const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} };

function merge(d) {
  if (!d || typeof d !== "object") return;
  S.reset = Math.max(S.reset, +d.reset || 0);
  for (const [id, r] of Object.entries(d.c || {}))
    if (byId.has(id) && Array.isArray(r) && r.length === 4 && r.every(Number.isFinite) && r[2] > (S.c[id]?.[2] || 0)) S.c[id] = [...r];
  for (const id in S.c) if (S.c[id][2] <= S.reset) delete S.c[id];
  if (d.exam && d.exam.t > S.exam.t && /^(\d{4}-\d\d-\d\d)?$/.test(d.exam.d)) S.exam = { d: d.exam.d, t: d.exam.t };
  for (const [k, v] of Object.entries(d.best || {})) if (PAIRS[k] && v > 0) S.best[k] = Math.min(v, S.best[k] || Infinity);
}
const save = () => { write(KS, S); write(KU, U); push(); };

// Đồng bộ theo tài khoản: mỗi người một tài liệu riêng, bản học sau cùng của từng thẻ được giữ.
let ref = null, remote = null, live = false, busy = false, timer = 0, sync = "Tiến độ đang lưu trên trình duyệt này.";
const say = t => { sync = t; if ($("sync")) $("sync").textContent = t; };
const ahead = () => !remote || S.reset > (remote.reset || 0) || S.exam.t > (remote.exam?.t || 0) || Object.keys(S.c).some(id => S.c[id][2] > (remote.c?.[id]?.[2] || 0)) || Object.keys(S.best).some(k => S.best[k] < (remote.best?.[k] || Infinity));
const blank = () => !Object.keys(S.c).length && !S.exam.t && !S.reset && !Object.keys(S.best).length;
function push(wait = 1500) { if (!live) return; clearTimeout(timer); timer = setTimeout(flush, wait); }
async function flush() {
  if (!live || busy || blank() || !ahead()) return;
  busy = true;
  const body = JSON.parse(JSON.stringify(S));
  let again = 0;
  try { await ref.set(body); remote = body; say("Đã lưu theo tài khoản Claude của bạn."); }
  catch (e) {
    if (e?.code === "unavailable" || e?.code === "resource_exhausted") { again = 15000; say("Chưa lưu được lên tài khoản, sẽ thử lại. Tiến độ vẫn có trên trình duyệt này."); }
    else { live = false; say("Tiến độ chỉ lưu trên trình duyệt này, vì tài khoản của bạn không ghi được vào trang."); }
  }
  busy = false;
  if (live && ahead()) push(again || 1500);
}
async function connect() {
  const cl = window.claude;
  if (!cl?.use) return;
  try {
    const [user, db] = await Promise.all([cl.use("user"), cl.use("db")]);
    const id = user && db && await user.id();
    if (!id) return;
    ref = db.doc("data/users/" + id + "/progress");
    const late = setTimeout(() => say("Chưa kết nối được tài khoản. Tiến độ đang lưu trên trình duyệt này."), 10000);
    ref.onSnapshot(s => {
      if (s.exists) merge(s.data());
      if (!s.metadata.fromCache) {
        clearTimeout(late); live = true;
        if (!s.metadata.hasPendingWrites) remote = s.exists ? s.data() : null;
        say("Tiến độ được lưu theo tài khoản Claude của bạn."); push();
      }
      write(KS, S);
      if (!U.view && document.activeElement?.id !== "exam") render();
    }, () => { clearTimeout(late); live = false; say("Mất kết nối tài khoản. Tiến độ đang lưu trên trình duyệt này."); });
  } catch (e) { say("Tiến độ đang lưu trên trình duyệt này."); }
}

// ===== Lịch ôn =====
const GAP = [.007, 1, 2, 4, 7, 14, 30]; // số ngày chờ theo mức nhớ
const lvl = id => S.c[id]?.[0] ?? -1;
const daysLeft = () => { if (!S.exam.d) return null; const [y, m, d] = S.exam.d.split("-").map(Number), t = new Date(); return Math.round((new Date(y, m - 1, d) - new Date(t.getFullYear(), t.getMonth(), t.getDate())) / DAY); };
function plan(id, g) { // g: 0 quên, 1 khó, 2 nhớ, 3 dễ
  const old = Math.max(0, lvl(id)), l = g === 0 ? 0 : g === 1 ? Math.max(1, old) : Math.min(6, old + g - 1);
  let gap = GAP[l] * (g === 1 ? .5 : 1);
  const left = daysLeft();
  if (left !== null && left >= 0) gap = Math.min(gap, Math.max(.25, left / 2)); // luôn kịp ôn lại trước ngày bảo vệ
  return [l, gap];
}
function grade(id, g) { const [l, gap] = plan(id, g), t = now(); S.c[id] = [l, t + gap * DAY, t, (S.c[id]?.[3] || 0) + (g === 0)]; save(); }
const wait = g => g < .04 ? "10 phút" : g < 1 ? Math.round(g * 24) + " giờ" : Math.round(g) + " ngày";
const scope = () => CARDS.filter(c => (!U.topic || c.t === U.topic) && (!U.core || c.c));
const isDue = c => S.c[c.id] && S.c[c.id][1] <= now();
function pick(n) {
  const all = scope(), due = all.filter(isDue).sort((a, b) => S.c[a.id][1] - S.c[b.id][1]);
  const fresh = all.filter(c => !S.c[c.id]).sort((a, b) => b.c - a.c), rest = all.filter(c => S.c[c.id] && !isDue(c)).sort((a, b) => S.c[a.id][1] - S.c[b.id][1]);
  return [...due, ...fresh, ...rest].slice(0, n).map(c => c.id);
}
const mastery = cs => cs.length ? cs.reduce((s, c) => s + Math.min(3, Math.max(0, lvl(c.id))) / 3, 0) / cs.length : 0;
const pct = x => Math.round(x * 100) + "%";

// ===== Âm thanh =====
// Mỗi nốt: [tần số Hz, bắt đầu (giây), độ dài (giây), dạng sóng, âm lượng]. Tạo bằng Web Audio, không cần tệp.
const SFX = {
  tap: [[520, 0, .07, "sine", .25]],
  flip: [[330, 0, .08, "triangle", .25], [495, .05, .1, "triangle", .25]],
  right: [[660, 0, .13, "sine", .4], [880, .09, .26, "sine", .4]],
  wrong: [[311, 0, .16, "triangle", .35], [233, .13, .28, "triangle", .35]],
  done: [[523, 0, .2, "sine", .35], [659, .11, .2, "sine", .35], [784, .22, .2, "sine", .35], [1047, .33, .6, "sine", .4]],
};
const RISE = [0, 2, 4, 7, 9, 12]; // số nửa cung cao thêm khi đúng liên tiếp
// Khuếch đại rồi ép đỉnh dưới 0,9: tiếng to đều, nhiều nốt chồng nhau cũng không vỡ.
const LOUD = Float32Array.from({ length: 1025 }, (_, i) => .9 * Math.tanh(4 * (i / 512 - 1)));
let audio = null, out = null, streak = 0;
function play(name, up = 0) {
  if (U.mute) return;
  try {
    if (!audio) { audio = new (window.AudioContext || window.webkitAudioContext)(); out = audio.createWaveShaper(); out.curve = LOUD; out.connect(audio.destination); }
    if (audio.state !== "running") audio.resume();
    const k = 2 ** (RISE[Math.min(up, 5)] / 12), t0 = audio.currentTime + .01;
    for (const [f, at, len, type, v] of SFX[name]) {
      const o = audio.createOscillator(), g = audio.createGain(), t = t0 + at;
      o.type = type; o.frequency.value = f * k;
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(v, t + .008); g.gain.exponentialRampToValueAtTime(.0001, t + len);
      o.connect(g).connect(out); o.start(t); o.stop(t + len);
    }
  } catch (e) {} // máy không hỗ trợ âm thanh vẫn học bình thường
}
const soundBtn = () => `<button class="snd" data-a="sound" aria-pressed="${!U.mute}" aria-label="Âm thanh" title="${U.mute ? "Bật" : "Tắt"} âm thanh"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 9v6h4l5 4V5L8 9z"/>${U.mute ? '<path d="M17 9l5 6M22 9l-5 6"/>' : '<path d="M16.5 9a4 4 0 0 1 0 6M19 6.5a8 8 0 0 1 0 11"/>'}</svg></button>`;

// ===== Khung chung =====
const bar = x => `<span class="bar"><i style="width:${pct(x)}"></i></span>`;
const top_ = (mid, x) => `<div class="row sp top"><div class="row"><button data-a="home">Trang chủ</button>${soundBtn()}</div><span class="mute">${mid}</span></div>${x === undefined ? "" : `<div style="margin-top:12px">${bar(x)}</div>`}`;
const page = h => `<div class="band"><div class="narrow">${h}</div></div>`;
const scopeBox = () => `<div class="seg"><select id="topic" aria-label="Chủ đề"><option value="0">Tất cả chủ đề</option>${TOPICS.map((t, i) => `<option value="${i + 1}"${U.topic === i + 1 ? " selected" : ""}>${i + 1}. ${t}</option>`).join("")}</select><label><input type="checkbox" id="core"${U.core ? " checked" : ""}>Chỉ thẻ cốt lõi</label></div>`;
const more = c => `<p>${esc(c.e)}</p><p class="src">Tra lại: ${esc(c.r)}</p>`;
const row = c => `<details><summary><i class="${lvl(c.id) >= 3 ? "b" : lvl(c.id) >= 0 ? "a" : ""}"></i><span>${esc(c.q)}</span></summary><div><p class="ans" style="font-size:18px">${esc(c.a)}</p>${more(c)}</div></details>`;

function go(v, opt = {}) {
  U.view = v;
  if ("topic" in opt) U.topic = opt.topic;
  if (U.ses && (U.ses.k === "hoc" ? !U.ses.cur : !U.ses.q.length)) U.ses = null; // lượt trước đã xong
  if (v === "the-lat" && (!U.ses || U.ses.k !== v || opt.fresh)) U.ses = { k: v, q: pick(20), n: 0, tot: 0, open: false };
  if (v === "hoc" && (!U.ses || U.ses.k !== v || opt.fresh || opt.ids)) U.ses = newRound(opt.ids);
  if (v === "ghep-cap" && (!U.match || opt.fresh)) U.match = newMatch();
  if (U.ses && !U.ses.tot) U.ses.tot = U.ses.q.length;
  save();
  if (location.hash.slice(1) !== v) location.hash = v;
  render(); scrollTo(0, 0);
}

// ===== Trang chủ =====
function home() {
  const due = CARDS.filter(isDue).length, fresh = CARDS.filter(c => !S.c[c.id]).length, d = daysLeft(), done = CARDS.filter(c => lvl(c.id) >= 3).length;
  const line = due ? `<b>${due}</b> thẻ cần ôn hôm nay` : fresh === CARDS.length ? `<b>${CARDS.length}</b> thẻ, bắt đầu từ các thẻ cốt lõi` : fresh ? `Đã ôn hết thẻ đến hạn. Còn <b>${fresh}</b> thẻ mới` : "Đã ôn hết thẻ đến hạn";
  return `<header class="hero band"><div class="in"><div><h1>Học thuộc khóa luận</h1><p class="due">${line}</p>
<button class="go" data-a="hoc-tiep">${fresh === CARDS.length ? "Bắt đầu học" : "Học tiếp"}</button>
<label for="exam">Ngày bảo vệ <input type="date" id="exam" value="${esc(S.exam.d)}"><span>${d === null ? "Nhập ngày để lịch ôn dồn kịp" : d > 0 ? `Còn ${d} ngày` : d === 0 ? "Hôm nay" : "Đã qua"}</span></label></div>
<div><svg class="model" id="model" role="img" aria-label="Mô hình S-O-R với 7 biến, tô theo mức đã thuộc"></svg><p class="cap">Mỗi ô đầy dần khi bạn thuộc các thẻ về biến đó. Đã thuộc ${done}/${CARDS.length} thẻ.</p></div></div></header>
<div class="band"><div class="in"><div class="row sp"><h2>Chọn cách học</h2>${soundBtn()}</div><div class="modes">
<button data-a="v" data-v="the-lat">Thẻ lật<span>Tự nhớ, lật thẻ, tự chấm mức nhớ</span></button>
<button data-a="v" data-v="hoc">Học<span>Chọn đáp án, rồi tự gõ khi đã quen</span></button>
<button data-a="v" data-v="ghep-cap">Ghép cặp<span>Nối ký hiệu, ngưỡng, kết quả</span></button>
<button data-a="v" data-v="thi-thu">Thi thử<span>20 hoặc 40 câu, có giờ</span></button>
<button data-a="v" data-v="so-do">Sơ đồ mô hình<span>Mọi chỉ số của 7 biến, 11 đường dẫn</span></button></div>
<h2>8 chủ đề</h2><div class="topics">${TOPICS.map((t, i) => { const cs = CARDS.filter(c => c.t === i + 1), m = mastery(cs); return `<button data-a="topic" data-t="${i + 1}"><span>${i + 1}. ${t}</span>${bar(m)}<small>${pct(m)} của ${cs.length} thẻ</small></button>`; }).join("")}</div>
<footer><p id="sync">${esc(sync)}</p><button data-a="reset">Xóa tiến độ</button></footer></div></div>`;
}
function topicPage(t) {
  const cs = CARDS.filter(c => c.t === t), core = cs.filter(c => c.c), ext = cs.filter(c => !c.c);
  return page(`${top_(`${cs.length} thẻ, đã thuộc ${cs.filter(c => lvl(c.id) >= 3).length}`, mastery(cs))}
<h1 style="margin:22px 0 16px;font-size:clamp(26px,4vw,38px)">${TOPICS[t - 1]}</h1>
<div class="row"><button class="go" data-a="v" data-v="hoc" data-t="${t}">Học chủ đề này</button><button data-a="v" data-v="the-lat" data-t="${t}">Lật thẻ</button></div>
<h2 style="margin:30px 0 6px">Cốt lõi (${core.length})</h2>${core.map(row).join("")}<h2 style="margin:30px 0 6px">Mở rộng (${ext.length})</h2>${ext.map(row).join("")}`);
}

// ===== Thẻ lật =====
function flash() {
  const s = U.ses, c = byId.get(s.q[0]);
  if (!c) return page(`${top_("Xong lượt này", 1)}<div class="card"><h2>Bạn đã nhớ ${s.n} thẻ</h2><p style="margin-top:8px">Thẻ khó sẽ quay lại sớm, thẻ dễ quay lại sau vài ngày.</p></div><button class="go big" id="next" data-a="v" data-v="the-lat" data-new="1">Lượt tiếp theo</button>`);
  const rate = ["Quên", "Khó", "Nhớ", "Dễ"];
  return page(`${top_(`${s.n} / ${s.tot} thẻ`, s.n / s.tot)}<div style="margin-top:12px">${scopeBox()}</div>
<section class="card flash${s.open ? " turn" : ""}" aria-live="polite"><p class="mute">${TOPICS[c.t - 1]}</p><h2>${esc(c.q)}</h2>${s.open ? `<p class="ans">${esc(c.a)}</p><div class="exp">${more(c)}</div>` : ""}</section>
${s.open ? `<div class="rate">${rate.map((r, g) => `<button data-a="rate" data-g="${g}">${r}<span>${wait(plan(c.id, g)[1])}</span></button>`).join("")}</div>` : `<button class="go big" id="next" data-a="flip">Lật thẻ</button>`}
<p class="mute" style="margin-top:14px">Phím tắt: Enter để lật, 1–4 để chấm.</p>`);
}
function rate(g) {
  const s = U.ses, id = s.q.shift();
  if (!s.open) { s.q.unshift(id); return; }
  if (g === 0) s.q.splice(3, 0, id); else s.n++;
  s.open = false; play(s.q.length ? "tap" : "done", s.q.length ? g : 0); grade(id, g); render();
}

// ===== Học =====
const norm = t => t.toLowerCase().replace(/\s|%/g, "").replace(/–/g, "-").replace(/\./g, ",").replace(/^,/, "0,");
function ask(id) { const c = byId.get(id), type = !!c.in && lvl(id) >= 1; return { id, type, o: type ? null : mix([c.a, ...c.w]), my: null }; }
function newRound(ids) { const q = ids?.length ? [...ids] : pick(10); return { k: "hoc", q, n: 0, tot: q.length, first: 0, bad: [], cur: q.length ? ask(q[0]) : null }; }
const right = (c, x) => x.type ? c.in.some(v => norm(v) === norm(x.my)) : x.my === c.a;
function learn() {
  const s = U.ses, x = s.cur;
  if (!x) return page(`${top_("Xong vòng này", 1)}<div class="card"><p class="score">${s.first}/${s.tot}</p><h2 style="margin-top:12px">Đúng ngay lần đầu</h2></div>
<button class="go big" id="next" data-a="v" data-v="hoc" data-new="1">Vòng tiếp theo</button>${s.bad.length ? `<h2 style="margin:28px 0 6px">Cần xem lại</h2>${s.bad.map(i => row(byId.get(i))).join("")}` : ""}`);
  const c = byId.get(x.id), done = x.my !== null, ok = done && right(c, x);
  const body = x.type
    ? `<form class="type" id="typing"><input id="typed" autocomplete="off" autocapitalize="off" spellcheck="false" aria-label="Đáp án của bạn" placeholder="Gõ đáp án" value="${done ? esc(x.my) : ""}"${done ? " disabled" : ""}>${done ? "" : `<button class="go">Trả lời</button>`}</form>${done ? "" : `<p class="mute" style="margin-top:10px">Bạn đã chọn đúng thẻ này, giờ thử tự nhớ. <button data-a="dunno">Tôi không nhớ</button></p>`}`
    : `<div class="opts">${x.o.map((o, i) => { const k = done ? (o === c.a ? "ok" : o === x.my ? "no" : "") : ""; return `<button class="opt ${k}" data-a="opt" data-i="${i}"${done ? " disabled" : ""}><b>${"ABCD"[i]}</b><span>${esc(o)}</span>${k ? `<em>${k === "ok" ? "Đúng" : "Bạn chọn"}</em>` : ""}</button>`; }).join("")}</div>`;
  return page(`${top_(`${s.n} / ${s.tot} câu`, s.n / s.tot)}<div style="margin-top:12px">${scopeBox()}</div>
<section class="card"><p class="mute" style="margin-bottom:10px">${TOPICS[c.t - 1]}</p><h2>${esc(c.q)}</h2>${body}
${done ? `<div class="exp" style="margin-top:20px" role="status"><p class="verdict ${ok ? "ok" : "no"}">${ok ? "Chính xác" : `Chưa đúng. Đáp án: ${esc(c.a)}`}</p>${ok && x.type && norm(x.my) !== norm(c.a) ? `<p>${esc(c.a)}</p>` : ""}${more(c)}</div>` : ""}</section>
${done ? `<button class="go big" id="next" data-a="next">Tiếp tục</button>` : `<p class="mute">Phím tắt: A–D để chọn, Enter để tiếp tục.</p>`}`);
}
function answer(v) {
  const s = U.ses, x = s.cur;
  if (!x || x.my !== null) return;
  x.my = v;
  const missed = s.bad.includes(x.id), ok = right(byId.get(x.id), x);
  streak = ok ? streak + 1 : 0;
  play(ok ? "right" : "wrong", ok ? streak - 1 : 0);
  if (ok) { if (!missed) s.first++; s.n++; s.q.shift(); grade(x.id, missed ? 1 : 2); }
  else { if (!missed) s.bad.push(x.id); s.q.push(s.q.shift()); grade(x.id, 0); }
  render();
}

// ===== Ghép cặp =====
function newMatch() { const p = mix(PAIRS[U.set]).slice(0, 6); return { l: p.map(x => x[0]), r: mix(p.map(x => x[1])), hit: [], sel: null, miss: null, err: 0, t0: 0, t: 0 }; }
function match() {
  const m = U.match, ans = Object.fromEntries(PAIRS[U.set]), all = m.hit.length === 6;
  const cls = (side, v) => { const k = side === "l" ? v : m.l.find(x => ans[x] === v); return m.hit.includes(k) ? "hit" : m.miss && m.miss[side] === v ? "miss" : m.sel && m.sel[0] === side && m.sel[1] === v ? "sel" : ""; };
  const col = side => m[side].map((v, i) => [i, side, v]);
  const cells = m.l.flatMap((_, i) => [col("l")[i], col("r")[i]]);
  return page(`${top_(`<span id="clock">${m.t0 ? clock((m.t || now() - m.t0) / 1000) : "Chạm ô đầu tiên để tính giờ"}</span>`, m.hit.length / 6)}
<h1 style="margin:22px 0 14px;font-size:clamp(26px,4vw,38px)">Ghép cặp</h1><div class="row"><select id="set" aria-label="Bộ ghép cặp">${Object.keys(PAIRS).map(k => `<option${k === U.set ? " selected" : ""}>${k}</option>`).join("")}</select><span class="mute">${S.best[U.set] ? `Nhanh nhất: ${clock(S.best[U.set])}` : ""}</span></div>
<div class="pairs">${cells.map(([i, side, v]) => `<button data-a="pair" data-s="${side}" data-i="${i}" class="${cls(side, v)}"${cls(side, v) === "hit" ? " disabled" : ""}${m.sel && m.sel[0] === side && m.sel[1] === v ? ' aria-pressed="true"' : ""}>${esc(v)}</button>`).join("")}</div>
<p role="status" style="margin:16px 0">${all ? `<b>Xong trong ${clock(m.t / 1000)}</b>, nối sai ${m.err} lần.` : ""}</p>${all ? `<button class="go big" id="next" data-a="v" data-v="ghep-cap" data-new="1">Ván mới</button>` : ""}`);
}
const clock = s => { s = Math.max(0, Math.round(s)); return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0"); };
function pair(side, i) {
  const m = U.match, v = m[side][i], ans = Object.fromEntries(PAIRS[U.set]);
  if (!m.t0) m.t0 = now();
  m.miss = null;
  if (!m.sel || m.sel[0] === side) { m.sel = [side, v]; play("tap"); }
  else {
    const p = { [side]: v, [m.sel[0]]: m.sel[1] };
    m.sel = null;
    if (ans[p.l] === p.r) { m.hit.push(p.l); play(m.hit.length === 6 ? "done" : "right", m.hit.length === 6 ? 0 : m.hit.length - 1); } else { m.miss = p; m.err++; play("wrong"); }
    if (m.hit.length === 6) { m.t = now() - m.t0; S.best[U.set] = Math.min(Math.round(m.t / 1000) || 1, S.best[U.set] || Infinity); }
  }
  save(); render();
  $("next") ? $("next").focus() : document.querySelector(`[data-s="${side}"][data-i="${i}"]`)?.focus();
}

// ===== Thi thử =====
function newTest(n) {
  const by = TOPICS.map((_, i) => mix(CARDS.filter(c => c.t === i + 1 && (!U.core || c.c)))), ids = [];
  for (let r = 0; ids.length < n; r++) for (const t of mix(by)) if (t[r] && ids.length < n) ids.push(t[r].id);
  const q = mix(ids).map(id => ({ id, o: mix([byId.get(id).a, ...byId.get(id).w]), my: null }));
  U.test = { q, i: 0, end: now() + n * 45000, done: false }; save(); render(); scrollTo(0, 0);
}
function submit() { const t = U.test; if (!t || t.done) return; t.done = true; t.i = 0; play("done"); for (const x of t.q) if (x.my !== null) grade(x.id, x.my === byId.get(x.id).a ? 2 : 0); save(); if (U.view === "thi-thu") { render(); scrollTo(0, 0); } }
function exam() {
  const t = U.test;
  if (!t) return page(`${top_("Thi thử")}<h1 style="margin:22px 0 10px;font-size:clamp(26px,4vw,38px)">Thi thử</h1><p>Câu hỏi trải đều 8 chủ đề. Đáp án chỉ hiện sau khi nộp bài.</p>
<div class="seg" style="margin:16px 0"><label><input type="checkbox" id="core"${U.core ? " checked" : ""}>Chỉ thẻ cốt lõi</label></div><div class="row"><button class="go" data-a="test" data-n="20">20 câu, 15 phút</button><button data-a="test" data-n="40">40 câu, 30 phút</button></div>`);
  const ok = x => x.my === byId.get(x.id).a, left = t.q.filter(x => x.my === null).length;
  if (t.done) {
    const n = t.q.filter(ok).length, bad = t.q.filter(x => !ok(x));
    return page(`${top_("Kết quả thi thử")}<div class="card"><p class="score">${n}/${t.q.length}</p><p style="margin:10px 0 18px">Điểm ${(n / t.q.length * 10).toFixed(1).replace(".", ",")} trên 10${left ? `, ${left} câu chưa trả lời` : ""}</p>
${TOPICS.map((tp, i) => { const a = t.q.filter(x => byId.get(x.id).t === i + 1), k = a.filter(ok).length; return a.length ? `<div style="margin-top:12px"><div class="row sp"><span>${tp}</span><span class="mute">${k}/${a.length}</span></div><span class="bar" style="background:var(--bg)"><i style="width:${pct(k / a.length)}"></i></span></div>` : ""; }).join("")}</div>
<div class="row">${bad.length ? `<button class="go" data-a="redo">Ôn ${bad.length} câu sai</button>` : ""}<button data-a="retest">Thi đề khác</button></div>
${bad.length ? `<h2 style="margin:28px 0 6px">Câu cần xem lại</h2>${bad.map(x => { const c = byId.get(x.id); return `<details><summary><i></i><span>${esc(c.q)}</span></summary><div><p>Bạn chọn: ${x.my === null ? "chưa trả lời" : esc(x.my)}</p><p class="ans" style="font-size:18px">${esc(c.a)}</p>${more(c)}</div></details>`; }).join("")}` : ""}`);
  }
  const x = t.q[t.i], c = byId.get(x.id), last = t.i === t.q.length - 1;
  return page(`${top_(`Câu ${t.i + 1}/${t.q.length}, còn <span id="clock">${clock((t.end - now()) / 1000)}</span>`, (t.q.length - left) / t.q.length)}
<section class="card"><h2>${esc(c.q)}</h2><div class="opts">${x.o.map((o, i) => `<button class="opt ${x.my === o ? "on" : ""}" data-a="mark" data-i="${i}" aria-pressed="${x.my === o}"><b>${"ABCD"[i]}</b><span>${esc(o)}</span></button>`).join("")}</div></section>
<div class="row sp"><button data-a="move" data-d="-1"${t.i ? "" : " disabled"}>Câu trước</button>${last ? "" : `<button class="go" data-a="move" data-d="1">Câu sau</button>`}<button data-a="submit"${last ? ' class="go"' : ""}>Nộp bài${left ? ` (còn ${left} câu trống)` : ""}</button></div>`);
}

// ===== Sơ đồ =====
const about = Object.fromEntries(Object.keys(VARS).map(k => [k, CARDS.filter(c => new RegExp("(^|[^A-Z])" + k + "(\\d|[^A-Z]|$)").test(c.q + " " + c.a))]));
function draw(svg, full) {
  const w = svg.clientWidth; if (!w) return;
  const wide = w > 560, bw = wide ? Math.min(168, w * .24) : w * .24, bh = wide ? 62 : 48, H = wide ? 430 : 350, mid = w / 2 + (wide ? 0 : w * .02), y = i => bh / 2 + 28 + i * (H - bh - 34) / 3;
  const at = { SN: [bw / 2 + 2, y(0)], PES: [bw / 2 + 2, y(1)], PC: [bw / 2 + 2, y(2)], PBC: [bw / 2 + 2, y(3)], ATT: [mid, y(0) + 10], CHO: [w - bw / 2 - 2, y(0) + 10], INT: [w - bw / 2 - 2, y(3) - 10] };
  const S4 = ["SN", "PES", "PC", "PBC"], ink = full ? "var(--ink)" : "#f4fbf7", dim = full ? "var(--mute)" : "#7fb59c";
  const ends = p => { const [, a, b] = p, A = at[a], B = at[b], i = S4.indexOf(a);
    if (a === "INT") return [A[0], A[1] - bh / 2, B[0], B[1] + bh / 2 + 7];
    if (a === "ATT") return b === "CHO" ? [A[0] + bw / 2, A[1], B[0] - bw / 2 - 7, B[1]] : [A[0] + bw * .25, A[1] + bh / 2, B[0] - bw * .2, B[1] - bh / 2 - 7];
    return b === "ATT" ? [A[0] + bw / 2, A[1] - bh * .18, B[0] - bw / 2 - 7, B[1] + (i - 1.5) * bh * .2] : [A[0] + bw / 2, A[1] + bh * .18, B[0] - bw / 2 - 7, B[1] + (i - 1.5) * bh * .2]; };
  let h = `<defs>${[["tip", dim], ["tipon", "var(--green)"]].map(([id, f]) => `<marker id="${id}" viewBox="0 0 8 8" refX="1" refY="4" markerWidth="9" markerHeight="9" orient="auto" markerUnits="userSpaceOnUse"><path d="M0 0L8 4L0 8z" fill="${f}"/></marker>`).join("")}</defs>`;
  h += [["Stimulus", bw / 2 + 2], ["Organism", mid], ["Response", w - bw / 2 - 2]].map(([t, x]) => `<text x="${x}" y="14" text-anchor="middle" font-size="14" fill="${dim}">${t}</text>`).join("");
  const lab = [];
  for (const p of PATHS) {
    const [x1, y1, x2, y2] = ends(p), ns = p[7] >= .05, on = full && U.sel === p[0];
    h += `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${on ? "var(--green)" : dim}" stroke-width="${on ? 4 : 2}"${ns ? ' stroke-dasharray="5 5"' : ""} marker-end="url(#${on ? "tipon" : "tip"})"/>`;
    if (full) {
      h += `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="transparent" stroke-width="16" data-a="sel" data-k="${p[0]}"/>`;
      const f = p[1] === "ATT" || p[1] === "INT" ? .5 : p[2] === "ATT" ? (wide ? .34 : .4) : (wide ? .2 : .26);
      lab.push(`<text x="${x1 + (x2 - x1) * f}" y="${y1 + (y2 - y1) * f + 4}" text-anchor="middle" font-size="13" fill="${ink}" stroke="var(--bg)" stroke-width="5" paint-order="stroke">${wide && !U.hide ? N(p[4]) : p[0]}</text>`);
    }
  }
  for (const k in at) {
    const [x, yy] = at[k], m = full ? 0 : mastery(about[k]), on = full && U.sel === k, X = x - bw / 2, Y = yy - bh / 2;
    h += `<g data-a="sel" data-k="${k}"><clipPath id="c${k}"><rect x="${X}" y="${Y}" width="${bw}" height="${bh}" rx="10"/></clipPath><rect x="${X}" y="${Y}" width="${bw}" height="${bh}" rx="10" fill="${full ? (on ? "var(--green)" : "var(--soft)") : "#0e6244"}" stroke="${full ? "var(--line)" : "#2f8a66"}" stroke-width="1.5"/>${full ? "" : `<rect x="${X}" y="${Y}" width="${bw * m}" height="${bh}" fill="#1f9d69" clip-path="url(#c${k})"/>`}
<text x="${x}" y="${yy + (wide ? -3 : 6)}" text-anchor="middle" font-size="${wide ? 19 : 17}" fill="${on ? "var(--on)" : ink}">${k}</text>${wide ? `<text x="${x}" y="${yy + 17}" text-anchor="middle" font-size="13" style="font-weight:400" fill="${on ? "var(--on)" : full ? "var(--mute)" : "#c5e2d5"}">${full ? VARS[k].kind : "thuộc " + pct(m)}</text>` : ""}</g>`;
  }
  svg.setAttribute("viewBox", `0 0 ${w} ${H}`); svg.style.height = H + "px"; svg.innerHTML = h + lab.join("");
}
const num = v => U.hide ? `<button class="n" data-a="show" data-v="${v}" aria-label="Hiện số">?</button>` : `<b>${v}</b>`;
const kv = a => `<div class="kv">${a.map(([k, v]) => `<div><span>${k}</span>${num(v)}</div>`).join("")}</div>`;
function detail() {
  const k = U.sel, v = VARS[k];
  if (v) return `<h2>${k}: ${v.vi}</h2><p class="mute">${v.en}. ${v.kind}. Nguồn thang đo: ${v.src}</p><p style="margin-top:10px">${v.def}</p>
${kv([["Cronbach's α (từ 0,70)", N(v.a)], ["CR (từ 0,70)", N(v.cr)], ["AVE (từ 0,50)", N(v.ave)], ["√AVE (Fornell-Larcker)", N(v.sq)], ["Full collinearity VIF (đến 3,3)", N(v.full)], ...(v.r2 ? [["R² hiệu chỉnh", N(v.r2)], ["Q²predict (trên 0)", N(v.q2)]] : []), ...(v.imp ? [["IPMA: Importance", N(v.imp)], ["IPMA: Performance", N(v.per)]] : [])])}
${k === "PC" ? `<p class="mute">Số 1,037 ở Bảng 10 không khớp với Bảng 8 và Bảng 11, cần kiểm tra lại trên SmartPLS.</p>` : ""}
<h3 style="margin-top:18px">${v.items.length} câu đo</h3><div class="items">${v.items.map((x, i) => `<div><p><b>${k}${i + 1}.</b> ${x[0]}</p><p>Hệ số tải ${U.hide ? "?" : N(x[1])}, trung bình ${U.hide ? "?" : N(x[2])}, SD ${U.hide ? "?" : N(x[3])}, outer VIF ${U.hide ? "?" : N(x[4])}</p></div>`).join("")}</div>`;
  const p = PATHS.find(x => x[0] === k), ok = p[7] < .05;
  return `<h2>${p[0]}: ${p[1]} → ${p[2]} (${p[3]})</h2><p class="mute">${VARS[p[1]].vi} ảnh hưởng ${p[3] === "+" ? "tích cực" : "tiêu cực"} đến ${VARS[p[2]].vi.toLowerCase()}. ${U.hide ? "" : ok ? "Được ủng hộ." : "Không được ủng hộ."}</p>
${kv([["β", N(p[4])], ["STDEV", N(p[5])], ["t (trên 1,96)", N(p[6])], ["p (dưới 0,05)", P(p[7])], ["f²", N(p[8])], ["Inner VIF (dưới 3)", N(p[9])]])}<p>${p[12]}</p><p style="margin-top:8px">Cùng kết quả: ${p[10]}.</p>${p[11] ? `<p style="margin-top:8px">Khác kết quả: ${p[11]}.</p>` : ""}`;
}
const diagram = () => `<div class="band"><div class="in">${top_("Chạm vào biến hoặc mũi tên")}<div class="row sp" style="margin:22px 0 14px"><h1 style="font-size:clamp(26px,4vw,38px)">Sơ đồ mô hình</h1><div class="seg"><label><input type="checkbox" id="hide"${U.hide ? " checked" : ""}>Che số để tự kiểm tra</label></div></div>
<svg class="model" id="model" role="img" aria-label="Mô hình nghiên cứu: SN, PES, PC, PBC tác động đến ATT và INT; ATT tác động đến INT và CHO; INT tác động đến CHO"></svg><p class="mute">Nét đứt: không có ý nghĩa thống kê (H5, H6).</p>
<div class="chips">${[...Object.keys(VARS), ...PATHS.map(p => p[0])].map(k => `<button data-a="sel" data-k="${k}" class="${U.sel === k ? "on" : ""}" aria-pressed="${U.sel === k}">${k}</button>`).join("")}</div><section class="card" id="detail" aria-live="polite">${detail()}</section></div></div>`;

// ===== Vẽ và xử lý thao tác =====
const seen = new ResizeObserver(es => { for (const e of es) if (e.target.isConnected) draw(e.target, U.view === "so-do"); });
function render() {
  const v = U.view, t = /^chu-de-([1-8])$/.exec(v);
  $("main").innerHTML = t ? topicPage(+t[1]) : v === "the-lat" ? flash() : v === "hoc" ? learn() : v === "ghep-cap" ? match() : v === "thi-thu" ? exam() : v === "so-do" ? diagram() : home();
  seen.disconnect(); if ($("model")) { draw($("model"), v === "so-do"); seen.observe($("model")); }
  if (v === "hoc" || v === "the-lat") ($("next") || $("typed") || document.querySelector(".rate button"))?.focus({ preventScroll: true });
}
let sure = 0;
const ACT = {
  home: () => go(""),
  sound: (d, b) => { U.mute = !U.mute; save(); play("tap"); b.outerHTML = soundBtn(); document.querySelector(".snd").focus(); },
  "hoc-tiep": () => go("hoc", { topic: 0, fresh: !(U.ses?.k === "hoc" && U.ses.cur) }),
  v: d => go(d.v, { ...(d.t ? { topic: +d.t } : {}), fresh: !!(d.new || d.t) }),
  topic: d => go("chu-de-" + d.t),
  flip: () => { U.ses.open = true; play("flip"); save(); render(); },
  rate: d => rate(+d.g),
  opt: d => answer(U.ses.cur.o[+d.i]),
  dunno: () => answer(""),
  next: () => { const s = U.ses; s.cur = s.q.length ? ask(s.q[0]) : null; if (!s.cur) play("done"); save(); render(); scrollTo(0, 0); },
  pair: d => pair(d.s, +d.i),
  test: d => newTest(+d.n),
  mark: d => { const x = U.test.q[U.test.i]; x.my = x.o[+d.i]; play("tap"); save(); render(); document.querySelector(`[data-a=mark][data-i="${d.i}"]`)?.focus(); },
  move: d => { U.test.i += +d.d; save(); render(); scrollTo(0, 0); },
  submit: () => submit(),
  retest: () => { U.test = null; save(); render(); scrollTo(0, 0); },
  redo: () => go("hoc", { ids: U.test.q.filter(x => x.my !== byId.get(x.id).a).map(x => x.id) }),
  sel: d => { if (U.view !== "so-do") { U.sel = d.k; return go("so-do"); } const y = scrollY; U.sel = d.k; save(); render(); scrollTo(0, y); document.querySelector(`.chips [data-k="${d.k}"]`)?.focus({ preventScroll: true }); },
  show: (d, b) => { const e = document.createElement("b"); e.textContent = d.v; b.replaceWith(e); },
  reset: (d, b) => { if (now() - sure > 5000) { sure = now(); b.textContent = "Bấm lần nữa để xóa toàn bộ tiến độ"; return; } sure = 0; S.reset = now(); S.c = {}; U.ses = U.test = null; save(); render(); },
};
document.addEventListener("click", e => { const b = e.target.closest("[data-a]"); if (b && !b.disabled) ACT[b.dataset.a](b.dataset, b); });
document.addEventListener("submit", e => { e.preventDefault(); const v = $("typed").value.trim(); if (v) answer(v); });
document.addEventListener("change", e => {
  const i = e.target.id;
  if (i === "exam") { S.exam = { d: e.target.value, t: now() }; save(); render(); }
  if (i === "topic") { U.topic = +e.target.value; go(U.view, { fresh: true }); }
  if (i === "core") { U.core = e.target.checked; U.view === "thi-thu" ? save() : go(U.view, { fresh: true }); }
  if (i === "set") { U.set = e.target.value; go("ghep-cap", { fresh: true }); }
  if (i === "hide") { U.hide = e.target.checked; save(); render(); $("hide").focus(); }
});
document.addEventListener("keydown", e => {
  if (e.ctrlKey || e.metaKey || e.altKey || /^(INPUT|SELECT)$/.test(e.target.tagName)) return;
  const k = "ABCD".indexOf(e.key.toUpperCase()), d = "1234".indexOf(e.key), i = e.key.length > 1 ? -1 : Math.max(k, d), x = U.ses?.cur;
  if (i < 0) return;
  if (U.view === "the-lat" && U.ses?.open && d >= 0) rate(d);
  else if (U.view === "hoc" && x && x.o && x.my === null) answer(x.o[i]);
  else if (U.view === "thi-thu" && U.test && !U.test.done) ACT.mark({ i });
});
setInterval(() => {
  const t = U.test, m = U.match, c = $("clock");
  if (t && !t.done && now() >= t.end) return submit();
  if (c && U.view === "thi-thu" && t) c.textContent = clock((t.end - now()) / 1000);
  if (c && U.view === "ghep-cap" && m?.t0 && !m.t) c.textContent = clock((now() - m.t0) / 1000);
}, 500);
const known = v => VIEWS.includes(v) || /^chu-de-[1-8]$/.test(v) ? v : "";
addEventListener("hashchange", () => { const v = known(location.hash.slice(1)); if (v !== U.view) go(v); });
document.addEventListener("visibilitychange", () => { if (document.hidden) flush(); });
addEventListener("claude:export", e => e.detail.setRows("#main", CARDS.map(c => ({ "Chủ đề": TOPICS[c.t - 1], "Mức": c.c ? "Cốt lõi" : "Mở rộng", "Câu hỏi": c.q, "Đáp án": c.a, "Giải thích": c.e, "Tra lại": c.r, "Đã thuộc": lvl(c.id) >= 3 ? "Có" : "" }))));
const hot = window.claude?.hot;
hot?.snapshot?.(() => ({ U, typed: $("typed")?.value || "" }));
function start(d) {
  merge(read(KS));
  const u = d?.U || read(KU);
  if (u && typeof u === "object") U = { ...U, ...u };
  // thẻ đã đổi sau khi cập nhật trang thì bỏ lượt học dở
  if (U.ses && ![...U.ses.q, ...(U.ses.bad || []), ...(U.ses.cur ? [U.ses.cur.id] : [])].every(i => byId.has(i))) U.ses = null;
  if (U.test && !U.test.q.every(x => byId.has(x.id))) U.test = null;
  if (!PAIRS[U.set]) { U.set = Object.keys(PAIRS)[0]; U.match = null; }
  if (U.match && !U.match.l.every(x => PAIRS[U.set].some(p => p[0] === x))) U.match = null;
  go(known(location.hash.slice(1)) || (d?.U ? known(U.view) : ""));
  if (d?.typed && $("typed") && !$("typed").disabled) $("typed").value = d.typed;
  connect();
}
hot?.ready ? hot.ready(start) : start(hot?.data);
}
