const SUPABASE_URL = "https://tnqforeahuidxgbuexfs.supabase.co";
const SUPABASE_ANON_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InRucWZvcmVhaHVpZHhnYnVleGZzIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTYyMTM5OTcsImV4cCI6MjExMTc4OTk5N30.B6_rfI1mcmZKYI6Li3a7aAwg-ovIT8SK7qxK7NiYGnQ";
const BOT_USERNAME = "planner_event_bot";
// Быстрый старт: вход в Telegram и загрузка библиотеки идут одновременно, а не по очереди.
// Библиотека Supabase — одним файлом с CDN, QR-библиотека грузится только когда нужна.
const AUTH = window.__AUTH || (window.Telegram?.WebApp?.initData ? fetch(SUPABASE_URL + "/functions/v1/auth", { method: "POST",
  headers: { "Content-Type": "application/json", apikey: SUPABASE_ANON_KEY, Authorization: "Bearer " + SUPABASE_ANON_KEY },
  body: JSON.stringify({ initData: window.Telegram.WebApp.initData }) }) : null);
// Вход и библиотека начинают грузиться ещё из стартовой страницы (window.__AUTH, window.__SBP); здесь — запасной путь.
const loadSb = () => new Promise((ok, fail) => { const sc = document.createElement("script");
  sc.src = "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.47.10/dist/umd/supabase.min.js";
  const alt = () => import("https://esm.sh/@supabase/supabase-js@2.47.10").then(ok, fail); // запасной путь
  sc.onload = () => (window.supabase?.createClient ? ok(window.supabase) : alt()); sc.onerror = alt; document.head.appendChild(sc); });
const SBLIB = (window.__SBP || Promise.resolve(null)).then((m) => (m?.createClient ? m : loadSb()));
let QRP = null;
const qrLib = () => (QRP ||= import("https://esm.sh/qrcode@1.5.4?bundle").then((m) => m.default));

/* ============================ утилиты ============================ */
const tg = window.Telegram?.WebApp;
const app = document.getElementById("app"), ov = document.getElementById("ov");
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const num = (v) => { const n = parseFloat(String(v ?? "").replace(/[\s  ]/g, "").replace(",", ".")); return isFinite(n) ? n : 0; };
const fmtN = (n) => Math.round(num(n)).toLocaleString("ru-RU");
const fmt = (n) => fmtN(n) + " ₸";
const fq = (n) => (Math.round(num(n) * 100) / 100).toLocaleString("ru-RU");
const fdate = (d) => (d ? new Date(d + "T00:00").toLocaleDateString("ru-RU", { day: "numeric", month: "long", year: "numeric" }) : "Без даты");
const ftime = (t) => new Date(t).toLocaleString("ru-RU", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const BASE = location.origin + location.pathname.replace(/[^/]*$/, "");
const ROLES = { partner: "Партнёр", manager: "Ответственный", bartender: "Бармен", cashier: "Касса входа", artist: "Артист", photographer: "Фотограф", videographer: "Видеограф", sponsor: "Спонсор", chef: "Шеф-бар", administrator: "Администратор", door_lead: "Ответственный за вход", bar_lead: "Ответственный за бар", music: "Музыкальный продюсер", promoter: "Промоутер", warehouse: "Склад", project: "Проджект" };
ROLES.cashier = "Волонтёр на входе"; ROLES.manager = "Ответственный за статьи";
const FUNCS = { smeta: "Смета: все статьи расходов", money: "Деньги: кошелёк, подотчёт, зарплаты", bars: "Бары: все бары и склад", door: "Вход: старт/конец, касса" };
const PICK_ROLES = ["chef", "bar_lead", "bartender", "door_lead", "cashier", "music", "promoter", "warehouse", "project", "manager", "administrator", "partner"];
const ROLE_HINT = { partner: "вся смета", manager: "свои категории и бары", bartender: "свои бары: склад, касса, фри-дринки", cashier: "только вход: записывает гостей, отменять — с причиной", chef: "заявки, склад мероприятия, все бары, подтверждение остатков", administrator: "свой кошелёк: деньги от организатора, траты, зарплата", door_lead: "вход: начать/закончить, касса, отмена с причиной", bar_lead: "свой бар (один бар — один ответственный): остатки, приём, закрытие", music: "музыкальный продюсер (функции — позже)", promoter: "промоутер (функции — позже)", warehouse: "склад (функции — позже)", project: "организатор отмечает функции галочками", manager: "выбранные статьи расходов и бары" };
let toastT;
function toast(t) { const e = document.getElementById("toast"); e.textContent = t; e.classList.add("on"); clearTimeout(toastT); toastT = setTimeout(() => e.classList.remove("on"), 3000); }
const haptic = (t) => { try { tg?.HapticFeedback?.notificationOccurred(t); } catch {} };

const S = { sb: null, me: null, view: "home", pid: null, eid: null, P: null, D: null, tab: null, ptab: "events", barId: null, home: null, passId: null, timer: null, chan: null, q: "" };

function errText(e) {
  const m = e?.message || String(e);
  if (/row-level security|permission denied/i.test(m)) return "Нет доступа";
  if (/duplicate key/i.test(m)) return "Такая запись уже есть";
  return m;
}
/* ----- журнал ошибок: сбои у пользователей уходят на сервер, о новых видах ошибок администратору приходит сообщение в бот ----- */
const APP_VERSION = "__APP_VERSION__";
const errSeen = new Set();
function reportErr(msg, stack) {
  msg = String(msg || "").slice(0, 500); if (!msg || msg === "Script error." || errSeen.has(msg) || errSeen.size > 40) return; errSeen.add(msg);
  try { fetch(SUPABASE_URL + "/functions/v1/errlog", { method: "POST", keepalive: true, headers: { "Content-Type": "application/json", apikey: SUPABASE_ANON_KEY, ...(S.token ? { Authorization: "Bearer " + S.token } : {}) },
    body: JSON.stringify({ msg, stack: String(stack || "").slice(0, 2000), view: [S.view, S.tab].filter(Boolean).join("/"), version: APP_VERSION }) }).catch(() => {}); } catch {}
}
window.addEventListener("error", (e) => reportErr(e.message, e.error?.stack));
window.addEventListener("unhandledrejection", (e) => { const r = e.reason; if (!r || r.message === "view-only" || r.code) return; reportErr("Promise: " + (r.message || r), r.stack); });
async function q(p) { const { data, error } = await p; if (error) { if (error.code && !/^(P0|23|22|42501|PGRST116)/.test(error.code)) reportErr(`API ${error.code}: ${error.message}`); toast(errText(error)); haptic("error"); throw error; } return data; }
const rpc = (fn, args) => (roOn() && !RO_RPC.has(fn) ? Promise.reject(roBlock()) : q(S.sb.rpc(fn, args)));
const T = (t) => { const b = S.sb.from(t); if (roOn()) for (const m of ["insert", "update", "delete", "upsert"]) b[m] = () => { throw roBlock(); }; return b; };

/* ============================ вход ============================ */
async function login() {
  if (!tg?.initData) { app.innerHTML = `<div class="box"><div class="empty">Откройте приложение через Telegram-бота <b>@${esc(BOT_USERNAME)}</b>.</div></div>`; return null; }
  tg.ready(); tg.expand();
  const [r, { createClient }] = await Promise.all([AUTH, SBLIB]);
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { app.innerHTML = `<div class="box"><div class="empty">${esc(j.error || "Не удалось войти")}</div></div>`; return null; }
  S.me = j.user; S.token = j.token;
  S.sb = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, { accessToken: async () => j.token });
  S.sb.realtime.setAuth(j.token);
  return j.startParam || new URLSearchParams(location.search).get("p") || "";
}

/* ============================ окна ============================ */
let onClose = null;
function closeSheet() { ov.classList.remove("on"); ov.innerHTML = ""; const f = onClose; onClose = null; f && f(); syncBack(); }
function sheet(title, body, save, o = {}) {
  if (roOn() && (save || o.del)) { save = null; o = { ...o, del: null }; body = '<p class="note" style="color:#b07d00">👁 Режим просмотра — сохранить нельзя</p>' + body; }
  ov.innerHTML = `<form class="sheet"><div class="sh"><h2>${esc(title)}</h2><button type="button" class="lnk" data-x>Закрыть</button></div>
  <div class="sb">${body}</div><div class="sf">${o.del ? '<button type="button" class="btn d" data-del>Удалить</button>' : ""}${save ? `<button class="btn p">${esc(o.saveText || "Сохранить")}</button>` : ""}</div></form>`;
  ov.classList.add("on"); onClose = o.onClose || null; syncBack();
  const f = ov.querySelector("form"); f.setAttribute("autocomplete", "off");
  f.querySelectorAll("input:not([type=checkbox]):not([type=radio])").forEach((i) => i.setAttribute("autocomplete", "off"));
  f.onsubmit = async (e) => { e.preventDefault(); if (!save) return; const b = f.querySelector(".btn.p"); b.disabled = true;
    try { if ((await save(f)) !== false) { closeSheet(); haptic("success"); await reload(); } } catch {} finally { b.disabled = false; } };
  f.querySelector("[data-x]").onclick = closeSheet;
  if (o.del) f.querySelector("[data-del]").onclick = async (e) => { const b = e.target;
    if (!b.dataset.c) { b.dataset.c = 1; b.textContent = "Точно удалить?"; return; }
    try { await o.del(); closeSheet(); await reload(); } catch {} };
  return f;
}
ov.addEventListener("click", (e) => { if (e.target === ov) closeSheet(); });
const fv = (f, n) => (f.elements[n]?.value ?? "").trim();
const opts = (list, sel) => list.map(([v, l]) => `<option value="${esc(v)}"${v === sel ? " selected" : ""}>${esc(l)}</option>`).join("");

function share(link, text) {
  const u = `https://t.me/share/url?url=${encodeURIComponent(link)}&text=${encodeURIComponent(text)}`;
  if (tg?.openTelegramLink) tg.openTelegramLink(u); else window.open(u);
}
async function copy(t) { try { await navigator.clipboard.writeText(t); toast("Скопировано"); } catch { toast(t); } }
function linkBlock(link, text) {
  return `<div class="box" style="background:var(--bg2);margin:0;padding:10px 12px"><div style="word-break:break-all;font-size:14px">${esc(link)}</div>
  <div class="row2" style="margin:8px 0 0"><button type="button" class="btn s p" data-share="${esc(link)}" data-text="${esc(text)}">Отправить в Telegram</button><button type="button" class="btn s" data-copy="${esc(link)}">Копировать</button></div></div>`;
}
ov.addEventListener("click", (e) => { const s = e.target.closest("[data-share]"), c = e.target.closest("[data-copy]");
  if (s) share(s.dataset.share, s.dataset.text); if (c) copy(c.dataset.copy); });

function scanQR(text, cb) {
  if (tg?.showScanQrPopup && tg.isVersionAtLeast?.("6.4")) {
    tg.showScanQrPopup({ text }, (v) => { setTimeout(() => cb(v), 50); return true; });
  } else {
    sheet("Код вручную", '<label>Код с QR<input name="c" autocomplete="off" placeholder="C:ABC123… или P:…"></label>', async (f) => { const v = fv(f, "c"); if (v) setTimeout(() => cb(v), 50); }, { saveText: "Дальше" });
  }
}

/* ============================ навигация ============================ */
function syncBack() {
  if (!tg?.BackButton) return;
  if (ov.classList.contains("on") || S.view !== "home") tg.BackButton.show(); else tg.BackButton.hide();
}
tg?.BackButton?.onClick(() => {
  if (ov.classList.contains("on")) return closeSheet();
  if (S.view === "pass") return passBack();
  if (S.view === "event") return openProject(S.pid);
  if (S.view === "compare" && S.eid) return openEvent(S.eid);
  return openHome();
});
function stopLive() { clearInterval(S.liveT); S.liveT = null; clearInterval(S.doorT); S.door = null; if (S.chan) { S.sb.removeChannel(S.chan); S.chan = null; } clearInterval(S.timer); S.timer = null; }
async function reload() {
  if (S.view === "home") return openHome();
  if (S.view === "project") return openProject(S.pid);
  if (S.view === "event") return openEvent(S.eid);
  if (S.view === "pass") return openPass(S.passId);
  if (S.view === "catalog") return openCatalog();
  if (S.view === "people") return openPeople();
  if (S.view === "pros") return openPros();
  if (S.view === "warehouse") return openWarehouse();
  if (S.view === "compare") return loadCompare();
}

/* ============================ главная ============================ */
async function openHome() {
  stopLive(); S.view = "home"; S.pid = S.eid = null;
  const [projects, passes, invites] = await Promise.all([
    q(T("projects").select("id,name,owner_id").order("created_at")),
    rpc("my_passes").catch(() => []),
    rpc("my_invites").catch(() => []),
    loadSettings(),
  ]);
  S.home = { projects, passes: passes || [], invites: invites || [] }; render();
}
function vHome() {
  const { projects, passes, invites } = S.home;
  return `<div class="head"><h1>Мои проекты</h1><div class="sub">${esc(S.me.name)}</div></div>
  ${invites.length ? `<div class="box"><h2>Мои приглашения</h2>${invites.map((i) => `<div class="it" data-a="myInv" data-id="${i.id}"><span class="l"><b>${esc(i.name || i.type)}</b><small>${esc(i.event || "")}${i.date ? " · " + fdate(i.date) : ""} · мест: ${i.left}</small></span><span class="r">QR ›</span></div>`).join("")}</div>` : ""}
  ${passes.length ? `<div class="box"><h2>Мои фри-дринки</h2>${passes.map((p) => `<div class="it" data-a="pass" data-id="${p.id}"><span class="l">${esc(p.holder_name)}<small>${esc(p.event || "")}${p.date ? " · " + fdate(p.date) : ""}</small></span><span class="r">QR ›</span></div>`).join("")}</div>` : ""}
  <div class="box">${projects.length ? projects.map((p) => `<div class="it" data-a="project" data-id="${p.id}"><span class="l"><b>${esc(p.name)}</b><small>${p.owner_id === S.me.id ? "владелец" : "участник"}</small></span><span class="r">›</span></div>`).join("")
    : '<div class="empty">Проектов пока нет. Создайте свой или откройте ссылку-приглашение от организатора.</div>'}</div>
  <button class="btn p w" data-a="newProject">+ Новый проект</button>
  <div class="box" style="margin-top:12px"><div class="it" data-a="people"><span class="l"><b>Люди</b><small>ваша команда: организаторы, бар, вход, музыкальный продюсер, промоутеры, проджекты</small></span><span class="r">›</span></div></div>
  <div class="box"><div class="it" data-a="pros"><span class="l"><b>Медиа и артисты</b><small>общая база для всех: фотографы, видеографы, SMM, DJ, VJ, MC, live — анкета у каждого своя</small></span><span class="r">›</span></div></div>
  <div class="box"><h2>Бар и склад</h2>
  <div class="it" data-a="catalog" data-id="prod"><span class="l">Позиции бара<small>общий каталог: виды, объёмы, порции, цены, коктейли</small></span><span class="r">›</span></div>
  <div class="it" data-a="catalog" data-id="sup"><span class="l">Поставщики<small>у кого закупаем, взаиморасчёт по себестоимости</small></span><span class="r">›</span></div>
  <div class="it" data-a="warehouse"><span class="l">Мой склад<small>целые и открытые бутылки с номерами</small></span><span class="r">›</span></div></div>
  <div class="box"><div class="it" data-a="settings"><span class="l">Настройки аккаунта<small>НДС ${fmtN(vatRate())}%</small></span><span class="r">›</span></div></div>`;
}
function aNewProject() {
  sheet("Новый проект", '<label>Название<input name="n" required placeholder="Например, Open Air Almaty"></label><p class="note">Создадутся категории расходов: Площадка, Артисты, Бар, Оформление, Команда, Пиар. Их можно менять.</p>',
    async (f) => { const n = fv(f, "n"); if (!n) return false; const [p] = await q(T("projects").insert({ name: n, owner_id: S.me.id }).select()); S.pid = p.id; S.view = "project"; }, { saveText: "Создать" });
}

/* ============================ пасс (артист / гость) ============================ */
function passBack() {
  stopLive(); const fr = S.passFrom; S.passFrom = null;
  (fr?.eid ? openEvent(fr.eid) : openHome()).catch(() => openHome());
}
async function openPass(id) {
  // запоминаем, откуда открыли QR, чтобы «Назад» вернул туда же
  if (S.view !== "pass") S.passFrom = S.view === "event" && S.eid ? { eid: S.eid } : null;
  stopLive(); S.view = "pass"; S.passId = id;
  const back = '<button class="lnk" data-a="passBack" style="margin:0 0 10px;font-size:16px">‹ Назад</button>';
  const draw = async () => {
    let v; try { v = await rpc("pass_view", { p_pass: id }); }
    catch (e) { if (S.view === "pass") app.innerHTML = `${back}<div class="box"><div class="empty">${esc(e?.message || "QR недоступен")}</div></div>`; return; }
    const svg = await (await qrLib()).toString(v.qr, { type: "svg", margin: 1, errorCorrectionLevel: "M" });
    if (S.view !== "pass") return;
    app.innerHTML = `${back}<div class="head"><h1>${esc(v.name)}</h1><div class="sub">${esc(v.event || "")}</div></div>
    <div class="box" style="text-align:center;padding:16px"><div class="qr">${svg}</div><div class="note">${v.welcome ? "Покажите бармену. QR одноразовый: после выдачи напитка он гаснет." : "Покажите бармену. Код обновляется каждый час — старый скриншот не сработает."}</div></div>
    <div class="box"><h2>Осталось</h2>${v.left.map((r) => `<div class="it st"><span class="l">${esc(r.label)}</span><span class="r"><b class="${r.left ? "" : "mut"}">${r.left} из ${r.qty}</b></span></div>`).join("") || '<div class="empty">Нет фри-дринков</div>'}</div>`;
  };
  await draw(); S.timer = setInterval(draw, 15000); syncBack();
}

/* ============================ каталог, поставщики, мой склад ============================ */
const GROUPS = ["Крепкий алкоголь", "Вино", "Пиво", "Энергетик", "Софт", "Коктейль"];
const POUR_DEFAULT = { "Крепкий алкоголь": [700, 50], "Вино": [750, 150] };
const isPour = (p) => !!p && num(p.portion_ml) > 0 && num(p.bottle_ml) > 0;
const isKeg = (p) => isPour(p) && p.group_name === "Пиво";
const litres = (ml) => fq(num(ml) / 1000) + " л";
const pLabel = (p) => (isKeg(p) ? [p.group_name, p.name, "кега " + litres(p.bottle_ml), "бокал " + fq(p.portion_ml) + " мл", num(p.loss_ml) ? "потери " + litres(p.loss_ml) : ""].filter(Boolean).join(" · ") : p ? [p.group_name, p.name, p.group_name === "Коктейль" ? "" : num(p.bottle_ml) ? fq(p.bottle_ml) + " мл" : "", isPour(p) ? "порция " + fq(p.portion_ml) + " мл" : p.group_name === "Коктейль" ? "" : "штучно"].filter(Boolean).join(" · ") : "?");
const pShort = (p) => (isKeg(p) ? `${p.name} кега ${litres(p.bottle_ml)}/${fq(p.portion_ml)}` : p ? `${p.name}${num(p.bottle_ml) && p.group_name !== "Коктейль" ? " " + fq(p.bottle_ml) : ""}${isPour(p) ? "/" + fq(p.portion_ml) : ""}` : "?");
// себестоимость количества (мл или шт) по снимку цены
const moveCost = (m) => { const p = prod(m.product_id) || {}; const bm = num(m.bottle_ml ?? p.bottle_ml), bc = num(m.bottle_cost ?? p.bottle_cost), pm = num(m.portion_ml ?? p.portion_ml); return pm > 0 && bm > 0 ? (num(m.qty) / bm) * bc : num(m.qty) * bc; };
const recipeCost = (p) => (p.recipe || []).reduce((s, r) => { const i = prod(r.product_id); if (!i) return s; return s + (isPour(i) ? (num(r.ml) / num(i.bottle_ml)) * num(i.bottle_cost) : num(r.ml) * num(i.bottle_cost)); }, 0);
const portionCost = (p) => (p.group_name === "Коктейль" ? recipeCost(p) : isPour(p) ? (num(p.bottle_cost) * num(p.portion_ml)) / Math.max(num(p.bottle_ml) - num(p.loss_ml), 1) : num(p.bottle_cost));
const supName = (id) => S.cat?.suppliers.find((x) => x.id === id)?.name || "—";

async function loadCatalog() {
  const [products, suppliers, wh] = await Promise.all([
    q(T("products").select("*").order("group_name").order("name")),
    q(T("suppliers").select("*").order("is_warehouse", { ascending: false }).order("name")),
    rpc("my_warehouse"),
  ]);
  S.cat = { products, suppliers, wh };
  if (!suppliers.some((x) => x.id === wh)) S.cat.suppliers = await q(T("suppliers").select("*").order("is_warehouse", { ascending: false }).order("name"));
  return S.cat;
}
async function openCatalog(tab) { stopLive(); S.view = "catalog"; if (tab) S.ctab = tab; await loadCatalog(); render(); }
async function openWarehouse() {
  stopLive(); S.view = "warehouse"; await loadCatalog();
  const [st, mv] = await Promise.all([rpc("warehouse_stock", { p_wh: S.cat.wh }), q(T("warehouse_moves").select("*").eq("warehouse_id", S.cat.wh).order("created_at", { ascending: false }).limit(50))]);
  S.wh = { ...st, moves: mv }; render();
}
function vCatalog() {
  const C = S.cat, tab = S.ctab || "prod", qs = (S.cq || "").toLowerCase();
  const tabs = `<nav class="tabs">${[["prod", "Позиции бара"], ["sup", "Поставщики"]].map(([k, l]) => `<button class="tab${tab === k ? " on" : ""}" data-a="ctab" data-id="${k}">${l}</button>`).join("")}</nav>`;
  if (tab === "sup") return `<div class="head"><h1>Поставщики</h1><div class="sub">Общие для всех проектов. «Мой склад» — тоже поставщик.</div></div>${tabs}
    <div class="box">${C.suppliers.map((x) => `<div class="it" data-a="${x.is_warehouse ? "warehouse" : "editSup"}" data-id="${x.id}"><span class="l"><b>${esc(x.name)}</b>${x.is_warehouse ? ' <span class="pill g">мой склад</span>' : ""}<small>${esc(x.contact || "")}${x.is_warehouse && x.created_by !== S.me.id ? " · склад другого организатора" : ""}</small></span><span class="r">›</span></div>`).join("")}</div>
    <div class="row2"><button class="btn p" data-a="editSup">+ Поставщик</button><button class="btn" data-a="priceUp">📥 Загрузить прайс</button></div>`;
  const list = C.products.filter((p) => !p.archived && (!qs || `${p.group_name} ${p.name}`.toLowerCase().includes(qs)));
  return `<div class="head"><h1>Позиции бара</h1><div class="sub">Общий список для всех проектов. Личные видны только вам.</div></div>${tabs}
  <input id="cq" type="search" placeholder="Поиск" value="${esc(S.cq || "")}" style="margin-bottom:12px;background:var(--bg)">
  ${GROUPS.map((g) => { const xs = list.filter((p) => p.group_name === g); if (!xs.length) return "";
    return `<div class="box"><h2>${esc(g)}</h2>${xs.map((p) => `<div class="it" data-a="editProduct" data-id="${p.id}"><span class="l"><b>${esc(p.name)}</b>${p.is_private ? ' <span class="pill">личная</span>' : ""}<small>${esc(pLabel(p))}${p.supplier_id ? " · " + esc(supName(p.supplier_id)) : ""}</small></span><span class="r">${fmt(portionCost(p))}<small>себест. ${p.group_name === "Коктейль" ? "коктейля" : isPour(p) ? "порции" : "шт."}</small></span></div>`).join("")}</div>`; }).join("") || '<div class="box"><div class="empty">Пока пусто. Добавьте позиции: Ягерь, вино, пиво, Red Bull…</div></div>'}
  <button class="btn p w" data-a="editProduct">+ Позиция</button>`;
}
function recipeRow(r) {
  const ps = S.cat.products.filter((p) => !p.archived && p.group_name !== "Коктейль");
  return `<div class="g3 rc" style="grid-template-columns:1fr 84px auto"><select>${opts(ps.map((p) => [p.id, pShort(p)]), r.product_id)}</select><input inputmode="decimal" value="${esc(r.ml ?? "")}" placeholder="мл/шт"><button type="button" class="btn s d rm">✕</button></div>`;
}
function aEditProduct(id) {
  const C = S.cat, p = id ? C.products.find((x) => x.id === id) : { group_name: "Крепкий алкоголь", name: "", bottle_ml: 700, portion_ml: 50, sale_price: "", bottle_cost: "", supplier_id: null, recipe: [], is_private: false };
  const mine = !id || p.created_by === S.me.id;
  const f = sheet(id ? "Позиция" : "Новая позиция", `<label>Вид<select name="g">${opts(GROUPS.map((g) => [g, g]), p.group_name)}</select></label>
  <label>Название<input name="n" required value="${esc(p.name)}" placeholder="Jägermeister" autocomplete="off"></label>
  <div id="sim" class="chips"></div>
  <div id="pourBox"><div class="chips" id="beerMode" style="margin-bottom:8px"><button type="button" class="chip" data-bmode="keg">Разливное (кега)</button><button type="button" class="chip" data-bmode="pc">Штучное (банка / бутылка)</button></div>
  <label class="chk" id="pcWrap"><input type="checkbox" name="pc"${id && !isPour(p) ? " checked" : ""}> Продаётся штуками (банка, бутылка целиком)</label>
  <div class="g2" id="kegBox"><label>Кега, л<input name="kl" inputmode="decimal" value="${isKeg(p) ? esc(num(p.bottle_ml) / 1000) : "30"}"></label><label>Погрешность, л<input name="ls" inputmode="decimal" value="${isKeg(p) ? esc(num(p.loss_ml) / 1000) : ""}" placeholder="пена, слив, промывка"></label></div>
  <div class="g2"><label id="bmWrap">Объём бутылки, мл<input name="bm" inputmode="decimal" value="${esc(p.bottle_ml ?? "")}"></label><label id="pmWrap"><span id="pmL">Порция, мл</span><input name="pm" inputmode="decimal" value="${esc(p.portion_ml ?? "")}"></label></div>
  <div class="g2"><label style="display:none"><span id="spL">Цена порции, ₸</span><input name="sp" inputmode="decimal" value="${num(p.sale_price) ? esc(fmtN(p.sale_price)) : ""}"></label><label style="grid-column:1/-1"><span id="bcL">Себестоимость бутылки, ₸</span><input name="bc" inputmode="decimal" value="${num(p.bottle_cost) ? esc(fmtN(p.bottle_cost)) : ""}"></label></div>
  <label id="boxW"><span id="bxL">Бутылок в коробке</span><input name="bx" inputmode="numeric" value="${esc(p.box_qty ?? "")}" placeholder="например 6 или 12"></label>
  <label>Поставщик по умолчанию<select name="su"><option value="">—</option>${opts(C.suppliers.map((x) => [x.id, x.name]), p.supplier_id)}</select></label></div>
  <div id="recBox"><h3>Рецепт</h3><div id="rl" style="display:grid;gap:6px;margin-top:6px">${(p.recipe || []).map(recipeRow).join("")}</div>
  <button type="button" class="btn s" id="ra" style="margin-top:6px">+ Ингредиент</button>
  <label style="display:none">Цена коктейля, ₸<input name="cp" inputmode="decimal" value="${num(p.sale_price) ? esc(fmtN(p.sale_price)) : ""}"></label></div>
  <p class="big" id="calc" style="font-size:16px;margin:0"></p><p class="note">Цена продажи задаётся в каждом мероприятии — вкладка «Цены».</p>
  <label class="chk"><input type="checkbox" name="pr"${p.is_private ? " checked" : ""}> Личная — не показывать в общем списке</label>
  ${id && !mine ? '<p class="note">Позицию создал другой человек — изменения сохранятся как новая позиция.</p>' : ""}
  ${id ? '<p class="note">Если поменять объём или порцию, появится новая позиция, а старая останется (например, Ягерь 50 мл и Ягерь 40 мл).</p><button type="button" class="btn w" data-new>Сохранить как новую</button>' : ""}`,
    async (f) => save(f, false), { del: id && mine ? async () => q(T("products").update({ archived: true }).eq("id", id)) : null, saveText: "Сохранить", onClose: () => S.view === "catalog" && render() });
  const read = () => { const g = fv(f, "g"), cock = g === "Коктейль", pc = f.elements.pc.checked, keg = g === "Пиво" && !pc;
    return { group_name: g, name: fv(f, "n"), bottle_ml: cock ? null : keg ? num(fv(f, "kl")) * 1000 || null : num(fv(f, "bm")) || null, portion_ml: cock || pc ? null : num(fv(f, "pm")) || null,
      loss_ml: keg ? num(fv(f, "ls")) * 1000 : 0, box_qty: cock || keg ? null : Math.round(num(fv(f, "bx"))) || null,
      sale_price: num(fv(f, cock ? "cp" : "sp")), bottle_cost: cock ? 0 : num(fv(f, "bc")), supplier_id: cock ? null : fv(f, "su") || null,
      recipe: cock ? [...f.querySelectorAll(".rc")].map((r) => ({ product_id: r.querySelector("select").value, ml: num(r.querySelector("input").value) })).filter((r) => r.product_id && r.ml) : [],
      is_private: f.elements.pr.checked }; };
  async function save(f, asNew) {
    const d = read(); if (!d.name) return false;
    if (!d.group_name.startsWith("Кок") && !d.portion_ml && !f.elements.pc.checked && !d.bottle_ml) return toast("Укажите объём бутылки"), false;
    const changedSize = id && (num(p.bottle_ml) !== num(d.bottle_ml) || num(p.portion_ml) !== num(d.portion_ml) || num(p.loss_ml) !== num(d.loss_ml));
    if (!id || asNew || !mine || changedSize) { await q(T("products").insert({ ...d, created_by: S.me.id })); if (changedSize && !asNew) toast("Объём/порция изменились — сохранено как новая позиция"); }
    else await q(T("products").update(d).eq("id", id));
    await loadCatalog();
  }
  f.querySelector("[data-new]")?.addEventListener("click", async () => { try { if ((await save(f, true)) !== false) { closeSheet(); render(); } } catch {} });
  const upd = () => { const d = read(), cock = d.group_name === "Коктейль", pc = f.elements.pc.checked, beer = d.group_name === "Пиво", keg = beer && !pc;
    f.querySelector("#pourBox").style.display = cock ? "none" : ""; f.querySelector("#recBox").style.display = cock ? "" : "none";
    f.querySelector("#beerMode").style.display = beer ? "" : "none"; f.querySelector("#pcWrap").style.display = beer ? "none" : "";
    f.querySelectorAll("[data-bmode]").forEach((b) => b.classList.toggle("on", (b.dataset.bmode === "pc") === pc));
    f.querySelector("#kegBox").style.display = keg ? "" : "none"; f.querySelector("#bmWrap").style.display = keg ? "none" : "";
    f.querySelector("#pmWrap").style.display = pc ? "none" : "";
    f.querySelector("#pmL").textContent = keg ? "Бокал, мл" : "Порция, мл";
    f.querySelector("#boxW").style.display = keg ? "none" : ""; f.querySelector("#bxL").textContent = pc ? "Штук в коробке (упаковке)" : "Бутылок в коробке";
    f.querySelector("#spL").textContent = pc ? "Цена за штуку, ₸" : keg ? "Цена бокала, ₸" : "Цена порции, ₸";
    f.querySelector("#bcL").textContent = pc ? "Себестоимость штуки, ₸" : keg ? "Цена кеги, ₸" : "Себестоимость бутылки, ₸";
    const pcost = portionCost(d), m = d.sale_price ? Math.round(((d.sale_price - pcost) / d.sale_price) * 100) : 0;
    const useful = num(d.bottle_ml) - num(d.loss_ml);
    f.querySelector("#calc").innerHTML = cock || (!pc && d.portion_ml && d.bottle_ml) || pc ? `${keg ? `Полезный объём: ${litres(useful)} · бокалов: ${fq(Math.floor(useful / num(d.portion_ml || 1)))}<br>` : ""}Себестоимость ${cock ? "коктейля" : pc ? "штуки" : keg ? "бокала (с учётом погрешности)" : "порции"}: <b>${fmt(pcost)}</b>${!pc && !cock && !keg && d.portion_ml ? ` · порций в бутылке: ${fq(d.bottle_ml / d.portion_ml)}` : ""}` : "";
    // похожие позиции
    const qn = d.name.toLowerCase().trim(), sim = qn.length > 1 ? C.products.filter((x) => !x.archived && x.id !== id && x.name.toLowerCase().includes(qn)).slice(0, 6) : [];
    f.querySelector("#sim").innerHTML = sim.length ? '<span class="note" style="width:100%">Уже есть — нажмите, чтобы открыть:</span>' + sim.map((x) => `<button type="button" class="chip" data-sim="${x.id}">${esc(pShort(x))}</button>`).join("") : ""; };
  f.addEventListener("input", upd); f.addEventListener("change", (e) => {
    if (e.target.name === "g" && POUR_DEFAULT[e.target.value] && !id) { f.elements.bm.value = POUR_DEFAULT[e.target.value][0]; f.elements.pm.value = POUR_DEFAULT[e.target.value][1]; f.elements.pc.checked = false; }
    if (e.target.name === "g" && ["Пиво", "Энергетик", "Софт"].includes(e.target.value) && !id) { f.elements.pc.checked = true; f.elements.bm.value = e.target.value === "Пиво" ? 500 : 250; if (e.target.value === "Пиво") f.elements.pm.value = 500; }
    upd(); });
  f.addEventListener("click", (e) => { const sm = e.target.closest("[data-sim]"); if (sm) { closeSheet(); aEditProduct(sm.dataset.sim); }
    const bmd = e.target.closest("[data-bmode]"); if (bmd) { f.elements.pc.checked = bmd.dataset.bmode === "pc"; if (bmd.dataset.bmode === "keg" && !f.elements.pm.value) f.elements.pm.value = 500; upd(); }
    if (e.target.classList.contains("rm")) { e.target.closest(".rc").remove(); upd(); } });
  f.querySelector("#ra").onclick = () => { f.querySelector("#rl").insertAdjacentHTML("beforeend", recipeRow({})); upd(); };
  upd();
}
function aEditSup(id) {
  const x = id ? S.cat.suppliers.find((s) => s.id === id) : { name: "", contact: "" };
  const nP = id ? S.cat.products.filter((p) => !p.archived && p.supplier_id === id).length : 0;
  const f = sheet(id ? "Поставщик" : "Новый поставщик", `<label>Название<input name="n" required value="${esc(x.name)}"></label><label>Контакт<input name="c" value="${esc(x.contact || "")}" placeholder="Телефон, имя менеджера"></label>
    ${id ? `<div class="box" style="background:var(--bg2);margin:8px 0 0"><h3 style="margin-top:0">Прайс-лист</h3><p class="note" style="margin-top:0">Позиций этого поставщика: ${nP}. Загрузите его прайс (Excel .xlsx или CSV) — я сравню цены с вашими позициями, покажу что подорожало и что новое, и обновлю отмеченное.</p>
      <button type="button" class="btn w" data-price>📥 Загрузить прайс</button></div>` : ""}`,
    async (f) => { const d = { name: fv(f, "n"), contact: fv(f, "c") || null }; if (!d.name) return false;
      await q(id ? T("suppliers").update(d).eq("id", id) : T("suppliers").insert({ ...d, created_by: S.me.id })); await loadCatalog(); },
    { del: id && x.created_by === S.me.id ? async () => { await q(T("suppliers").delete().eq("id", id)); await loadCatalog(); } : null, onClose: () => S.view === "catalog" && render() });
  f.querySelector("[data-price]")?.addEventListener("click", () => { closeSheet(); aPriceUpload(id); });
}
/* ============================ загрузка прайса поставщика (Excel / CSV) ============================ */
// чтение xlsx без библиотек: zip → sharedStrings + первый лист
async function readXlsx(buf) {
  const b = new Uint8Array(buf), dv = new DataView(buf); let e = b.length - 22;
  while (e >= 0 && dv.getUint32(e, true) !== 0x06054b50) e--; if (e < 0) throw new Error("Это не Excel-файл (.xlsx)");
  const n = dv.getUint16(e + 10, true); let p = dv.getUint32(e + 16, true); const files = {};
  for (let i = 0; i < n; i++) { const m = dv.getUint16(p + 10, true), cs = dv.getUint32(p + 20, true), nl = dv.getUint16(p + 28, true), xl = dv.getUint16(p + 30, true), cl = dv.getUint16(p + 32, true), lo = dv.getUint32(p + 42, true);
    files[new TextDecoder().decode(b.subarray(p + 46, p + 46 + nl))] = { m, cs, lo }; p += 46 + nl + xl + cl; }
  const get = async (name) => { const f = files[name]; if (!f) return null; const ln = dv.getUint16(f.lo + 26, true), lx = dv.getUint16(f.lo + 28, true), raw = b.subarray(f.lo + 30 + ln + lx, f.lo + 30 + ln + lx + f.cs);
    if (f.m === 0) return new TextDecoder().decode(raw);
    const s = new Blob([raw]).stream().pipeThrough(new DecompressionStream("deflate-raw")); return await new Response(s).text(); };
  const X = (s) => new DOMParser().parseFromString(s, "application/xml"), tags = (d, t) => [...d.getElementsByTagNameNS("*", t)];
  const ss = await get("xl/sharedStrings.xml"), strs = ss ? tags(X(ss), "si").map((si) => tags(si, "t").map((t) => t.textContent).join("")) : [];
  let sheetPath = "xl/worksheets/sheet1.xml";
  const wb = await get("xl/workbook.xml"), rels = await get("xl/_rels/workbook.xml.rels");
  if (wb && rels) { const first = tags(X(wb), "sheet")[0], rid = first?.getAttribute("r:id") || first?.getAttributeNS("http://schemas.openxmlformats.org/officeDocument/2006/relationships", "id");
    const rel = tags(X(rels), "Relationship").find((r) => r.getAttribute("Id") === rid); if (rel) { const t = rel.getAttribute("Target"); sheetPath = t.startsWith("/") ? t.slice(1) : "xl/" + t.replace(/^\.\//, ""); } }
  const sx = await get(sheetPath); if (!sx) throw new Error("В файле не нашёлся лист");
  const col = (r) => { let c = 0; for (const ch of r.replace(/\d+/g, "")) c = c * 26 + ch.charCodeAt(0) - 64; return c - 1; };
  return tags(X(sx), "row").map((row) => { const out = [];
    for (const c of tags(row, "c")) { const t = c.getAttribute("t"), v = tags(c, "v")[0]?.textContent;
      out[col(c.getAttribute("r") || "A")] = t === "s" ? strs[+v] ?? "" : t === "inlineStr" ? tags(c, "t").map((x) => x.textContent).join("") : t === "b" ? v === "1" : v ?? ""; }
    return Array.from(out, (x) => (x == null ? "" : x)); });
}
function readCsv(text) {
  const sep = (text.split("\n")[0].match(/;/g) || []).length >= (text.split("\n")[0].match(/,/g) || []).length ? ";" : ",", rows = []; let row = [], cur = "", qd = false;
  for (let i = 0; i < text.length; i++) { const ch = text[i];
    if (qd) { if (ch === '"' && text[i + 1] === '"') { cur += '"'; i++; } else if (ch === '"') qd = false; else cur += ch; continue; }
    if (ch === '"') qd = true; else if (ch === sep) { row.push(cur); cur = ""; } else if (ch === "\n" || ch === "\r") { if (ch === "\r" && text[i + 1] === "\n") i++; row.push(cur); rows.push(row); row = []; cur = ""; } else cur += ch; }
  if (cur || row.length) { row.push(cur); rows.push(row); } return rows;
}
const VOL_RE = /(\d+(?:[.,]\d+)?)\s*(мл|ml|л|l|литр\w*)(?![а-яa-z])/i;
function volMl(s) { const m = String(s ?? "").match(VOL_RE); if (m) { const v = num(m[1]); return /^(мл|ml)$/i.test(m[2]) ? v : Math.round(v * 1000); }
  const v = num(s); return !v ? null : v < 50 ? Math.round(v * 1000) : v; } // «0,7» — литры, «700» — мл
const normName = (s) => String(s ?? "").toLowerCase().replace(/ё/g, "е").replace(VOL_RE, " ").replace(/[^a-zа-яәғқңөұүһі0-9]+/g, " ").replace(/\b(бут|бутылка|ст|стекло|ж б|жб|банка|пэт|кега)\b/g, " ").replace(/\s+/g, " ").trim();
function guessGroup(...ss) { const s = ss.join(" ").toLowerCase();
  if (/энерг|red ?bull|burn|gorilla|adrenalin|monster|flash/.test(s)) return "Энергетик";
  if (/пиво|beer|лагер|эль\b|ipa|сидр|carlsberg|heineken|corona|kronenbourg|tuborg|stella|hoegaarden|балтика|шымкент|derbes|efes/.test(s)) return "Пиво";
  if (/вин|шампан|игрист|просекко|prosecco|brut|asti|мартини|martini|cava/.test(s)) return "Вино";
  if (/вода|сок|кола|cola|тоник|tonic|спрайт|sprite|лимонад|софт|fanta|фанта|schweppes|швепс|pepsi|пепси|газир|сироп|морс/.test(s)) return "Софт";
  return "Крепкий алкоголь"; }
function priceCols(rows) {
  const H = (c) => String(c ?? "").toLowerCase();
  for (let i = 0; i < Math.min(rows.length, 25); i++) { const r = rows[i].map(H);
    const name = r.findIndex((c) => /наимен|назван|товар|позици|продук|номенклат|артикул и|бренд/.test(c));
    const prices = r.map((c, k) => [c, k]).filter(([c]) => /цена|стоим|прайс|₸|тенге|тг\b|price/.test(c) && !/розн|рекоменд/.test(c));
    if (name < 0 || !prices.length) continue;
    const unit = prices.find(([c]) => /шт|бут|ед|единиц/.test(c) && !/короб|ящик|упак/.test(c)) || prices.find(([c]) => !/короб|ящик|упак|блок/.test(c)) || prices[0];
    const boxP = prices.find(([c]) => /короб|ящик|упак|блок/.test(c) && c !== unit[0]);
    const f = (re, ex) => r.findIndex((c, k) => re.test(c) && (!ex || !ex.test(c)) && k !== name && k !== unit[1]);
    return { head: i, name, price: unit[1], boxPrice: boxP ? boxP[1] : -1, vol: f(/объ[её]м|литраж|[её]мкост|тара|^мл|^л$|литр/), box: f(/в короб|в ящик|в упак|кратн|короб|ящик|упаков|блок/, /цена|стоим/), grp: f(/катег|групп|^вид|раздел|тип/) };
  }
  return null;
}
function parsePrice(rows, supId) {
  const c = priceCols(rows); if (!c) throw new Error("Не нашёл колонки «Наименование» и «Цена» — проверьте шапку таблицы");
  const items = [], skipped = []; let section = "";
  for (const r of rows.slice(c.head + 1)) {
    const name = String(r[c.name] ?? "").trim(), rawP = r[c.price], filled = r.filter((x) => String(x ?? "").trim()).length;
    if (!name) continue;
    let price = num(rawP), box = c.box >= 0 ? Math.round(num(r[c.box])) || null : null;
    if (!price && c.boxPrice >= 0 && num(r[c.boxPrice]) && box) price = num(r[c.boxPrice]) / box;
    if (!price) { if (filled <= 2 && name.length < 60) section = name; else skipped.push(name); continue; }
    const ml = (c.vol >= 0 && volMl(r[c.vol])) || volMl(name.match(VOL_RE)?.[0]) || null;
    const grp = GROUPS.includes(r[c.grp]) ? r[c.grp] : guessGroup(c.grp >= 0 ? r[c.grp] : "", section, name);
    items.push({ name: name.replace(VOL_RE, "").replace(/\s{2,}/g, " ").replace(/[\s,·-]+$/, "").trim(), full: name, ml, price: Math.round(price * 100) / 100, box, grp, key: normName(name) });
  }
  // сопоставление с позициями бара
  const P = S.cat.products.filter((p) => !p.archived && p.group_name !== "Коктейль");
  for (const it of items) {
    const same = P.filter((p) => normName(p.name) === it.key && (!it.ml || !num(p.bottle_ml) || Math.abs(num(p.bottle_ml) - it.ml) < 1));
    const near = same.length ? [] : P.filter((p) => { const k = normName(p.name); return k.length > 2 && it.key.length > 2 && (k.includes(it.key) || it.key.includes(k)) && (!it.ml || Math.abs(num(p.bottle_ml) - it.ml) < 1); });
    const m = same.find((p) => p.supplier_id === supId && p.created_by === S.me.id) || same.find((p) => p.created_by === S.me.id) || same[0] || (near.length === 1 ? near[0] : null);
    it.p = m || null; it.near = !same.length && !!m;
    if (!m) it.st = "new";
    else if (m.created_by !== S.me.id) it.st = "foreign";
    else if (m.supplier_id && m.supplier_id !== supId) it.st = it.price < num(m.bottle_cost) - 0.5 ? "upd" : "other";
    else if (Math.abs(num(m.bottle_cost) - it.price) < 0.5) it.st = "same";
    else it.st = "upd";
  }
  return { items, skipped, cols: c };
}
function aPriceUpload(supId) {
  const C = S.cat, sups = (C?.suppliers || []).filter((x) => !x.is_warehouse), last = supId || S.lastPriceSup || sups[0]?.id || "";
  const f = sheet("Загрузить прайс поставщика", `<p class="note" style="margin-top:0">Файл Excel (.xlsx) или CSV — как прислал поставщик. Нужны колонки «Наименование» и «Цена»; объём, штук в коробке и разделы подхвачу сам.</p>
    <label>Поставщик<select name="s">${opts(sups.map((x) => [x.id, x.name]), last)}<option value="">+ Новый поставщик</option></select></label>
    <label id="nsW" style="display:${sups.length ? "none" : ""}">Название нового поставщика<input name="ns" placeholder="Например, Алкомаркет"></label>
    <button type="button" class="btn p w" data-pick style="margin-top:8px">📥 Выбрать файл</button>
    <p class="note">Дальше покажу, что подорожало, что подешевело и что новое — вы отметите, что обновить. Цены продажи в мероприятиях не меняются.</p>`, null);
  const sync = () => (f.querySelector("#nsW").style.display = fv(f, "s") ? "none" : ""); f.elements.s.onchange = sync; sync();
  f.querySelector("[data-pick]").onclick = () => {
    const sid = fv(f, "s"), nn = fv(f, "ns"); if (!sid && !nn) return toast("Выберите поставщика или впишите название");
    pickFile(".xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv", async (file) => {
      try { let id = sid;
        if (!id) { const [s] = await q(T("suppliers").insert({ name: nn, created_by: S.me.id }).select()); id = s.id; await loadCatalog(); }
        S.lastPriceSup = id; const rows = /\.csv$/i.test(file.name) ? readCsv(await file.text()) : await readXlsx(await file.arrayBuffer());
        closeSheet(); supPriceSheet(S.cat.suppliers.find((x) => x.id === id), parsePrice(rows, id), file.name); } catch (e) { toast(e.message || "Не удалось прочитать файл"); } });
  };
}
function pickFile(accept, cb) {
  const inp = document.createElement("input"); inp.type = "file"; inp.accept = accept; inp.style.display = "none"; document.body.appendChild(inp);
  inp.onchange = () => { const file = inp.files[0]; inp.remove(); if (file) cb(file); }; inp.click();
}
function supPriceSheet(sup, R, fname) {
  const it = R.items, cnt = (s) => it.filter((x) => x.st === s).length, pct = (a, b) => (b ? Math.round(((a - b) / b) * 100) : 0);
  const sg = (v) => (v > 0 ? "+" : v < 0 ? "−" : "") + fmt(Math.abs(v));
  const row = (x, i) => { const old = x.p ? num(x.p.bottle_cost) : 0, d = pct(x.price, old), dv = x.price - old, other = x.p && x.p.supplier_id && x.p.supplier_id !== sup.id;
    const tag = x.st === "new" ? '<span class="pill g">новая</span>' : x.st === "upd" ? `<span class="pill ${dv > 0 ? "w" : "g"}">${sg(dv)} · ${d > 0 ? "+" : d < 0 ? "−" : ""}${Math.abs(d)}%</span>` : x.st === "foreign" ? '<span class="pill">чужая</span>' : x.st === "other" ? `<span class="pill">${dv > 0.5 ? `дороже на ${fmt(dv)} · ${d}%` : "та же цена"}</span>` : '<span class="pill">без изменений</span>';
    const sub = x.st === "new" ? `${x.grp}${x.ml ? " · " + (x.ml >= 10000 ? "кега " : "") + litres(x.ml) : " · объём не указан"}${x.box ? ` · в коробке ${x.box}` : ""}`
      : `было ${fmt(old)}${x.st === "upd" || x.st === "other" ? ` → станет ${fmt(x.price)}` : ""}${other ? ` у «${esc(supName(x.p.supplier_id))}»` : ""}${x.near ? ` · похоже на «${esc(pShort(x.p))}»` : ""}${x.st === "foreign" ? " · создал другой человек — будет ваша копия" : ""}`;
    return `<label class="it st" style="gap:10px;align-items:flex-start"><input type="checkbox" data-i="${i}"${x.st === "upd" || x.st === "new" ? " checked" : ""}${x.st === "same" ? " disabled" : ""} style="margin-top:4px">
      <span class="l"><b>${esc(x.name)}${x.ml && x.st !== "new" ? ` ${litres(x.ml)}` : ""}</b> ${tag}<small>${sub}</small></span><span class="r">${fmt(x.price)}</span></label>`; };
  const sect = (st, title) => { const xs = it.map((x, i) => [x, i]).filter(([x]) => x.st === st); return xs.length ? `<h3 style="margin:14px 0 4px">${title} · ${xs.length}</h3>${xs.map(([x, i]) => row(x, i)).join("")}` : ""; };
  const f = sheet(`Прайс «${sup.name}»`, `<p class="note" style="margin-top:0">${esc(fname)} · распознано позиций: ${it.length}${R.skipped.length ? ` · без цены пропущено: ${R.skipped.length}` : ""}</p>
    ${kpis([["Цена изменится", String(cnt("upd"))], ["Новые", String(cnt("new"))], ["Без изменений", String(cnt("same"))]])}
    ${(() => { const up = it.filter((x) => x.st === "upd"), ups = up.filter((x) => x.price > num(x.p.bottle_cost)), dn = up.filter((x) => x.price < num(x.p.bottle_cost));
      return up.length ? `<p class="note" style="margin-top:0">${ups.length ? `Подорожало ${ups.length} — в среднем на ${pct(ups.reduce((s, x) => s + x.price, 0), ups.reduce((s, x) => s + num(x.p.bottle_cost), 0))}%` : ""}${ups.length && dn.length ? " · " : ""}${dn.length ? `подешевело ${dn.length} — в среднем на ${Math.abs(pct(dn.reduce((s, x) => s + x.price, 0), dn.reduce((s, x) => s + num(x.p.bottle_cost), 0)))}%` : ""}. Суммы — за бутылку / штуку.</p>` : ""; })()}
    <label class="chk"><input type="checkbox" name="def" checked> Сделать «${esc(sup.name)}» поставщиком по умолчанию для отмеченных позиций</label>
    ${sect("upd", "Цена изменится")}${sect("new", "Новые позиции")}${sect("other", "У текущего поставщика дешевле или так же")}${sect("foreign", "Чужие позиции")}${sect("same", "Без изменений")}
    ${R.skipped.length ? `<p class="note">Пропущены (нет цены): ${esc(R.skipped.slice(0, 8).join(", "))}${R.skipped.length > 8 ? "…" : ""}</p>` : ""}
    <p class="note">Новые позиции добавятся в «Позиции бара» с порцией по умолчанию (крепкое 50 мл, вино 150 мл, пиво и энергетики — штуками). Проверьте их после загрузки. Цена продажи в мероприятиях не меняется.</p>`,
    async (f) => { const pick = [...f.querySelectorAll("[data-i]:checked")].map((c) => it[+c.dataset.i]), def = f.elements.def.checked; if (!pick.length) return toast("Ничего не отмечено"), false;
      let u = 0, n = 0;
      for (const x of pick) {
        if (x.st === "upd" || x.st === "other") { await q(T("products").update({ bottle_cost: x.price, ...(def ? { supplier_id: sup.id } : {}), ...(x.box ? { box_qty: x.box } : {}) }).eq("id", x.p.id)); u++; continue; }
        const base = x.st === "foreign" ? x.p : null, g = base?.group_name || x.grp, keg = g === "Пиво" && num(x.ml) >= 10000;
        const pour = base ? { bottle_ml: base.bottle_ml, portion_ml: base.portion_ml, loss_ml: base.loss_ml } : keg ? { bottle_ml: x.ml, portion_ml: 500, loss_ml: 0 } : POUR_DEFAULT[g] ? { bottle_ml: x.ml || POUR_DEFAULT[g][0], portion_ml: POUR_DEFAULT[g][1] } : { bottle_ml: x.ml || null, portion_ml: null };
        await q(T("products").insert({ group_name: g, name: base?.name || x.name, ...pour, bottle_cost: x.price, sale_price: base?.sale_price || 0, box_qty: x.box || base?.box_qty || null, supplier_id: def || !base ? sup.id : base.supplier_id, recipe: [], is_private: false, created_by: S.me.id })); n++; }
      await loadCatalog(); toast(`Готово: обновлено ${u}, добавлено ${n}`); },
    { saveText: "Загрузить отмеченные", onClose: () => (S.view === "catalog" || S.view === "event") && render() });
  return f;
}
function vWarehouse() {
  const W = S.wh, full = W.full.filter((r) => num(r.bottles) > 0), open = W.open.filter((o) => o.status === "stock"), onBar = W.open.filter((o) => o.status === "bar");
  const val = full.reduce((s, r) => s + num(r.bottles) * num(r.cost ?? prod(r.product_id)?.bottle_cost), 0) + open.reduce((s, o) => s + moveCost({ product_id: o.product_id, qty: o.ml }), 0);
  return `<div class="head"><h1>Мой склад</h1><div class="sub">Работает как поставщик: взятое на мероприятие проект оплачивает по себестоимости.</div></div>
  ${kpis([["Целых бутылок", fq(full.reduce((s, r) => s + num(r.bottles), 0))], ["Открытых", open.length], ["Стоимость склада", fmt(val)], ["Открытых на барах сейчас", onBar.length]])}
  <div class="row2"><button class="btn p" data-a="whIn">+ Пополнить склад</button><button class="btn" data-a="whOpen">+ Открытая бутылка</button></div>
  <p class="note" style="padding:0 4px 8px">Склад пополняется закупом у поставщиков, начальным остатком или корректировкой, а также автоматически — остатками с мероприятий (полные бутылки и открытые с номерами).</p>
  <div class="box"><h2>Целые бутылки и кеги</h2>${full.map((r) => { const p = prod(r.product_id); return `<div class="it st"><span class="l">${esc(pShort(p))}<small>${esc(p?.group_name || "")} · ${fmt(r.cost ?? p?.bottle_cost)} за ${unitWord(p)}.</small></span><span class="r"><b>${fq(r.bottles)}</b> ${unitWord(p)}</span></div>`; }).join("") || '<div class="empty">Пусто. Зафиксируйте, что сейчас лежит на складе.</div>'}</div>
  <div class="box"><h2>Открытые бутылки</h2>${[...open, ...onBar].map((o) => { const p = prod(o.product_id);
    return `<div class="it" data-a="whBottle" data-id="${o.number}"><span class="l"><b>№${o.number}</b> · ${esc(pShort(p))}${o.status === "bar" ? ' <span class="pill w">на баре</span>' : ""}<small>${fq(o.ml)} мл${isPour(p) ? ` · ${fq(o.ml / num(p.portion_ml))} порц.` : ""}</small></span><span class="r">›</span></div>`; }).join("") || '<div class="empty">Нет открытых бутылок</div>'}</div>
  <div class="box"><h2>Записи прихода</h2>${W.moves.map((m) => `<div class="it" data-a="whDel" data-id="${m.id}"><span class="l">${esc(pShort(prod(m.product_id)))}<small>${{ initial: "начальный остаток", purchase: "закуп", adjust: "корректировка" }[m.kind]}${m.supplier_id ? " · " + esc(supName(m.supplier_id)) : ""} · ${ftime(m.created_at)}${m.note ? " · " + esc(m.note) : ""}</small></span><span class="r">${fq(m.bottles)} бут<small>${fmt(m.bottle_cost)}</small></span></div>`).join("") || '<div class="empty">—</div>'}</div>`;
}
const prodOpts = (filter, sel) => opts(S.cat.products.filter((p) => !p.archived && (filter ? filter(p) : true)).map((p) => [p.id, pLabel(p)]), sel);
function aWhIn() {
  const f = sheet("Пополнить мой склад", `<label>Что это<select name="k">${opts([["purchase", "Закуп у поставщика"], ["initial", "Начальный остаток"], ["adjust", "Корректировка (можно минус)"]])}</select></label>
  <label id="suW">Поставщик<select name="su"><option value="">—</option>${opts(S.cat.suppliers.filter((x) => !x.is_warehouse).map((x) => [x.id, x.name]))}</select></label>
  <div id="lines"></div><button type="button" class="btn s" id="addLine">+ Ещё позиция</button>
  <label>Заметка<input name="n" placeholder="Например, накладная №…"></label>`,
    async (f) => { const lines = readLines(f); if (!lines.length) return toast("Ничего не внесено"), false; const k = fv(f, "k");
      await q(T("warehouse_moves").insert(lines.map(({ p, units, cost }) => ({ warehouse_id: S.cat.wh, product_id: p.id, bottles: units, bottle_cost: cost, kind: k,
        supplier_id: k === "purchase" ? fv(f, "su") || p.supplier_id || null : null, note: fv(f, "n") || null, created_by: S.me.id })))); toast(`Добавлено позиций: ${lines.length}`); }, { saveText: "Добавить на склад" });
  bindLines(f, {});
  const setK = () => { f.querySelector("#suW").style.display = fv(f, "k") === "purchase" ? "" : "none"; }; f.elements.k.addEventListener("change", setK); setK();
}
const fracButtons = `<div class="chips">${[["¼", 0.25], ["½", 0.5], ["¾", 0.75], ["почти полная", 0.9], ["пустая", 0]].map(([l, v]) => `<button type="button" class="chip" data-frac="${v}">${l}</button>`).join("")}</div>`;
function bindFrac(f, pid) { f.addEventListener("click", (e) => { const b = e.target.closest("[data-frac]"); if (!b) return; const p = prod(typeof pid === "function" ? pid() : pid); if (p) f.elements.ml.value = Math.round(num(p.bottle_ml) * num(b.dataset.frac)); }); }
function aWhOpen() {
  const f = sheet("Открытая бутылка на склад", `<label>Позиция<select name="p">${prodOpts(isPour)}</select></label>
  <label>Осталось, мл<input name="ml" inputmode="decimal" required></label>${fracButtons}<p class="note">Приложение выдаст номер — напишите его на бутылке.</p>`,
    async (f) => { const ml = num(fv(f, "ml")); if (!ml) return false; const n = await rpc("add_open_bottle", { p_product: fv(f, "p"), p_ml: ml }); setTimeout(() => showNumber(n), 300); }, { saveText: "Получить номер" });
  bindFrac(f, () => fv(f, "p"));
}
function showNumber(n, text = "Напишите этот номер маркером на бутылке.") { sheet("Номер бутылки", `<p class="big" style="font-size:64px;text-align:center;margin:10px 0">№${n}</p><p style="text-align:center">${text}</p>`, null); haptic("success"); }
function aWhBottle(n) {
  const o = S.wh.open.find((x) => String(x.number) === String(n)); if (!o) return; const p = prod(o.product_id);
  const f = sheet(`Бутылка №${o.number}`, `<p>${esc(pLabel(p))}</p>${o.status === "bar" ? '<p class="note">Сейчас на баре — остаток внесёт бармен при закрытии.</p>' : `<label>Осталось, мл<input name="ml" inputmode="decimal" value="${esc(o.ml)}"></label>${fracButtons}`}`,
    o.status === "bar" ? null : async (f) => { const ml = num(fv(f, "ml")); await q(T("open_bottles").update({ ml, status: ml > 0 ? "stock" : "empty", updated_at: new Date().toISOString() }).eq("id", o.id)); });
  bindFrac(f, o.product_id);
}

/* ============================ проект ============================ */
async function loadProject(pid) {
  const [proj, events, members, invites, cats, wallets, profiles, promos, batches, tpls, people, staff] = await Promise.all([
    q(T("projects").select("*").eq("id", pid).single()),
    q(T("events").select("*").eq("project_id", pid).order("date", { ascending: false, nullsFirst: false })),
    q(T("members").select("*").eq("project_id", pid)),
    q(T("invites").select("*").eq("project_id", pid).gt("expires_at", new Date().toISOString())),
    q(T("categories").select("*").eq("project_id", pid).order("sort").order("name")),
    q(T("wallets").select("*").eq("project_id", pid).order("name")),
    q(T("profiles").select("id,name,username")),
    q(T("promos").select("id,name,event_id,total_limit,events!inner(name,project_id)").eq("events.project_id", pid)),
    rpc("card_batches", { p_project: pid }),
    q(T("deduction_templates").select("*").eq("project_id", pid)),
    q(T("people").select("*").order("name")).catch(() => []), q(T("staff").select("*").eq("project_id", pid).order("created_at")).catch(() => []),
  ]);
  const P = { proj, events, members, invites, cats, wallets, promos, batches, tpls, people, staff, names: Object.fromEntries(profiles.map((p) => [p.id, p.name || (p.username ? "@" + p.username : "Без имени")])) };
  await loadOffers(P);
  P.owner = proj.owner_id === S.me.id;
  P.full = P.owner || members.some((m) => m.user_id === S.me.id && !m.event_id && m.role === "partner");
  return P;
}
async function loadOffers(P) {
  try { [P.offers, P.lineup] = await Promise.all([q(T("offers").select("*").eq("project_id", P.proj.id).order("updated_at", { ascending: false })), q(T("lineup").select("*"))]); }
  catch { P.offers = P.offers || []; P.lineup = P.lineup || []; }
}
const nm = (id) => (id ? S.P?.names[id] || "…" : "—");
async function openProject(pid, tab) {
  stopLive(); S.view = "project"; S.pid = pid; S.eid = null; if (tab) S.ptab = tab;
  [S.P] = await Promise.all([loadProject(pid), loadCatalog()]); render();
}
function vProject() {
  const P = S.P, tabs = [["events", "Мероприятия"], ...(P.full ? [["team", "Штат"], ["dict", "Справочники"], ["cards", "Карточки"]] : [])];
  if (!tabs.some((t) => t[0] === S.ptab)) S.ptab = "events";
  const body = { events: pEvents, team: pTeam, dict: pDict, cards: pCards }[S.ptab]();
  return `<div class="head"><h1>${esc(P.proj.name)}</h1><div class="sub">${P.owner ? "Вы владелец" : P.full ? "Вы партнёр проекта" : "Вы участник"}</div></div>
  <nav class="tabs">${tabs.map(([k, l]) => `<button class="tab${S.ptab === k ? " on" : ""}" data-a="ptab" data-id="${k}">${l}</button>`).join("")}</nav>${body}`;
}
function pEvents() {
  const P = S.P;
  return `<div class="box">${P.events.length ? P.events.map((e) => `<div class="it" data-a="event" data-id="${e.id}"><span class="l"><b>${esc(e.name)}</b><small>${esc(fdate(e.date))}${e.status === "closed" ? " · закрыто" : ""}</small></span><span class="r">›</span></div>`).join("")
    : '<div class="empty">Мероприятий пока нет.</div>'}</div>${P.full ? '<button class="btn p w" data-a="newEvent">+ Мероприятие</button>' : ""}${P.owner ? '<button class="btn d w" data-a="delProject" style="margin-top:24px">Удалить проект целиком</button>' : ""}`;
}
function aDelProject() {
  const P = S.P, n = P.proj.name;
  sheet("Удалить проект", `<p class="note" style="color:var(--warn)">Будет удалено всё: мероприятия (${P.events.length}), сметы, расходы, доходы, бары и склад мероприятий, QR, приглашения, команда проекта. Вернуть нельзя.</p>
  <label>Для подтверждения впишите название проекта: <b>${esc(n)}</b><input name="c" autocomplete="off"></label>`,
    async (f) => { if (fv(f, "c") !== n.trim()) return toast("Название не совпадает"), false;
      await q(T("projects").delete().eq("id", P.proj.id)); S.view = "home"; S.pid = S.eid = null; S.P = null; toast("Проект удалён"); }, { saveText: "Удалить навсегда" });
}
function memberGroups(ms) {
  const g = new Map();
  for (const m of ms) { const k = m.user_id + "|" + (m.event_id || ""); if (!g.has(k)) g.set(k, []); g.get(k).push(m); }
  return [...g.values()];
}
function memberLine(rows) {
  const P = S.P, m0 = rows[0], ev = m0.event_id ? P.events.find((e) => e.id === m0.event_id) : null, scope = [];
  const has = (r) => rows.some((m) => m.role === r), barRows = rows.filter((m) => ["manager", "bartender", "bar_lead"].includes(m.role));
  const mc = [...new Set(rows.filter((m) => m.role === "manager").flatMap((m) => m.categories))];
  if (mc.length) scope.push(P.cats.filter((c) => mc.includes(c.id)).map((c) => c.name).join(", "));
  if (has("chef")) scope.push("все бары, заявки");
  if (barRows.length) scope.push(barRows.some((m) => m.bars_all) ? "все бары" : [...new Set(barRows.flatMap((m) => m.bar_names))].join(", ") || "бары не назначены");
  const fn = [...new Set(rows.filter((m) => m.role === "project").flatMap((m) => m.funcs || []))];
  if (has("project")) scope.push(fn.length ? fn.map((f) => (FUNCS[f] || f).split(":")[0]).join(", ") : "функции не выбраны");
  return `<div class="it" data-a="editMember" data-id="${m0.id}"><span class="l"><b>${esc(nm(m0.user_id))}</b><small>${rows.map((m) => ROLES[m.role] || m.role).join(" + ")} · ${ev ? esc(ev.name) : "весь проект"}${scope.length ? " · " + esc(scope.join(" · ")) : ""}</small></span><span class="r">›</span></div>`;
}
const GRP = [["org", "Организатор и партнёры"], ["bar", "Бар"], ["door", "Входная группа"], ["music", "Музыкальный продюсер"], ["promo", "Промоутеры"], ["project", "Проджекты"], ["media", "Медиа из базы"], ["artist", "Артисты из базы"]];
const GRP_KIND = { org: "организатор / партнёр", bar: "шеф-бар / бармен", door: "главный / волонтёр", music: "музыкальный продюсер", promo: "промоутер", project: "проджект", media: "из общей базы медиа", artist: "из общей базы артистов" };
const GRP_ROLES = { org: ["partner"], bar: ["bartender"], door: ["cashier"], music: ["music"], media: [], promo: ["promoter"], project: ["project"], artist: [] };
const grpName = (g) => GRP.find((x) => x[0] === g)?.[1] || g;
const personOf = (id) => (S.P.people || []).find((p) => p.id === id);
function staffScope(rows) {
  const P = S.P, scope = [], has = (r) => rows.some((m) => m.roles.includes(r));
  const mc = [...new Set(rows.filter((m) => m.roles.includes("manager")).flatMap((m) => m.categories))];
  if (mc.length) scope.push(P.cats.filter((c) => mc.includes(c.id)).map((c) => c.name).join(", "));
  if (has("chef")) scope.push("все бары, заявки");
  const br = rows.filter((m) => m.roles.some((r) => ["manager", "bartender", "bar_lead"].includes(r)));
  if (br.length) scope.push(br.some((m) => m.bars_all) ? "все бары" : [...new Set(br.flatMap((m) => m.bar_names))].join(", ") || "бары не назначены");
  const fn = [...new Set(rows.filter((m) => m.roles.includes("project")).flatMap((m) => m.funcs || []))];
  if (has("project")) scope.push(fn.length ? fn.map((f) => (FUNCS[f] || f).split(":")[0]).join(", ") : "функции не выбраны");
  return scope;
}
function staffLine(st, extra = "") {
  const pe = personOf(st.person_id), sc = staffScope([st]);
  return `<div class="it" data-a="editStaff" data-id="${st.id}"><span class="l"><b>${esc(pe?.name || "?")}</b>${pe && !pe.user_id ? ' <span class="pill w">ждёт аккаунт</span>' : ""}<small>${st.roles.length ? st.roles.map((r) => ROLES[r] || r).join(" + ") : "без доступа к приложению"}${sc.length ? " · " + esc(sc.join(" · ")) : ""}${extra}</small></span><span class="r">›</span></div>`;
}
function pTeam() {
  const P = S.P, main = P.staff.filter((x) => !x.event_id), order = (x) => GRP.findIndex((g) => g[0] === personOf(x.person_id)?.grp);
  const legacy = P.members.filter((m) => !m.derived);
  return `${vDeals(null, P.proj.id)}<div class="box"><div class="bh"><h2>Штат проекта</h2></div>
  <div class="it st"><span class="l"><b>${esc(nm(P.proj.owner_id))}</b><small>Владелец</small></span></div>
  ${[...main].sort((a, b) => order(a) - order(b)).map((x) => staffLine(x)).join("")}</div>
  <button class="btn p w" data-a="addStaff">+ В штат из базы «Люди»</button>
  <p class="note" style="padding:8px 4px">Штат — основная команда. Он сам добавляется в каждое новое мероприятие; внутри мероприятия любого можно заменить, а временных — добавить. Людей заводят на главной в разделе «Люди».</p>
  ${legacy.length ? `<div class="box"><h2>Приглашены ссылкой, вне базы</h2>${memberGroups(legacy).map(memberLine).join("")}</div>` : ""}
  ${P.invites.length ? `<div class="box"><h2>Активные приглашения</h2>${P.invites.map((i) => `<div class="it" data-a="showInvite" data-id="${i.code}"><span class="l">${i.person_id ? esc(personOf(i.person_id)?.name || "Человек из базы") : [i.role, ...(i.extra_roles || [])].map((r) => ROLES[r]).join(" + ")}${i.note ? " · " + esc(i.note) : ""}<small>${i.event_id ? esc(P.events.find((e) => e.id === i.event_id)?.name || "") : "весь проект"} · осталось ${i.uses_left}</small></span><span class="r">›</span></div>`).join("")}</div>` : ""}
  <button class="btn w" data-a="invite">Пригласить вручную (без базы)</button>`;
}
function aAddStaff(evId, replaceId) {
  const P = S.P, ev = typeof evId === "string" && evId ? evId : null, rep = replaceId ? P.staff.find((x) => x.id === replaceId) : null;
  const taken = new Set(P.staff.filter((x) => (x.event_id || null) === ev).map((x) => x.person_id));
  const avail = (P.people || []).filter((p) => !taken.has(p.id));
  if (!avail.length) return toast("Сначала добавьте людей: главная → Люди");
  const first = avail[0];
  const f = sheet(rep ? `Заменить: ${personOf(rep.person_id)?.name || ""}` : ev ? "Добавить на мероприятие" : "Добавить в штат",
    `<label>Кто<select name="pp">${opts(avail.map((p) => [p.id, `${p.name} · ${grpName(p.grp)}`]), first.id)}</select></label>` + memberForm({ roles: rep ? rep.roles : GRP_ROLES[first.grp] || [], categories: rep?.categories || [], bar_names: rep?.bar_names || [], bars_all: rep?.bars_all, funcs: rep?.funcs || [] }, false, null, true),
    async (g) => { const { roles, event_id, ...r } = readMember(g); const pid = fv(g, "pp"); if (!pid) return false;
      await q(T("staff").insert({ ...r, roles, project_id: P.proj.id, event_id: ev, person_id: pid, replaces: rep ? rep.id : null })); }, { saveText: rep ? "Заменить" : "Добавить" });
  if (!rep) f.elements.pp.onchange = () => { const pe = personOf(f.elements.pp.value); f.querySelectorAll("[name=role]").forEach((c) => { c.checked = (GRP_ROLES[pe?.grp] || []).includes(c.value); }); };
}
function aEditStaff(id) {
  const P = S.P, st = P.staff.find((x) => x.id === id); if (!st) return; const pe = personOf(st.person_id);
  const f = sheet(pe?.name || "Штат", (pe && !pe.user_id ? '<button type="button" class="btn w" data-inv style="margin-bottom:10px">🔗 Ссылка-приглашение (аккаунта ещё нет)</button>' : "") + memberForm(st, false, null, true),
    async (g) => { const { roles, event_id, ...r } = readMember(g); await q(T("staff").update({ ...r, roles }).eq("id", id)); },
    { saveText: "Сохранить", del: async () => q(T("staff").delete().eq("id", id)) });
  const b = f.querySelector("[data-inv]"); if (b) b.onclick = () => personInvite(pe.id, P.proj.id);
  if (st.replaces) f.querySelector(".sb").insertAdjacentHTML("afterbegin", '<p class="note">Это замена основного участника. «Удалить» вернёт основного на это мероприятие.</p>');
}
async function personInvite(personId, projectId) {
  const pe = (S.P?.people || S.ppl || []).find((p) => p.id === personId); if (!pe) return;
  const mk = async (pid) => { const [i] = await q(T("invites").insert({ project_id: pid, role: "cashier", person_id: personId, uses_left: 1, created_by: S.me.id }).select());
    closeSheet(); setTimeout(() => sheet(`Ссылка для ${pe.name}`, linkBlock(`https://t.me/${BOT_USERNAME}?start=inv_${i.code}`, `Приглашение в приложение · ${pe.name}`) + '<p class="note">Человек откроет ссылку, и приложение привяжет его аккаунт. Доступ он получит по штату проекта. Действует 7 дней.</p>', null), 250); };
  if (projectId) return mk(projectId).catch(() => {});
  const ps = await q(T("projects").select("id,name").eq("owner_id", S.me.id)); if (!ps.length) return toast("Сначала создайте проект");
  if (ps.length === 1) return mk(ps[0].id).catch(() => {});
  sheet("В какой проект приглашаем?", `<label>Проект<select name="pj">${opts(ps.map((p) => [p.id, p.name]))}</select></label>`, async (g) => { await mk(fv(g, "pj")); return false; }, { saveText: "Создать ссылку" });
}
/* ----- медиа и артисты: общая база для всех пользователей ----- */
const PRO = { media: { title: "Медиа", acts: ["Фотограф", "Видеограф", "SMM"], one: "анкета медиа" }, artist: { title: "Артисты", acts: ["DJ", "VJ", "MC", "Артист", "Live Band"], one: "анкета артиста" } };
const BK_ST = { new: "ждёт ответа", accepted: "принят", declined: "отказ", chat: "готов(а) к чату" };
async function openPros(k) { stopLive(); S.view = "pros"; if (k) { S.pkind = k; S.pact = ""; }
  [S.pros, S.bk] = await Promise.all([q(T("pro_profiles").select("*").order("alias")), q(T("bookings").select("*").order("created_at", { ascending: false }).limit(60)).catch(() => [])]);
  S.of = await q(T("offers").select("*").order("updated_at", { ascending: false }).limit(80)).catch(() => []); render(); }
async function avatarImage(file) {
  const url = URL.createObjectURL(file);
  try { const img = await new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = url; });
    const m = Math.min(img.width, img.height), c = document.createElement("canvas"); c.width = c.height = 256;
    c.getContext("2d").drawImage(img, (img.width - m) / 2, (img.height - m) / 2, m, m, 0, 0, 256, 256); return c.toDataURL("image/jpeg", 0.78); } finally { URL.revokeObjectURL(url); }
}
const avatar = (x, big) => x.photo ? `<img class="av${big ? " big" : ""}" src="${esc(x.photo)}" alt="">` : `<span class="av${big ? " big" : ""}">${esc((x.alias || "?").trim().slice(0, 1).toUpperCase())}</span>`;
const parseWorks = (t) => String(t || "").split("\n").map((l) => l.trim()).filter(Boolean).slice(0, 6).map((l) => { const [a, ...b] = l.split("|"); return b.length ? { t: a.trim(), u: b.join("|").trim() } : /^https?:\/\//i.test(a.trim()) ? { t: "", u: a.trim() } : { t: a.trim(), u: "" }; });
const worksText = (w) => (w || []).map((x) => (x.u ? (x.t ? x.t + " | " + x.u : x.u) : x.t)).join("\n");
function vPros() {
  const k = S.pkind || "media", C = PRO[k], all = (S.pros || []).filter((x) => x.kind === k), mine = all.filter((x) => x.user_id === S.me.id);
  const myIds = new Set((S.pros || []).filter((x) => x.user_id === S.me.id).map((x) => x.id)), bk = S.bk || [];
  const inc = bk.filter((b) => myIds.has(b.profile_id)), out = bk.filter((b) => b.from_user === S.me.id), newN = inc.filter((b) => b.status === "new").length;
  const act = S.pact || "", qs = (S.pq || "").toLowerCase(), list = all.filter((x) => x.user_id !== S.me.id && (!act || x.activities.includes(act)) && (!qs || `${x.alias} ${x.activities.join(" ")}`.toLowerCase().includes(qs)));
  const card = (x, own) => `<div class="it" data-a="${own ? "editPro" : "viewPro"}" data-id="${x.id}">${avatar(x)}<span class="l"><b>${esc(x.alias)}</b><small>${esc(x.activities.join(" · ") || "сфера не указана")}</small></span><span class="r">›</span></div>`;
  const alias = (id) => (S.pros || []).find((x) => x.id === id)?.alias || "анкета";
  const bkLine = (b, inbox) => `<div class="it" data-a="${inbox ? "bkIn" : "bkOut"}" data-id="${b.id}"><span class="l"><b>${inbox ? esc(b.from_name || "Заказчик") + " → " + esc(alias(b.profile_id)) : esc(alias(b.profile_id))}</b>${inbox && b.status === "new" ? ' <span class="pill w">новый</span>' : ""}<small>${esc([b.event_name, b.event_date ? fdate(b.event_date) : ""].filter(Boolean).join(" · ") || "без даты")} · ${BK_ST[b.status]}</small></span><span class="r">›</span></div>`;
  return `<div class="head"><h1>Медиа и артисты</h1><div class="sub">Общая база: видна всем пользователям приложения</div></div>
  ${vOffersBox(S.of || [])}
  ${inc.length || out.length ? `<div class="box"><h2>Запросы на букинг${newN ? ` · новых: ${newN}` : ""}</h2>${inc.map((b) => bkLine(b, true)).join("")}${out.map((b) => bkLine(b, false)).join("")}</div>` : ""}
  <nav class="tabs">${Object.entries(PRO).map(([x, c]) => `<button class="tab${k === x ? " on" : ""}" data-a="pkind" data-id="${x}">${c.title} · ${(S.pros || []).filter((p) => p.kind === x).length}</button>`).join("")}</nav>
  <div class="box"><h2>Мои анкеты</h2>${mine.map((x) => card(x, true)).join("") || `<div class="empty">У вас нет анкеты в разделе «${C.title}»</div>`}</div>
  <button class="btn p w" data-a="editPro" style="margin-bottom:8px">+ Новая ${C.one}</button>
  ${(S.pros || []).some((x) => x.user_id === S.me.id) ? '<button class="btn w" data-a="applyPro" style="margin-bottom:12px">Подать заявку в проект</button>' : ""}
  <div class="chips" style="margin-bottom:8px"><button class="chip${act ? "" : " on"}" data-a="pact" data-id="">Все</button>${C.acts.map((a) => `<button class="chip${act === a ? " on" : ""}" data-a="pact" data-id="${esc(a)}">${esc(a)}</button>`).join("")}</div>
  <input id="pq" type="search" placeholder="Поиск по псевдониму" value="${esc(S.pq || "")}" style="margin-bottom:12px;background:var(--bg)">
  <div class="box">${list.map((x) => card(x, false)).join("") || '<div class="empty">Пока никого</div>'}</div>`;
}
function aEditPro(id) {
  const k = S.pkind || "media", C = PRO[k], p = id ? (S.pros || []).find((x) => x.id === id) : { alias: "", link: "", contacts: "", activities: [], photo: null, works: [] };
  if (!p) return; let photo = p.photo || null;
  const f = sheet(id ? p.alias : `Новая ${C.one}`, `<div class="row2" style="align-items:center;gap:12px"><span id="avp">${avatar({ photo, alias: p.alias || "?" }, true)}</span><label class="btn s" style="margin:0">Фото<input type="file" name="ph" accept="image/*" hidden></label><button type="button" class="lnk" data-nophoto>Убрать</button></div>
  <label>Псевдоним *<input name="a" required value="${esc(p.alias)}"></label>
  <div><div class="note">Сфера деятельности (одна или несколько)</div><div class="chips" style="margin-top:6px">${C.acts.map((a) => `<label class="chip"><input type="checkbox" name="act" value="${esc(a)}"${p.activities.includes(a) ? " checked" : ""}> ${esc(a)}</label>`).join("")}</div></div>
  <label>Соцсети или портфолио (по желанию)<input name="l" value="${esc(p.link || "")}" placeholder="https://instagram.com/…"></label>
  <label>Контакты (по желанию)<input name="c" value="${esc(p.contacts || "")}" placeholder="Видны всем в карточке — номер лучше не писать"></label>
  <label>Работы (до 6, по строке: «Название | ссылка»)<textarea name="w" rows="4" placeholder="Сет на Open Air | https://soundcloud.com/…">${esc(worksText(p.works))}</textarea></label>
  <h3>Райдер</h3><p class="note" style="margin-top:0">Технический и бытовой: организатор увидит его в приглашении и ответит по каждому пункту. Виден организаторам, которые открывают вашу анкету.</p>
  <div id="rdbox" style="display:grid;gap:8px"></div><button type="button" class="btn s" id="rda" style="margin-top:6px">+ Пункт райдера</button>
  <p class="note">Можно завести несколько анкет под разными псевдонимами — например, DJ и фотограф. Связь с вами — через «Запрос на букинг»: номер и ник скрыты.</p>`,
    async (g) => { const d = { alias: fv(g, "a"), activities: [...g.querySelectorAll("[name=act]:checked")].map((i) => i.value), link: fv(g, "l") || null, contacts: fv(g, "c") || null, works: parseWorks(fv(g, "w")), photo, rider: readRider(g.querySelector("#rdbox")).map((x) => ({ ...x, st: "ok", c: "" })) };
      if (!d.alias) return false; if (!d.activities.length) return toast("Отметьте хотя бы одну сферу"), false;
      await q(id ? T("pro_profiles").update(d).eq("id", id) : T("pro_profiles").insert({ ...d, kind: k, user_id: S.me.id })); },
    { del: id ? async () => q(T("pro_profiles").delete().eq("id", id)) : null });
  riderEditor(f.querySelector("#rdbox"), f.querySelector("#rda"), p.rider || [], false, "ok");
  const show = () => { f.querySelector("#avp").innerHTML = avatar({ photo, alias: f.elements.a.value || "?" }, true); };
  f.elements.ph.onchange = async () => { const file = f.elements.ph.files[0]; if (!file) return; try { photo = await avatarImage(file); show(); } catch { toast("Не удалось загрузить фото"); } };
  f.querySelector("[data-nophoto]").onclick = () => { photo = null; show(); };
}
function aViewPro(id) {
  const x = (S.pros || []).find((p) => p.id === id); if (!x) return;
  const isUrl = (u) => /^https?:\/\//i.test(u || ""), works = x.works || [];
  const f = sheet(x.alias, `<div class="row2" style="align-items:center;gap:12px">${avatar(x, true)}<p style="margin:0">${x.activities.map((a) => `<span class="pill">${esc(a)}</span>`).join(" ")}</p></div>
  ${x.link ? `<p><b>Соцсети / портфолио</b><br>${isUrl(x.link) ? `<a href="${esc(x.link)}" target="_blank" rel="noopener">${esc(x.link)}</a>` : esc(x.link)}</p>` : ""}
  ${works.length ? `<p><b>Работы</b></p>${works.map((w) => `<p style="margin:2px 0">${isUrl(w.u) ? `<a href="${esc(w.u)}" target="_blank" rel="noopener">${esc(w.t || w.u)}</a>` : esc(w.t || w.u)}</p>`).join("")}` : ""}
  ${x.contacts ? `<p><b>Контакты</b><br>${esc(x.contacts)}</p>` : ""}
  ${(x.rider || []).length ? `<p><b>Райдер</b></p>${riderView(x.rider, false)}` : ""}
  ${!x.link && !x.contacts && !works.length && !(x.rider || []).length ? '<p class="note">Больше информации не указано.</p>' : ""}
  ${`<button type="button" class="btn p w" data-inv>${x.user_id === S.me.id ? "🎧 Добавить себя на мероприятие / в проект" : "🎧 Пригласить на мероприятие / в проект"}</button>`}
  ${x.user_id !== S.me.id ? '<button type="button" class="btn w" data-bk style="margin-top:8px">📩 Запросить букинг</button>' : ""}
  <button type="button" class="btn w" data-mine style="margin-top:8px">+ В мои люди (для штата)</button>
  <p class="note">Номер и ник исполнителя скрыты: он получит уведомление и сам решит, переходить ли в личный чат.</p>`, null);
  const bkb = f.querySelector("[data-bk]"); if (bkb) bkb.onclick = () => { closeSheet(); setTimeout(() => aBooking(id), 200); };
  const bi = f.querySelector("[data-inv]"); if (bi) bi.onclick = () => { closeSheet(); setTimeout(() => aOfferNew(id), 200); };
  f.querySelector("[data-mine]").onclick = async () => { try { await rpc("person_from_profile", { p_profile: id }); haptic("success"); toast("Добавлено в «Люди» — теперь можно ставить в штат"); closeSheet(); } catch {} };
}
async function bkNotify(id, kind) {
  try { const r = await fetch(SUPABASE_URL + "/functions/v1/booking", { method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + S.token, apikey: SUPABASE_ANON_KEY }, body: JSON.stringify({ id, kind }) });
    return (await r.json()).sent === true; } catch { return false; }
}
function aBooking(profileId) {
  const x = (S.pros || []).find((p) => p.id === profileId); if (!x) return;
  sheet(`Букинг: ${x.alias}`, `<label>Мероприятие<input name="e" placeholder="Название мероприятия"></label><label>Дата<input name="d" type="date"></label>
  <label>Бюджет / гонорар (по желанию)<input name="b" placeholder="Например, 50 000 ₸"></label>
  <label>Сообщение<textarea name="m" rows="4" placeholder="Формат, время, площадка, что нужно"></textarea></label>`,
    async (f) => { const e = fv(f, "e"); if (!e && !fv(f, "d")) return toast("Укажите мероприятие или дату"), false;
      const id = await rpc("booking_request", { p_profile: profileId, p_event_name: e, p_date: fv(f, "d") || null, p_msg: fv(f, "m"), p_budget: fv(f, "b") });
      const ok = await bkNotify(id, "request");
      setTimeout(() => toast(ok ? "Запрос отправлен — исполнителю пришло уведомление" : "Запрос сохранён, но уведомление не дошло (исполнитель ещё не запускал бота). Он увидит запрос в приложении."), 400); },
    { saveText: "Отправить запрос" });
}
function bkInfo(b) { return `${b.event_name ? `<p><b>Мероприятие</b><br>${esc(b.event_name)}</p>` : ""}${b.event_date ? `<p><b>Дата</b><br>${esc(fdate(b.event_date))}</p>` : ""}${b.budget ? `<p><b>Бюджет</b><br>${esc(b.budget)}</p>` : ""}${b.message ? `<p><b>Сообщение</b><br>${esc(b.message)}</p>` : ""}`; }
function aBkIn(id) {
  const b = (S.bk || []).find((x) => x.id === id); if (!b) return; const al = (S.pros || []).find((x) => x.id === b.profile_id)?.alias || "";
  const f = sheet(`Запрос · ${al}`, `<p><b>От</b><br>${esc(b.from_name || "Заказчик")}</p>${bkInfo(b)}<p class="note">Статус: ${BK_ST[b.status]}. Ваш номер и ник заказчик не увидит, пока вы не выберете «Обсудить в чате».</p>
  ${b.status === "new" ? '<button type="button" class="btn p w" data-ans="c">💬 Обсудить в чате</button><button type="button" class="btn w" data-ans="a" style="margin-top:8px">✅ Принять</button><button type="button" class="btn d w" data-ans="d" style="margin-top:8px">Отказать</button>' : ""}`, null);
  f.querySelectorAll("[data-ans]").forEach((el) => { el.onclick = async () => { try { await rpc("booking_answer", { p_id: id, p_action: el.dataset.ans }); const ok = await bkNotify(id, "answer"); haptic("success"); closeSheet(); toast(ok ? "Ответ отправлен заказчику" : "Ответ сохранён"); await reload(); } catch {} }; });
}
async function aBkOut(id) {
  const b = (S.bk || []).find((x) => x.id === id); if (!b) return; const al = (S.pros || []).find((x) => x.id === b.profile_id)?.alias || "";
  let un = null; if (b.status === "chat") un = await rpc("booking_contact", { p_id: id }).catch(() => null);
  sheet(`Мой запрос · ${al}`, `${bkInfo(b)}<p><b>Статус</b><br>${BK_ST[b.status]}</p>${b.status === "chat" ? (un ? `<a class="btn p w" href="https://t.me/${esc(String(un).replace(/^@/, ""))}" target="_blank" rel="noopener">Написать в Telegram</a>` : '<p class="note">У исполнителя нет Telegram-ника — он напишет сам.</p>') : ""}`, null);
}
/* ----- офферы: приглашения артистов, торг, райдер, лайнап ----- */
const RG = { tech: "Технический", home: "Бытовой", drinks: "Фри-дринки", passes: "Проходки" };
const RST = { ok: "✅ согласовано", ask: "❓ без ответа", alt: "↔️ альтернатива", no: "⛔ не можем" };
const OST = { agreed: "согласовано", declined: "отказ", cancelled: "отменено" };
const selOpts = (o, v) => Object.entries(o).map(([k, l]) => `<option value="${k}"${k === v ? " selected" : ""}>${esc(l)}</option>`).join("");
function riderRow(x, showSt) {
  return `<div class="rd" style="display:grid;gap:6px;padding:8px;border:1px solid var(--line,#ddd);border-radius:10px"><div class="row2" style="margin:0;flex-wrap:nowrap"><select data-g>${selOpts(RG, x.g || "tech")}</select><input data-q inputmode="numeric" placeholder="шт" value="${x.q ?? ""}" style="width:64px"><button type="button" class="btn s rmr">×</button></div>
  <input data-t placeholder="Что именно (например: 2 CDJ + микшер)" value="${esc(x.t || "")}">
  ${showSt ? `<div class="row2" style="margin:0;flex-wrap:nowrap"><select data-st>${selOpts(RST, x.st || "ok")}</select><input data-c placeholder="Комментарий" value="${esc(x.c || "")}" style="flex:1"></div>` : ""}</div>`;
}
function riderEditor(box, addBtn, items, showSt, defSt) {
  box.innerHTML = (items || []).map((x) => riderRow(x, showSt)).join("");
  box.addEventListener("click", (e) => { if (e.target.classList.contains("rmr")) e.target.closest(".rd").remove(); });
  addBtn.onclick = () => { box.insertAdjacentHTML("beforeend", riderRow({ g: "tech", st: defSt || "ok" }, showSt)); };
}
const readRider = (box) => [...box.querySelectorAll(".rd")].map((r) => { const g = r.querySelector("[data-g]").value, qn = num(r.querySelector("[data-q]").value);
  return { g, t: r.querySelector("[data-t]").value.trim(), q: g === "drinks" || g === "passes" ? qn : null, st: r.querySelector("[data-st]")?.value || "ok", c: r.querySelector("[data-c]")?.value.trim() || "" }; })
  .filter((x) => x.t || (x.q && (x.g === "drinks" || x.g === "passes")))
  .map((x) => (x.t ? x : { ...x, t: RG[x.g] }));
function riderView(items, showSt) {
  return (items || []).map((x) => `<p style="margin:3px 0"><b>${esc(RG[x.g] || x.g)}</b>${x.q ? " × " + x.q : ""}: ${esc(x.t || "")}${showSt ? `<br><small>${RST[x.st] || ""}${x.c ? " · " + esc(x.c) : ""}</small>` : ""}</p>`).join("");
}
const ofName = (o) => o.alias + (o.role ? " · " + o.role : "");
const mySide = (o) => (o.art_user === S.me.id && o.org_user !== S.me.id ? "artist" : "org");
const ofStatus = (o) => (o.status === "open" ? (o.turn === mySide(o) ? "ваш ход" : "ждём ответа") : OST[o.status]);
const ofTitle = (o) => (mySide(o) === "org" ? ofName(o) : (o.event_name || "Проект «" + o.project_name + "»"));
const ofSub = (o) => [mySide(o) === "org" ? (o.event_name || "в проект") : (o.org_name || ""), o.set_start ? `${o.set_start}–${o.set_end || "?"}` : "", o.fee != null ? fmt(num(o.fee)) : "", ofStatus(o)].filter(Boolean).join(" · ");
const ofLine = (o) => `<div class="it" data-a="offer" data-id="${o.id}"><span class="l"><b>${esc(ofTitle(o))}</b>${o.status === "open" && o.turn === mySide(o) ? ' <span class="pill w">ваш ход</span>' : o.status === "agreed" ? ' <span class="pill g">ок</span>' : ""}<small>${esc(ofSub(o))}</small></span><span class="r">›</span></div>`;
function vOffersBox(list) {
  const act = list.filter((o) => o.status === "open" || o.status === "agreed");
  return act.length ? `<div class="box"><h2>Офферы и заявки · ${act.filter((o) => o.status === "open" && o.turn === mySide(o)).length} ждут вас</h2>${act.map(ofLine).join("")}</div>` : "";
}
function vDeals(ev, pid) {
  const P = S.P, list = (P.offers || []).filter((o) => (ev ? o.event_id === ev : !o.event_id)), act = list.filter((o) => o.status !== "declined" && o.status !== "cancelled"), pending = act.filter((o) => o.status === "open").length;
  const sum = act.filter((o) => o.status === "agreed").reduce((s, o) => s + num(o.fee), 0);
  const lineRow = (o) => `<div class="it" data-a="offer" data-id="${o.id}"><span class="l"><b>${esc(ofName(o))}</b> ${o.status === "agreed" ? '<span class="pill g">согласовано</span>' : o.turn === "org" ? '<span class="pill w">ваш ход</span>' : '<span class="pill">ждём артиста</span>'}<small>${[o.set_start ? `${o.set_start}–${o.set_end || "?"}` : "", o.fee != null ? fmt(num(o.fee)) : "", ev ? "" : "заявка / приглашение в проект"].filter(Boolean).join(" · ")}</small></span><span class="r">›</span></div>`;
  return `<div class="box"><h2>${ev ? "Лайнап и сделки" : "Артисты и медиа: приглашения и заявки"}${pending ? ` · не согласовано: ${pending}` : ""}</h2>${act.map(lineRow).join("") || '<div class="empty">Пока никого</div>'}${sum ? `<div class="it st"><span class="l"><b>Гонорары согласованы</b></span><span class="r">${fmt(sum)}</span></div>` : ""}</div>
  <button class="btn p w" data-a="pickPro" data-id="${ev || ""}" style="margin-bottom:8px">+ Артист / медиа из базы</button>
  ${!ev && P.full ? `<label class="chk" style="margin:4px 0 12px"><input type="checkbox" data-a="openApps" data-id="${pid}"${P.proj.open_apps ? " checked" : ""}> Принимать заявки от артистов и медиа в этот проект</label>` : ""}`;
}
async function aOpenApps(id) { try { await rpc("set_project_open", { p_project: id, p_open: !S.P.proj.open_apps }); S.P.proj.open_apps = !S.P.proj.open_apps; toast(S.P.proj.open_apps ? "Проект открыт для заявок" : "Приём заявок закрыт"); } catch {} render(); }
async function offerNotify(id) {
  try { const [o] = await q(T("offers").select("art_user,org_user").eq("id", id)); if (o && o.art_user === o.org_user) return true; } catch {}
  return bkNotify(id, "offer");
}
async function afterOffer() { if (S.view === "pros") await openPros(); else if (S.view === "event") await openEvent(S.eid); else if (S.view === "project") await openProject(S.pid); }
async function aPickPro(ev) {
  S.offTarget = ev || null; S.pros = await q(T("pro_profiles").select("*").order("alias"));
  const f = sheet("Артист / медиа из базы", `<input name="s" type="search" placeholder="Псевдоним или @ник Telegram" autocomplete="off"><div id="pl" style="margin-top:8px"></div>`, null);
  let byNick = [], seq = 0;
  const draw = () => { const qs = f.elements.s.value.trim().toLowerCase().replace(/^@/, ""), by = new Map(), seen = new Set();
    const all = [...S.pros.filter((p) => !qs || p.alias.toLowerCase().includes(qs)), ...byNick].filter((p) => !seen.has(p.id) && seen.add(p.id));
    const own = all.filter((p) => p.user_id === S.me.id);
    for (const x of all) { if (!by.has(x.user_id)) by.set(x.user_id, []); by.get(x.user_id).push(x); }
    f.querySelector("#pl").innerHTML = [...by.values()].map((g) => g.map((x) => `<div class="it" data-pick="${x.id}">${avatar(x)}<span class="l"><b>${esc(x.alias)}</b><small>${esc((x.kind === "artist" ? "Артист" : "Медиа") + " · " + x.activities.join(" · "))}${x.user_id === S.me.id ? " · это вы" : g.length > 1 ? " · у этого человека " + g.length + " анкеты" : ""}</small></span><span class="r">›</span></div>`).join("")).join("") + (own.length ? '<p class="note">Свою анкету можно добавить без согласования: условия применятся сразу.</p>' : "") || '<div class="empty">Не найдено. Ищите по псевдониму или по точному нику Telegram (@nick). Анкеты создают сами исполнители в разделе «Медиа и артисты».</div>'; };
  f.elements.s.oninput = () => { draw(); const v = f.elements.s.value.trim().replace(/^@/, ""), n = ++seq;
    if (v.length >= 3) setTimeout(async () => { if (n !== seq) return; try { const r = await rpc("pro_by_username", { p_username: v }); if (n === seq) { byNick = r || []; draw(); } } catch {} }, 350); else byNick = []; };
  draw();
  f.querySelector("#pl").onclick = (e) => { const it = e.target.closest("[data-pick]"); if (it) { const id = it.dataset.pick; closeSheet(); setTimeout(() => aOfferNew(id, ev), 200); } };
}
async function aOfferNew(profileId, evId) {
  if (!S.pros || !S.pros.find((p) => p.id === profileId)) S.pros = await q(T("pro_profiles").select("*"));
  const x = S.pros.find((p) => p.id === profileId); if (!x) return;
  const tgt = evId === undefined ? S.offTarget : evId;
  const projects = await q(T("projects").select("id,name,owner_id")), events = await q(T("events").select("id,name,date,project_id").order("date", { ascending: false, nullsFirst: false }));
  const mine = new Set(projects.filter((p) => p.owner_id === S.me.id || S.P?.proj.id === p.id).map((p) => p.id));
  const evs = events.filter((e) => mine.has(e.project_id)), pj = projects.filter((p) => mine.has(p.id)), pn = (id) => projects.find((p) => p.id === id)?.name || "";
  const options = [...evs.map((e) => `<option value="e:${e.id}"${tgt === e.id ? " selected" : ""}>Мероприятие: ${esc(e.name)}${e.date ? " · " + fdate(e.date) : ""} (${esc(pn(e.project_id))})</option>`), ...pj.map((p) => `<option value="p:${p.id}"${!tgt && S.P?.proj.id === p.id ? " selected" : ""}>В проект: ${esc(p.name)}</option>`)].join("");
  const f = sheet(`Приглашение: ${x.alias}`, `<label>Куда<select name="t">${options}</select></label>
  ${x.activities.length > 1 ? `<label>В роли кого приглашаете<select name="role">${x.activities.map((a) => `<option value="${esc(a)}">${esc(a)}</option>`).join("")}</select></label>` : ""}
  <div id="evp"><div class="row2" style="margin:0"><label style="flex:1">Сет с<input name="s1" type="time"></label><label style="flex:1">до<input name="s2" type="time"></label></div>
  <label>Гонорар, ₸<input name="fee" inputmode="decimal" placeholder="Например 150000"></label></div>
  <label>Сообщение<textarea name="m" rows="2" placeholder="Формат, площадка, детали"></textarea></label>
  <div id="rdw"><h3>Райдер</h3><p class="note" style="margin-top:0">Отметьте по каждому пункту: согласны, предлагаете альтернативу или не можете. Артист увидит ваши ответы.</p><div id="rdbox" style="display:grid;gap:8px"></div><button type="button" class="btn s" id="rda" style="margin-top:6px">+ Пункт</button></div>`,
    async (g) => { const v = g.elements.t.value; if (!v) return toast("Выберите, куда приглашаете"), false; const isEv = v.startsWith("e:");
      const rider = isEv ? readRider(g.querySelector("#rdbox")) : null;
      const id = await rpc("offer_create", { p_profile: profileId, p_event: isEv ? v.slice(2) : null, p_project: isEv ? null : v.slice(2), p_start: isEv ? fv(g, "s1") : "", p_end: isEv ? fv(g, "s2") : "", p_fee: isEv && fv(g, "fee") ? num(fv(g, "fee").replace(/\s/g, "").replace(",", ".")) : null, p_rider: rider, p_note: fv(g, "m"), p_role: g.elements.role ? g.elements.role.value : (x.activities[0] || null) });
      const ok = await offerNotify(id); setTimeout(() => toast(ok ? "Приглашение отправлено — артисту пришло уведомление" : "Оффер создан, но уведомление не дошло (нужно нажать Start в боте). Артист увидит его в приложении."), 400); await afterOffer(); },
    { saveText: "Отправить" });
  riderEditor(f.querySelector("#rdbox"), f.querySelector("#rda"), (x.rider || []).map((r) => ({ ...r, st: "ok", c: "" })), true, "ok");
  const sync = () => { const isEv = f.elements.t.value.startsWith("e:"); f.querySelector("#evp").hidden = !isEv; f.querySelector("#rdw").hidden = !isEv; };
  f.elements.t.onchange = sync; sync();
}
async function aOffer(id) {
  let o = (S.of || []).find((x) => x.id === id) || (S.P?.offers || []).find((x) => x.id === id);
  if (!o) { [o] = await q(T("offers").select("*").eq("id", id)); } if (!o) return toast("Оффер не найден");
  const log = await q(T("offer_log").select("*").eq("offer_id", id).order("created_at")).catch(() => []), side = mySide(o), mine = o.status === "open" && o.turn === side, isEv = !!o.event_id;
  const whoL = (l) => (l.side === "org" ? o.org_name || "Организатор" : o.alias), ACT = { new: "предложение", counter: "встречное предложение", accept: "согласие", decline: "отказ", cancel: "отмена" };
  const f = sheet(`${ofName(o)} · ${o.event_name || "проект «" + o.project_name + "»"}`, `<p><b>Статус:</b> ${o.status === "open" ? (mine ? "ваш ход" : "ждём ответа другой стороны") : OST[o.status]}</p>
  ${o.event_date ? `<p><b>Дата:</b> ${esc(fdate(o.event_date))}</p>` : ""}${o.set_start ? `<p><b>Сет:</b> ${esc(o.set_start)}–${esc(o.set_end || "?")}</p>` : ""}${o.fee != null ? `<p><b>Гонорар:</b> ${fmt(num(o.fee))}</p>` : ""}${o.note ? `<p><b>Заметка:</b> ${esc(o.note)}</p>` : ""}
  ${(o.rider || []).length ? `<h3>Райдер</h3>${riderView(o.rider, true)}` : ""}
  ${log.length ? `<h3>История</h3>${log.map((l) => `<p style="margin:3px 0"><small>${esc(new Date(l.created_at).toLocaleString("ru-RU", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }))} · <b>${esc(whoL(l))}</b>: ${ACT[l.action] || l.action}${l.fee != null ? " · " + fmt(num(l.fee)) : ""}${l.set_start ? " · сет " + esc(l.set_start) + "–" + esc(l.set_end || "?") : ""}${l.note ? " — " + esc(l.note) : ""}</small></p>`).join("")}` : ""}
  ${mine ? '<button type="button" class="btn p w" data-do="accept" style="margin-top:8px">✅ Принять условия</button><button type="button" class="btn w" data-do="counter" style="margin-top:8px">Предложить своё</button><button type="button" class="btn d w" data-do="decline" style="margin-top:8px">Отказаться</button>'
    : o.status === "agreed" ? '<button type="button" class="btn w" data-do="counter" style="margin-top:8px">Изменить условия (нужно новое согласие)</button>' : ""}
  ${side === "org" && (o.status === "open" || o.status === "agreed") && !mine ? '<button type="button" class="btn d w" data-do="cancel" style="margin-top:8px">Отменить оффер</button>' : ""}
  ${o.status === "agreed" && isEv ? '<p class="note">Согласовано: артист в лайнапе, гонорар в смете (категория «Артисты»), фри-дринки в выдаче.</p>' : ""}`, null);
  const run = async (action, args) => { try { await rpc("offer_act", { p_id: id, p_action: action, ...(args || {}) }); const ok = await offerNotify(id); haptic("success"); closeSheet(); toast(ok ? "Готово, другая сторона получила уведомление" : "Готово"); await afterOffer(); } catch {} };
  f.querySelectorAll("[data-do]").forEach((b) => { b.onclick = () => { const a = b.dataset.do;
    if (a === "counter") { closeSheet(); setTimeout(() => aCounter(o), 200); }
    else if (a === "accept" && (o.rider || []).some((r) => r.st === "ask")) toast("Есть пункты рейдера без ответа — сначала «Предложить своё»");
    else run(a); }; });
}
function aCounter(o) {
  const side = mySide(o), isEv = !!o.event_id;
  const f = sheet("Ваше предложение", `${isEv ? `<div class="row2" style="margin:0"><label style="flex:1">Сет с<input name="s1" type="time" value="${esc(o.set_start || "")}"></label><label style="flex:1">до<input name="s2" type="time" value="${esc(o.set_end || "")}"></label></div>` : ""}
  <label>Гонорар, ₸<input name="fee" inputmode="decimal" value="${o.fee ?? ""}"></label><label>Комментарий<textarea name="m" rows="2" placeholder="Почему так"></textarea></label>
  ${isEv ? `<h3>Райдер</h3><p class="note" style="margin-top:0">${side === "org" ? "Ответьте по каждому пункту." : "Можно поменять пункты и добавить новые — организатор ответит."}</p><div id="rdbox" style="display:grid;gap:8px"></div><button type="button" class="btn s" id="rda" style="margin-top:6px">+ Пункт</button>` : ""}
  ${o.status === "agreed" ? '<p class="note">Оффер уже согласован. После изменения другая сторона должна подтвердить заново; до этого действуют прежние условия.</p>' : ""}`,
    async (g) => { const fee = fv(g, "fee") ? num(fv(g, "fee").replace(/\s/g, "").replace(",", ".")) : null;
      const args = { p_fee: fee, p_note: fv(g, "m") }; if (isEv) { args.p_start = fv(g, "s1"); args.p_end = fv(g, "s2"); args.p_rider = readRider(g.querySelector("#rdbox")); }
      await rpc("offer_act", { p_id: o.id, p_action: "counter", ...args }); const ok = await offerNotify(o.id); haptic("success"); toast(ok ? "Предложение отправлено" : "Сохранено (уведомление не дошло)"); await afterOffer(); },
    { saveText: "Отправить" });
  if (isEv) riderEditor(f.querySelector("#rdbox"), f.querySelector("#rda"), o.rider || [], true, side === "artist" ? "ask" : "ok");
}
async function aApplyPro() {
  const mine = (S.pros || []).filter((x) => x.user_id === S.me.id); let list = []; try { list = await rpc("open_projects"); } catch {}
  if (!list || !list.length) return toast("Пока нет проектов, открытых для заявок");
  sheet("Заявка в проект", `<label>Проект<select name="p">${list.map((p) => `<option value="${p.id}">${esc(p.name)} · ${esc(p.owner || "")}</option>`).join("")}</select></label>
  <label>От какой анкеты<select name="a">${mine.map((x) => `<option value="${x.id}">${esc(x.alias)} · ${esc(x.activities.join(" / "))}</option>`).join("")}</select></label>
  <label id="rlw">В какой роли<select name="role"></select></label>
  <label>Желаемый гонорар (по желанию)<input name="fee" inputmode="decimal"></label><label>Сообщение<textarea name="m" rows="3" placeholder="Коротко о себе и что хотите"></textarea></label>`,
    async (f) => { const id = await rpc("offer_apply_project", { p_profile: f.elements.a.value, p_project: f.elements.p.value, p_fee: fv(f, "fee") ? num(fv(f, "fee").replace(/\s/g, "").replace(",", ".")) : null, p_note: fv(f, "m"), p_role: f.elements.role.value || null });
      const ok = await offerNotify(id); toast(ok ? "Заявка отправлена, организатору пришло уведомление" : "Заявка сохранена (уведомление не дошло)"); await afterOffer(); }, { saveText: "Отправить заявку" });
  const fm = document.querySelector("#ov form") || ov.querySelector("form"), syncRole = () => { const pr = mine.find((x) => x.id === fm.elements.a.value), sel = fm.elements.role; sel.innerHTML = (pr?.activities || []).map((a) => `<option value="${esc(a)}">${esc(a)}</option>`).join(""); fm.querySelector("#rlw").hidden = (pr?.activities || []).length < 2; };
  fm.elements.a.onchange = syncRole; syncRole();
}
/* ----- люди (общая база) ----- */
async function openPeople(g) { stopLive(); S.view = "people"; if (g) S.gtab = g; S.ppl = await q(T("people").select("*").eq("owner_id", S.me.id).order("name")); render(); }
function vPeople() {
  const g = S.gtab || "org", list = (S.ppl || []).filter((p) => p.grp === g);
  return `<div class="head"><h1>Люди</h1><div class="sub">Ваша команда — для всех ваших проектов. Медиа и артистов ищите в разделе «Медиа и артисты».</div></div>
  <nav class="tabs">${GRP.map(([k, l]) => `<button class="tab${g === k ? " on" : ""}" data-a="gtab" data-id="${k}">${l} · ${(S.ppl || []).filter((p) => p.grp === k).length}</button>`).join("")}</nav>
  <div class="box">${list.map((p) => `<div class="it" data-a="editPerson" data-id="${p.id}"><span class="l"><b>${esc(p.name)}</b>${p.user_id ? ' <span class="pill g">в приложении</span>' : ' <span class="pill w">нет аккаунта</span>'}<small>${esc([p.kind, p.username ? "@" + p.username : "", p.phone].filter(Boolean).join(" · "))}</small></span><span class="r">›</span></div>`).join("") || '<div class="empty">В этой группе пока никого</div>'}</div>
  <button class="btn p w" data-a="editPerson">+ Добавить</button>
  <p class="note" style="padding:8px 4px">Укажите Telegram-ник — когда человек откроет приложение, он привяжется сам. Либо отправьте ему ссылку из карточки.</p>`;
}
function aEditPerson(id) {
  const p = id ? (S.ppl || []).find((x) => x.id === id) : { name: "", username: "", phone: "", kind: "", note: "", grp: S.gtab || "org" };
  const f = sheet(id ? p.name : "Новый человек", `<label>Имя *<input name="n" required value="${esc(p.name)}"></label>
  <label>Группа<select name="g">${opts(GRP, p.grp)}</select></label>
  <label>Кто именно<input name="k" value="${esc(p.kind || "")}" placeholder="${esc(GRP_KIND[p.grp] || "")}"></label>
  <label>Telegram-ник<input name="u" value="${esc(p.username || "")}" placeholder="@nickname"></label>
  <label>Телефон<input name="t" inputmode="tel" value="${esc(p.phone || "")}"></label>
  <label>Заметка<input name="m" value="${esc(p.note || "")}"></label>
  ${id && !p.user_id ? '<button type="button" class="btn w" data-inv>🔗 Ссылка-приглашение</button>' : ""}
  ${id ? '<p class="note">Если удалить человека, он пропадёт из штатов всех проектов.</p>' : ""}`,
    async (g) => { const d = { name: fv(g, "n"), grp: fv(g, "g"), kind: fv(g, "k") || null, username: fv(g, "u") || null, phone: fv(g, "t") || null, note: fv(g, "m") || null }; if (!d.name) return false;
      await q(id ? T("people").update(d).eq("id", id) : T("people").insert({ ...d, owner_id: S.me.id })); S.gtab = d.grp; },
    { del: id ? async () => q(T("people").delete().eq("id", id)) : null });
  const b = f.querySelector("[data-inv]"); if (b) b.onclick = () => personInvite(id, null);
}
function pDict() {
  const P = S.P;
  return `<div class="box"><div class="bh"><h2>Категории расходов</h2><button class="lnk" data-a="editCat">+ Добавить</button></div>
  ${P.cats.map((c) => `<div class="it" data-a="editCat" data-id="${c.id}"><span class="l">${esc(c.name)}</span><span class="r">›</span></div>`).join("")}</div>
  <div class="box"><div class="bh"><h2>Кошельки — кем оплачено</h2><button class="lnk" data-a="editWallet">+ Добавить</button></div>
  ${P.wallets.map((w) => `<div class="it" data-a="editWallet" data-id="${w.id}"><span class="l">${esc(w.name)}<small>${w.kind === "cash" ? "касса мероприятия" : "человек — платит из своих"}</small></span><span class="r">›</span></div>`).join("")}</div>
  <p class="note" style="padding:0 4px">Позиции бара, поставщики и мой склад — общие для всех проектов: они на главном экране.</p>`;
}
function pCards() {
  const P = S.P;
  return `<div class="box"><h2>Пачки карточек и браслетов</h2>${P.batches.length ? P.batches.map((b) => `<div class="it" data-a="batch" data-id="${esc(b.batch)}"><span class="l"><b>${esc(b.batch)}</b><small>${b.total} шт · активно ${b.active}</small></span><span class="r">›</span></div>`).join("")
    : '<div class="empty">Создайте пачку QR-карточек — потом их можно распечатать и привязать к акции.</div>'}</div>
  <button class="btn p w" data-a="newBatch">+ Пачка карточек</button>`;
}

/* ----- действия проекта ----- */
function aNewEvent() {
  const P = S.P;
  sheet("Новое мероприятие", `<label>Название *<input name="n" required></label><label>Дата *<input name="d" type="date" required></label>
  <label>Время<input name="tm" placeholder="Например, 22:00 – 06:00"></label><label>Локация<input name="loc" placeholder="Название места"></label><label>Ссылка на локацию (2ГИС)<input name="lu" inputmode="url" placeholder="https://2gis.kz/…"></label>
  <label>Взять за основу<select name="from"><option value="">— с нуля —</option>${opts(P.events.map((e) => [e.id, e.name]))}</select></label>
  <p class="note">Из основы копируются бары, статьи расходов с ценами (без оплат), доли и команда мероприятия.</p>`, async (f) => {
    const n = fv(f, "n"), d = fv(f, "d") || null; if (!n) return toast("Укажите название"), false; if (!d) return toast("Укажите дату"), false;
    const from = fv(f, "from"), extra = { start_time: fv(f, "tm") || null, location: fv(f, "loc") || null, location_url: fv(f, "lu") || null };
    let id;
    if (from) { id = await rpc("copy_event", { p_src: from, p_name: n, p_date: d }); await q(T("events").update(extra).eq("id", id)); }
    else { const [e] = await q(T("events").insert({ project_id: P.proj.id, name: n, date: d, created_by: S.me.id, ...extra }).select()); id = e.id;
      await q(T("bars").insert([{ event_id: id, name: "Бар 1" }])); }
    S.view = "event"; S.eid = id;
  }, { saveText: "Создать" });
}
function memberForm(m, isInvite, eventId, noEv) {
  const P = S.P, roles = m.roles || [m.role];
  const evOpts = [["", "Весь проект"], ...P.events.map((e) => [e.id, e.name])];
  return `<div><div class="note">Роли (можно несколько)</div><div class="chips" style="margin-top:6px">${PICK_ROLES.map((r) => `<label class="chip"><input type="checkbox" name="role" value="${r}"${roles.includes(r) ? " checked" : ""}> ${esc(ROLES[r])}</label>`).join("")}</div>
  <p class="note" style="margin-top:6px">${PICK_ROLES.map((r) => `<b>${esc(ROLES[r])}</b> — ${esc(ROLE_HINT[r] || "")}`).join("<br>")}</p></div>
  ${noEv ? "" : `<label>Доступ<select name="ev">${opts(evOpts, m.event_id || eventId || "")}</select></label>`}
  <div><div class="note">Функции (для роли «Проджект»)</div><div class="chips" style="margin-top:6px">${Object.entries(FUNCS).map(([k, v]) => `<label class="chip"><input type="checkbox" name="fn" value="${k}"${m.funcs?.includes(k) ? " checked" : ""}> ${esc(v)}</label>`).join("")}</div></div>
  <div><div class="note">Категории расходов (для «Ответственного за статьи»)</div><div class="chips" style="margin-top:6px">${P.cats.map((c) => `<label class="chip"><input type="checkbox" name="cat" value="${c.id}"${m.categories?.includes(c.id) ? " checked" : ""}> ${esc(c.name)}</label>`).join("")}</div></div>
  <label class="chk"><input type="checkbox" name="ball"${m.bars_all ? " checked" : ""}> Все бары</label>
  <label>Или конкретные бары, через запятую<input name="bars" value="${esc((m.bar_names || []).join(", "))}" placeholder="Бар 1, Бар 2"></label>
  ${isInvite ? '<label>Для кого (заметка)<input name="note" placeholder="Например, Арман — бар 1"></label><label>Сколько человек может войти по ссылке<input name="uses" inputmode="numeric" value="1"></label>' : ""}`;
}
const readMember = (f) => ({ roles: [...f.querySelectorAll("[name=role]:checked")].map((i) => i.value), event_id: f.elements.ev ? fv(f, "ev") || null : null, categories: [...f.querySelectorAll("[name=cat]:checked")].map((i) => i.value),
  funcs: [...f.querySelectorAll("[name=fn]:checked")].map((i) => i.value), bars_all: f.elements.ball.checked, bar_names: fv(f, "bars").split(",").map((s) => s.trim()).filter(Boolean) });
function aInvite(eventId) {
  sheet("Приглашение", memberForm({ roles: ["bartender"], categories: [], bar_names: [], funcs: [] }, true, eventId), async (f) => {
    const { roles, ...r } = readMember(f); if (!roles.length) return toast("Выберите хотя бы одну роль"), false;
    const d = { ...r, role: roles[0], extra_roles: roles.slice(1), project_id: S.P.proj.id, note: fv(f, "note") || null, uses_left: Math.max(1, num(fv(f, "uses")) || 1), created_by: S.me.id };
    const [i] = await q(T("invites").insert(d).select()); setTimeout(() => showInvite(i), 300);
  }, { saveText: "Создать ссылку" });
}
function showInvite(i) {
  if (typeof i === "string") i = S.P.invites.find((x) => x.code === i);
  if (!i) return;
  const link = `https://t.me/${BOT_USERNAME}?start=inv_${i.code}`;
  sheet("Ссылка-приглашение", `<p>${[i.role, ...(i.extra_roles || [])].map((r) => ROLES[r]).join(" + ")} · ${i.event_id ? esc(S.P.events.find((e) => e.id === i.event_id)?.name || "") : "весь проект"}</p>${linkBlock(link, `Приглашение в «${S.P.proj.name}»`)}<p class="note">Действует 7 дней, входов: ${i.uses_left}.</p>`, null,
    { del: async () => q(T("invites").delete().eq("code", i.code)) });
}
function aEditMember(id) {
  const m = (S.P.members).find((x) => x.id === id); if (!m) return;
  const sib = S.P.members.filter((x) => x.user_id === m.user_id && (x.event_id || null) === (m.event_id || null));
  sheet(nm(m.user_id), memberForm({ ...m, roles: sib.map((x) => x.role), categories: [...new Set(sib.flatMap((x) => x.categories || []))], funcs: [...new Set(sib.flatMap((x) => x.funcs || []))], bars_all: sib.some((x) => x.bars_all), bar_names: [...new Set(sib.flatMap((x) => x.bar_names || []))] }, false), async (f) => {
    const { roles, ...r } = readMember(f); if (!roles.length) return toast("Выберите хотя бы одну роль"), false;
    const keep = sib.filter((x) => roles.includes(x.role)), drop = sib.filter((x) => !roles.includes(x.role)), add = roles.filter((x) => !sib.some((y) => y.role === x));
    for (const x of drop) await q(T("members").delete().eq("id", x.id));
    for (const x of keep) await q(T("members").update(r).eq("id", x.id));
    if (add.length) await q(T("members").insert(add.map((role) => ({ ...r, role, project_id: S.P.proj.id, user_id: m.user_id }))));
  }, { saveText: "Сохранить", del: async () => { for (const x of sib) await q(T("members").delete().eq("id", x.id)); } });
}
function aEditCat(id) {
  const c = id ? S.P.cats.find((x) => x.id === id) : { name: "", sort: S.P.cats.length + 1 };
  sheet(id ? "Категория" : "Новая категория", `<label>Название<input name="n" required value="${esc(c.name)}"></label><label>Порядок<input name="s" inputmode="numeric" value="${esc(c.sort)}"></label>`,
    async (f) => { const d = { name: fv(f, "n"), sort: num(fv(f, "s")), project_id: S.P.proj.id }; if (!d.name) return false;
      await q(id ? T("categories").update(d).eq("id", id) : T("categories").insert(d)); },
    { del: id ? async () => q(T("categories").delete().eq("id", id)) : null });
}
function aEditWallet(id) {
  const w = id ? S.P.wallets.find((x) => x.id === id) : { name: "", kind: "person" };
  sheet(id ? "Кошелёк" : "Новый кошелёк", `<label>Название<input name="n" required value="${esc(w.name)}" placeholder="Кит, Свага, Вход…"></label>
  <label>Тип<select name="k">${opts([["person", "Человек — платит из своих, получает обратно"], ["cash", "Касса мероприятия (Доход, Вход)"]], w.kind)}</select></label>
  <label>Чей кошелёк (для оплаты по умолчанию)<select name="u">${opts([["", "— не привязан"], ...[...new Set([S.P.proj.owner_id, ...S.P.members.map((m) => m.user_id)])].filter(Boolean).map((u) => [u, nm(u)])], w.user_id || "")}</select></label>`,
    async (f) => { const d = { name: fv(f, "n"), kind: fv(f, "k"), user_id: fv(f, "u") || null, project_id: S.P.proj.id }; if (!d.name) return false;
      await q(id ? T("wallets").update(d).eq("id", id) : T("wallets").insert(d)); },
    { del: id ? async () => q(T("wallets").delete().eq("id", id)) : null });
}
function aNewBatch() {
  const P = S.P;
  const f = sheet("Пачка карточек", `<label>Название пачки<input name="b" required placeholder="Например, A или Браслеты декабрь"></label><label>Количество<input name="n" inputmode="numeric" value="100"></label><p class="note">Если пачка с таким названием уже есть, номера продолжатся.</p>
  <label>Сразу активировать для фри дринка<select name="pr"><option value="">— не активировать, сделаю потом</option>${opts(P.promos.map((p) => [p.id, `${p.name} — ${p.events.name}`]))}</select></label>
  <p class="note" id="pn">${P.promos.length ? "Активированные карточки работают только в окне действия и в пределах лимита гостей." : "Фри дринк для гостей создаётся в мероприятии → «Фри-дринки» → «Гости»."}</p>`,
    async (f) => { const b = fv(f, "b"), n = num(fv(f, "n")), pr = fv(f, "pr"); if (!b || !n) return false;
      const before = num(P.batches.find((x) => x.batch === b)?.maxn);
      await rpc("generate_cards", { p_project: P.proj.id, p_batch: b, p_count: n });
      if (!pr) return toast(`Создано ${n} карточек`);
      const a = await rpc("activate_cards", { p_project: P.proj.id, p_batch: b, p_promo: pr, p_from: before + 1, p_to: before + n });
      toast(a < n ? `Создано ${n}, активировано ${a} — упёрлись в лимит гостей` : `Создано и активировано: ${n}`); },
    { saveText: "Создать" });
  f.elements.pr.addEventListener("change", () => { f.querySelector(".sf .btn.p").textContent = fv(f, "pr") ? "Создать и активировать" : "Создать"; });
}
function aBatch(batch) {
  const P = S.P, b = P.batches.find((x) => x.batch === batch);
  const f = sheet("Пачка «" + batch + "»", `<p class="mut">${b.total} карточек · активно ${b.active}</p>
  <label>Акция<select name="pr">${opts(P.promos.map((p) => [p.id, `${p.name} — ${p.events.name}`]))}</select></label>
  <div class="g2"><label>С номера<input name="from" inputmode="numeric" placeholder="все"></label><label>По номер<input name="to" inputmode="numeric" placeholder="все"></label></div>
  <div class="row2"><button type="button" class="btn p" data-b="act">Активировать</button><button type="button" class="btn d" data-b="deact">Деактивировать</button></div>
  <p class="note">Пустой диапазон = вся пачка. Активация учитывает лимит акции. Активированные карточки работают только в окне действия акции.</p>
  <button type="button" class="btn w" data-b="print">Открыть лист для печати</button>
  <button type="button" class="btn d w" data-b="del" style="margin-top:8px">Удалить карточки</button>
  <p class="note">Удаляется указанный диапазон, пустой диапазон = вся пачка. Карточки, по которым уже выдавали напитки, остаются, чтобы не потерялась история.</p>`, null);
  f.addEventListener("click", async (e) => {
    const k = e.target.dataset.b; if (!k) return;
    const from = num(fv(f, "from")) || null, to = num(fv(f, "to")) || null;
    try {
      if (k === "act") { const pr = fv(f, "pr"); if (!pr) return toast("Сначала создайте акцию в мероприятии (вкладка «Фри-дринки»)");
        const n = await rpc("activate_cards", { p_project: P.proj.id, p_batch: batch, p_promo: pr, p_from: from, p_to: to }); toast(`Активировано: ${n}`); haptic("success"); closeSheet(); reload(); }
      if (k === "deact") { const n = await rpc("deactivate_cards", { p_project: P.proj.id, p_batch: batch, p_from: from, p_to: to }); toast(`Деактивировано: ${n}`); closeSheet(); reload(); }
      if (k === "del") { const lbl = from || to ? `карточки ${from || 1}–${to || b.total}` : `всю пачку «${batch}» (${b.total} шт.)`;
        if (!e.target.dataset.c) { e.target.dataset.c = 1; e.target.textContent = `Точно удалить ${lbl}?`; return; }
        const r = await rpc("delete_cards", { p_project: P.proj.id, p_batch: batch, p_from: from, p_to: to }); toast(`Удалено: ${r.deleted}${r.kept ? ` · осталось с историей: ${r.kept}` : ""}`); haptic("success"); closeSheet(); reload(); }
      if (k === "print") { const t = await rpc("print_token", { p_project: P.proj.id, p_batch: batch }); const u = `${BASE}print.html#${t}`; tg?.openLink ? tg.openLink(u) : window.open(u); }
    } catch {}
  });
}

/* ============================ мероприятие ============================ */
async function openEvent(eid) {
  S.hints = null;
  stopLive(); S.view = "event"; S.eid = eid;
  const E = (t, sel = "*") => T(t).select(sel).eq("event_id", eid);
  const evP = q(T("events").select("*").eq("id", eid).single()), pre = !S.P || !S.cat ? evP.then(async (e) => { if (!S.P || S.P.proj.id !== e.project_id) S.P = await loadProject(e.project_id); if (!S.cat) await loadCatalog(); }) : null;
  const [bars, expenses, payments, income, advances, moves, passes, promos, reds, shares, log, pstats, prices, reqs, rl, pool, bc, sp] = await Promise.all([
    q(E("bars").order("name")), q(E("expenses").order("created_at")), q(E("payments")), q(E("income").order("created_at")),
    q(E("advances").order("created_at", { ascending: false })), q(E("stock_moves").order("created_at")), q(E("drink_passes").order("created_at")),
    q(E("promos").order("created_at")), q(E("redemptions").order("created_at", { ascending: false })), q(E("shares")),
    (S.P && !S.P.full ? Promise.resolve([]) : q(E("audit_log").order("created_at", { ascending: false }).limit(150)).catch(() => [])), rpc("promo_stats", { p_event: eid }), q(E("event_prices")),
    q(E("requests").order("created_at", { ascending: false })).catch(() => []), q(T("request_lines").select("*, requests!inner(event_id)").eq("requests.event_id", eid).order("created_at")).catch(() => []),
    rpc("event_pool", { p_event: eid }).catch(() => []), q(E("bar_close")).catch(() => []), rpc("staff_pay", { p_event: eid }).catch(() => []),
  ]);
  const ev = await evP; if (pre) await pre; else if (S.P.proj.id !== ev.project_id) S.P = await loadProject(ev.project_id); else await refreshTeam();
  S.pid = ev.project_id; S.lastLoad = Date.now();
  S.D = { reqs, rl, pool, bc, sp, ev, bars, expenses, payments, income, advances, moves, passes, promos, reds, shares, log, pstats, prices: Object.fromEntries(prices.map((x) => [x.product_id, num(x.price)])), prmeta: Object.fromEntries(prices.map((x) => [x.product_id, x])) };
  render(); live(eid);
}
async function refreshTeam() {
  const pid = S.P.proj.id;
  try { const [members, invites, people, staff] = await Promise.all([q(T("members").select("*").eq("project_id", pid)), q(T("invites").select("*").eq("project_id", pid).gt("expires_at", new Date().toISOString())),
    q(T("people").select("*").order("name")).catch(() => S.P.people || []), q(T("staff").select("*").eq("project_id", pid).order("created_at")).catch(() => [])]);
    Object.assign(S.P, { members, invites, people, staff }); await loadOffers(S.P); } catch {}
}
let liveT;
function live(eid) {
  const ch = S.sb.channel("ev-" + eid);
  for (const t of ["expenses", "payments", "income", "advances", "stock_moves", "redemptions", "drink_passes"])
    ch.on("postgres_changes", { event: "*", schema: "public", table: t, filter: `event_id=eq.${eid}` }, () => {
      clearTimeout(liveT); liveT = setTimeout(() => { if (S.view === "event" && !ov.classList.contains("on") && Date.now() - (S.lastLoad || 0) > 2500) openEvent(eid); }, 800);
    });
  ch.subscribe(); S.chan = ch;
}
/* ----- режим «смотреть как»: организатор видит мероприятие глазами участника команды; действия заблокированы ----- */
const va = () => (S.viewAs && S.D && S.viewAs.eid === S.D.ev.id ? S.viewAs : null);
const meId = () => va()?.user || S.me.id;
const roOn = () => S.view === "event" && !!va();
const RO_RPC = new Set(["door_log", "door_drinks_left", "door_invite_cache", "door_invite_info", "event_pool", "event_warehouse", "my_warehouse", "warehouse_stock", "promo_stats", "invite_list", "my_invites", "my_passes", "pass_view", "pass_qr", "staff_pay", "card_batches", "open_projects", "pro_by_username", "booking_contact"]);
const roBlock = () => { toast("Режим просмотра — действия отключены"); haptic("error"); return new Error("view-only"); };
const VA_ROLES = [["partner", "Партнёр"], ["chef", "Шеф-бар"], ["bar_lead", "Ответственный за бар"], ["bartender", "Бармен"], ["door_lead", "Ответственный за вход"], ["cashier", "Волонтёр на входе"], ["manager", "Ответственный за статьи"], ["administrator", "Администратор"]];
function aViewAs() {
  const P = S.P, D = S.D, E = D.ev.id;
  const ms = P.members.filter((m) => m.user_id && m.user_id !== S.me.id && (!m.event_id || m.event_id === E));
  const users = [...new Set(ms.map((m) => m.user_id))];
  const lbl = (u) => [...new Set(ms.filter((m) => m.user_id === u).map((m) => ROLES[m.role] || m.role))].join(", ");
  const f = sheet("Смотреть как", `<p class="note">Покажу мероприятие так, как его видит выбранный человек или роль. Менять ничего нельзя — это только просмотр.</p>
    <h3>Люди из команды</h3>${users.map((u) => `<div class="it" data-va="u:${u}"><span class="l"><b>${esc(nm(u))}</b><small>${esc(lbl(u))}</small></span><span class="r">›</span></div>`).join("") || '<div class="empty">В команде пока нет людей с аккаунтом</div>'}
    <h3>Роль целиком</h3>${VA_ROLES.map(([r, t]) => `<div class="it" data-va="r:${r}"><span class="l"><b>${t}</b><small>${r === "bartender" || r === "bar_lead" ? "все бары" : r === "manager" ? "все статьи" : ""}</small></span><span class="r">›</span></div>`).join("")}`, null);
  f.addEventListener("click", (e) => { const it = e.target.closest("[data-va]"); if (!it) return; const [k, v] = it.dataset.va.split(":");
    if (k === "u") S.viewAs = { eid: E, user: v, label: nm(v), rows: ms.filter((m) => m.user_id === v) };
    else S.viewAs = { eid: E, user: "00000000-0000-0000-0000-00000000view", label: VA_ROLES.find((x) => x[0] === v)[1],
      rows: [{ role: v, user_id: "00000000-0000-0000-0000-00000000view", event_id: E, categories: P.cats.map((c) => c.id), bars_all: true, bar_names: [], funcs: [] }] };
    S.tab = null; S.door = null; closeSheet(); haptic("success"); render(); });
}
function perms() {
  const P = S.P, D = S.D, v = va(), me = v ? v.user : S.me.id;
  const rows = v ? v.rows : P.members.filter((m) => m.user_id === me && (!m.event_id || m.event_id === D.ev.id));
  const full = (!v && P.owner) || rows.some((m) => m.role === "partner");
  const fn = new Set(rows.filter((m) => m.role === "project").flatMap((m) => m.funcs || []));
  const cats = new Set([...rows.filter((m) => m.role === "manager").flatMap((m) => m.categories), ...(fn.has("smeta") ? P.cats.map((c) => c.id) : [])]);
  const br = rows.filter((m) => ["manager", "bartender", "bar_lead"].includes(m.role));
  const chef = rows.some((m) => m.role === "chef");
  const wallet = full || chef || fn.has("money") || rows.some((m) => m.role === "administrator");
  const bars = D.bars.filter((b) => full || chef || fn.has("bars") || br.some((m) => m.bars_all || m.bar_names.includes(b.name)));
  const doorLead = full || fn.has("door") || rows.some((m) => m.role === "door_lead");
  const cashier = doorLead || rows.some((m) => m.role === "cashier");
  const roles = new Set(rows.map((m) => m.role));
  return { full, chef, wallet, cats, bars, cashier, doorLead, roles, canCat: (c) => full || cats.has(c) };
}
const cost = (x) => num(x.price) * (num(x.qty) || 1);
const planOf = (x) => (x.plan == null ? null : num(x.plan));
const planTag = (p, f) => { if (p == null) return ""; const d = f - p; return Math.abs(d) < 0.5 ? ` · <span class="okc">по плану</span>` : ` · план ${fmt(p)} <b class="${d > 0 ? "rest" : "okc"}">${d > 0 ? "+" : "−"}${fmt(Math.abs(d))}</b>`; };
// оплата из подотчёта считается оплаченной в смете, только пока на неё хватает подтверждённых денег работника; остальное — долг организатора, ждёт возврата
function effMap() { const D = S.D, key = D.payments.length + "|" + D.advances.map((a) => (a.confirmed_by ? 1 : 0)).join("") + "|" + D.payments.reduce((t, p) => t + num(p.amount), 0) + "|" + D.advances.reduce((t, a) => t + num(a.amount), 0);
  if (D._ek === key) return D._em;
  const cov = {}; for (const a of D.advances) if (a.confirmed_by) cov[a.user_id] = (cov[a.user_id] || 0) + (a.direction === "back" ? -1 : 1) * num(a.amount);
  const em = {}; for (const p of [...D.payments].sort((x, y) => String(x.created_at).localeCompare(String(y.created_at)))) {
    if (!p.advance_user_id) { em[p.id] = num(p.amount); continue; }
    const left = Math.max(0, cov[p.advance_user_id] || 0), e = Math.min(num(p.amount), left); cov[p.advance_user_id] = left - e; em[p.id] = e; }
  D._ek = key; D._em = em; return em; }
const effOf = (p) => effMap()[p.id] ?? num(p.amount);
const paidOf = (id) => S.D.payments.filter((p) => p.expense_id === id).reduce((s, p) => s + effOf(p), 0);
function net(x) { let v = num(x.gross); for (const s of x.steps || []) { const k = num(s.v); if (s.t === "vat") v = v / (1 + k / 100); else if (s.t === "pct") v = v * (1 - k / 100); else v -= k; } return v; }
const incVal = (x) => (x.kind === "partner" ? net(x) : num(x.cash) + num(x.card));
const stepsText = (st) => (st?.length ? st.map((s) => (s.t === "vat" ? `НДС ${s.v}%` : s.t === "pct" ? `−${s.v}%` : `−${fmtN(s.v)} ₸`)).join(" → ") : "без вычетов");
const prod = (id) => S.cat?.products.find((p) => p.id === id);
const walletName = (id) => S.P.wallets.find((w) => w.id === id)?.name || "?";
const catName = (id) => S.P.cats.find((c) => c.id === id)?.name || "Без категории";
function calc() {
  const D = S.D; let C = 0, P = 0; const spentW = {}, adv = {};
  const A = (u) => adv[u] || (adv[u] = { out: 0, back: 0, spent: 0, hand: 0 });
  for (const x of D.expenses) C += cost(x);
  for (const p of D.payments) { const a = num(p.amount); P += effOf(p); if (p.advance_user_id) A(p.advance_user_id).spent += a; else spentW[p.wallet_id] = (spentW[p.wallet_id] || 0) + a; }
  for (const a of D.advances) { if (!a.confirmed_by) continue; const v = num(a.amount), r = A(a.user_id);
    if (a.direction === "back") { r.back += v; spentW[a.wallet_id] = (spentW[a.wallet_id] || 0) - v; } else { r.out += v; spentW[a.wallet_id] = (spentW[a.wallet_id] || 0) + v; } }
  for (const r of Object.values(adv)) r.hand = r.out - r.back - r.spent;
  const I = D.income.reduce((s, x) => s + incVal(x), 0);
  return { C, P, R: C - P, I, profit: I - C, spentW, adv };
}
// склад бара: всё в мл (разливное) или шт (штучное); цены — из снимков в записях
function stock(barId) {
  const by = {};
  for (const m of S.D.moves.filter((m) => m.bar_id === barId)) {
    const r = by[m.product_id] || (by[m.product_id] = { in: 0, free: 0, ret: 0, toStock: 0, open: 0, counted: false, snap: null, freeCost: 0, inCost: 0 });
    const q = num(m.qty);
    if (m.kind === "in") { r.in += q; r.snap = m; r.inCost += moveCost(m); }
    else if (m.kind === "free") { r.free += q; r.freeCost += moveCost(m); }
    else { r.counted = true; if (m.kind === "return") r.ret += q; else if (m.kind === "to_stock") r.toStock += q; else r.open += q; }
  }
  return Object.entries(by).map(([pid, r]) => {
    const p = prod(pid), sn = r.snap || p || {};
    const left = r.ret + r.toStock + r.open, lossPer = num(sn.loss_ml ?? p?.loss_ml), bm = num(sn.bottle_ml ?? p?.bottle_ml);
    r.loss = r.counted && lossPer && bm ? Math.max(0, ((r.in - left) / bm) * lossPer) : 0;
    const sold = r.counted ? r.in - r.free - left - r.loss : null;
    const portions = sold == null ? null : isPour(sn) ? sold / num(sn.portion_ml) : sold;
    const price = S.D.prices?.[pid];
    return { p, pid, ...r, left, sold, portions, price, noPrice: price == null, exp: portions == null || price == null ? null : portions * price };
  }).sort((a, b) => (a.p?.name || "").localeCompare(b.p?.name || ""));
}
const qtyText = (q, p) => (isPour(p) ? `${fq(q)} мл <small>${fq(q / num(p.portion_ml))} порц. · ${fq(q / num(p.bottle_ml))} бут</small>` : `${fq(q)} шт`);
function leftOf(allow, pred) {
  let g = 0;
  const rs = (allow || []).map((r, i) => { if (!(i && r.or)) g++; const used = S.D.reds.filter((x) => pred(x) && x.rule_idx === i).length;
    const label = (i && r.or ? "или " : "") + (r.kind === "product" ? prod(r.product_id)?.name || "?" : r.kind === "group" ? "Любой: " + r.group : "Любой напиток");
    return { ...r, idx: i, grp: g, label, used }; });
  // в группе «или» после выдачи по одному варианту остальные гаснут
  return rs.map((r) => ({ ...r, left: rs.some((o) => o.grp === r.grp && o.idx !== r.idx && o.used) ? 0 : Math.max(0, num(r.qty) - r.used) }));
}

const hasMoney = (u) => (S.D.advances || []).some((a) => a.user_id === u) || num((S.D.sp || []).find((x) => x.user_id === u)?.salary) > 0;
function evGroups(pm) {
  const G = [], add = (k, l, subs) => { subs = subs.filter(Boolean); if (subs.length) G.push([k, l, subs]); };
  const sm = pm.full || pm.cats.size, bb = pm.full || pm.bars.length, ck = pm.full || pm.cashier, ch = pm.full || pm.chef;
  add("smeta", "Смета", [sm && ["smeta", "Все расходы"], sm && ["pay", "К оплате"]]);
  const incOn = pm.full || (pm.bars.length && !pm.chef); // шеф-бар вносит кассу баров во вкладке «Работа»
  add("inc", incOn ? "Доходы" : "Вход", [incOn && ["inc", "Доходы"], ck && ["door", "Вход"]]);
  if (ch) {
    add("prep", "Подготовка", [["req", "Заявки"], ["whs", "Склад"], ["bmenu", "Бары и меню"], pm.full && ["plan", "Закупка"]]);
    add("work", "Работа", [["work", "Работа"]]);
    add("brep", "Отчёт", [evClosed() ? ["rfin", "Финальный"] : ["ronl", "Онлайн"]]);
  } else add("bars", "Бары", [bb && ["bars", "Бары"], bb && ["prices", "Меню"]]);
  add("free", "Гости", [ck && ["free", "Фри-дринки"]]);
  if (pm.full) add("people", "Люди", [["team", "Команда"], ["adv", "Подотчёт"]]);
  else if (hasMoney(meId())) add("people", "Подотчёт", [["adv", "Подотчёт"]]);
  if (pm.full) add("live", "Live", [["live", "Сейчас"]]);
  add("sum", "Итог", [pm.full && ["sum", "Итог"], pm.full && ["sup", "Поставщики"], pm.full && ["log", "История"]]);
  return G;
}
function vEvent() {
  const D = S.D, pm = perms(), G = evGroups(pm); S.grps = G;
  if (!G.some((g) => g[2].some((x) => x[0] === S.tab))) S.tab = G[0] ? G[0][2][0][0] : "adv";
  const act = G.find((g) => g[2].some((x) => x[0] === S.tab)); S.subOf = S.subOf || {}; if (act) S.subOf[act[0]] = S.tab;
  const body = !G.length ? '<div class="box"><div class="empty">Пока нет доступных разделов. Обратитесь к организатору.</div></div>' : { smeta: eSmeta, pay: ePay, inc: eInc, bars: eBars, req: eReq, rep: eRep, whs: eWhs, bmenu: eBMenu, work: eWork, ronl: eROnl, rfin: eRFin, free: eFree, adv: eAdv, door: eDoor, sup: eSup, plan: ePlan, prices: ePrices, sum: eSum, live: eLive, team: eTeam, log: eLog }[S.tab](pm);
  const vb = va() ? `<div class="box" style="border:2px solid #e0a800;display:flex;align-items:center;gap:8px;position:sticky;top:0;z-index:5"><span style="flex:1">👁 Вы смотрите как <b>${esc(va().label)}</b> · только просмотр</span><button class="btn s" data-a="viewAsOff">Выйти</button></div>` : "";
  return vb + `<div class="head"><div class="bh" style="padding:0"><h1>${esc(D.ev.name)}</h1>${pm.full ? '<span><button class="lnk" data-a="compare">Сравнить</button> · <button class="lnk" data-a="viewAs">Смотреть как</button> · <button class="lnk" data-a="editEvent">Настройки</button></span>' : ""}</div>
  <div class="sub">${esc(fdate(D.ev.date))}${D.ev.start_time ? " · " + esc(D.ev.start_time) : ""}${D.ev.status === "closed" ? " · закрыто" : ""} · ${esc(S.P.proj.name)}</div>${D.ev.location || D.ev.location_url ? `<div class="sub">📍 ${/^https?:\/\//i.test(D.ev.location_url || "") ? `<a href="${esc(D.ev.location_url)}" target="_blank" rel="noopener">${esc(D.ev.location || "Открыть в 2ГИС")}</a>` : esc(D.ev.location || "")}</div>` : ""}</div>
  <nav class="tabs">${G.map((g) => `<button class="tab${act === g ? " on" : ""}" data-a="grp" data-id="${g[0]}">${g[1]}</button>`).join("")}</nav>
  ${act && act[2].length > 1 ? `<nav class="subtabs">${act[2].map(([k, l]) => `<button class="stab${S.tab === k ? " on" : ""}" data-a="tab" data-id="${k}">${l}</button>`).join("")}</nav>` : ""}${S.tab === "bars" ? phaseBox("bars", pm.full || pm.chef, pm.full) : ""}${body}
  ${pm.bars.length && (!pm.full || ["bars", "free", "work"].includes(S.tab)) ? '<button class="btn p fab" data-a="scan">Фри-дринк · QR</button>' : ""}`;
}
const kpis = (list) => `<div class="kpis">${list.map(([l, v, c]) => `<div class="kpi"><b${c ? ` style="color:${c}"` : ""}>${v}</b><span>${l}</span></div>`).join("")}</div>`;

/* ----- смета ----- */
const foldGet = (k) => { try { return !!JSON.parse(localStorage.getItem("fold") || "{}")[k]; } catch { return false; } };
const foldSet = (k, v) => { try { const o = JSON.parse(localStorage.getItem("fold") || "{}"); if (v) o[k] = 1; else delete o[k]; localStorage.setItem("fold", JSON.stringify(o)); } catch {} };
function eSmeta(pm) {
  const D = S.D, c = calc(), qs = S.q.toLowerCase();
  const cats = S.P.cats.filter((x) => pm.canCat(x.id));
  const list = pm.full && D.expenses.some((x) => !x.category_id) ? [...cats, { id: null, name: "Без категории" }] : cats;
  const mine = D.expenses.filter((x) => pm.canCat(x.category_id));
  const C = mine.reduce((s, x) => s + cost(x), 0), P = mine.reduce((s, x) => s + paidOf(x.id), 0);
  const top = pm.full ? kpis([["Расходы", fmt(c.C)], ["Осталось оплатить", fmt(c.R), c.R > 0.5 ? "var(--warn)" : ""], ["Доходы", fmt(c.I)], ["Прибыль", fmt(c.profit), c.profit < 0 ? "var(--warn)" : "var(--ok)"]])
    : kpis([["Расходы моих категорий", fmt(C)], ["Осталось оплатить", fmt(C - P), C - P > 0.5 ? "var(--warn)" : ""]]);
  if (!list.length) return top + '<div class="box"><div class="empty">Вам не назначены категории расходов.</div></div>';
  return top + (pm.full ? '<div style="display:flex;gap:8px;margin-bottom:8px"><button class="btn w" data-a="exportSmeta" style="flex:1">📊 Excel</button><button class="btn w" data-a="exportSmetaPdf" style="flex:1">📄 PDF</button></div>' : "") + (D.ev.status !== "closed" ? '<button class="btn w" data-a="recog" data-id="exp" style="margin-bottom:12px">📷 Распознать чек, список или запись от руки</button>' : "")
    + `<input id="q" type="search" placeholder="Поиск по статьям" value="${esc(S.q)}" style="margin-bottom:12px;background:var(--bg)">` + list.map((cat) => {
    let xs = D.expenses.filter((x) => (x.category_id || null) === cat.id);
    const tot = xs.reduce((s, x) => s + cost(x), 0), hasP = xs.some((x) => x.plan != null), ptot = xs.reduce((s, x) => s + (planOf(x) ?? 0), 0), rest = xs.reduce((s, x) => s + cost(x) - paidOf(x.id), 0);
    if (qs) { xs = xs.filter((x) => `${x.title} ${x.payee || ""} ${x.note || ""}`.toLowerCase().includes(qs)); if (!xs.length) return ""; }
    const fk = cat.id || "none", fold = !qs && foldGet(fk);
    if (fold) return `<div class="box"><div class="bh fold" data-a="fold" data-id="${fk}"><h2><span class="chev">▸</span> ${esc(cat.name)} <small class="mut">· ${xs.length}</small></h2><span class="r"><b>${fmt(tot)}</b>${rest > 0.5 ? `<br><small class="rest">к оплате ${fmt(rest)}</small>` : ""}</span></div></div>`;
    return `<div class="box"><div class="bh fold" data-a="fold" data-id="${fk}"><h2><span class="chev">▾</span> ${esc(cat.name)}</h2><span class="r"><b>${fmt(tot)}</b>${hasP ? `<br><small class="${tot - ptot > 0.5 ? "rest" : "mut"}">план ${fmt(ptot)}</small>` : ""}${rest > 0.5 ? `<br><small class="rest">к оплате ${fmt(rest)}</small>` : ""}</span></div>
    ${xs.map((x) => { const C = cost(x), R = C - paidOf(x.id);
      return swRow(x, pm, `<div class="it" data-a="editExp" data-id="${x.id}"><span class="l">${x.flagged ? '<span class="flag"></span>' : ""}${esc(x.title)}<small>${num(x.price) ? `${fmtN(x.price)} × ${fq(x.qty)}` : "цена не указана"}${planTag(planOf(x), C)}${x.payee ? " · кому: " + esc(x.payee) : ""}${x.receipt_file_id ? " · 📎 чек" : ""}</small>${payByText(x) ? `<span class="pbw"><button type="button" class="pb" data-a="payBy" data-id="${x.id}">оплачено: ${esc(payByText(x))}</button></span>` : ""}</span>
      <span class="r">${C ? fmt(C) : "—"}<small class="${R > 0.5 ? "rest" : "okc"}">${R > 0.5 ? "к оплате " + fmt(R) : C ? "оплачено" : ""}</small></span></div>`); }).join("") || `<div class="empty">Пусто</div>`}
    ${cat.id && D.ev.status !== "closed" ? `<button class="lnk" data-a="addExp" data-id="${cat.id}">+ Строка</button>` : ""}</div>`;
  }).join("") + (qs && !list.some((cat) => D.expenses.some((x) => (x.category_id || null) === cat.id && `${x.title} ${x.payee || ""} ${x.note || ""}`.toLowerCase().includes(qs))) ? '<div class="box"><div class="empty">Ничего не найдено</div></div>' : "") + '<p class="note" style="padding:0 4px">Быстрее — написать боту: «Лёд 15000» или прислать фото чека с подписью.</p>';
}
function aExp(id, catId) {
  const pm = perms(), D = S.D;
  const x = id ? D.expenses.find((e) => e.id === id) : { category_id: catId, title: "", price: "", qty: 1, payee: "", note: "", flagged: false };
  if (!x) return;
  const pays = id ? D.payments.filter((p) => p.expense_id === id) : [];
  const cats = S.P.cats.filter((c) => pm.canCat(c.id));
  const f = sheet(id ? "Строка сметы" : "Новая строка", `<label>Статья<input name="t" required list="hl" value="${esc(x.title)}" placeholder="Бармены, лёд, охрана…"></label><datalist id="hl"></datalist>
  <div class="g2"><label>Цена<input name="p" inputmode="decimal" value="${num(x.price) ? esc(fmtN(x.price)) : ""}" placeholder="пока неизвестна"></label><label>Количество<input name="q" inputmode="decimal" value="${esc(x.qty)}"></label></div>
  <label>План, ₸ <small class="mut">(по желанию — для сравнения план/факт)</small><input name="pl" inputmode="decimal" value="${x.plan != null ? esc(fmtN(x.plan)) : ""}" placeholder="сумма по плану"></label>
  <label>Категория<select name="c">${opts(cats.map((c) => [c.id, c.name]), x.category_id)}</select></label>
  <label>Кому платить<input name="pe" value="${esc(x.payee || "")}" placeholder="Имя, телефон, реквизиты"></label>
  <label>Заметка<input name="no" value="${esc(x.note || "")}"></label>
  <label class="chk"><input type="checkbox" name="fl"${x.flagged ? " checked" : ""}> Под вопросом</label>
  ${id ? "" : `<label class="chk"><input type="checkbox" name="paid"> Уже оплачено</label><label id="pwb" style="display:none">Из чьих денег<select name="pw">${opts(payOpts(pm), defPay(pm))}</select></label>`}
  ${id ? `<div><h3>Оплаты</h3>${pays.map((p) => `<div class="it st"><span class="l">${fmt(p.amount)} · ${p.wallet_id ? esc(walletName(p.wallet_id)) : "из подотчёта: " + esc(nm(p.advance_user_id))}<small>${esc(nm(p.created_by))} · ${ftime(p.created_at)}</small></span>${pm.full || p.created_by === meId() ? `<button type="button" class="btn s d" data-rp="${p.id}">✕</button>` : ""}</div>`).join("") || '<p class="note">Ещё не оплачено.</p>'}
  <button type="button" class="btn s" data-pay>+ Оплата</button>${x.created_by ? `<p class="note">Добавил ${esc(nm(x.created_by))} · ${ftime(x.created_at)}</p>` : ""}</div>` : ""}`,
    async (f) => { const d = { title: fv(f, "t"), price: num(fv(f, "p")), qty: num(fv(f, "q")) || 1, plan: fv(f, "pl") ? num(fv(f, "pl")) : null, category_id: fv(f, "c"), payee: fv(f, "pe") || null, note: fv(f, "no") || null, flagged: f.elements.fl.checked };
      if (!d.title) return false;
      if (id) return void (await q(T("expenses").update(d).eq("id", id)));
      const paid = f.elements.paid?.checked, total = d.price * d.qty; if (paid && !total) return toast("Укажите цену, чтобы отметить оплату"), false;
      const row = await q(T("expenses").insert({ ...d, event_id: D.ev.id, created_by: meId() }).select("id").single());
      if (paid) await q(T("payments").insert(payRow(row.id, total, fv(f, "pw"), D.ev.id))); },
    { del: id && (pm.full || x.created_by === meId()) ? async () => q(T("expenses").delete().eq("id", id)) : null });
  f.elements.paid?.addEventListener("change", () => { f.querySelector("#pwb").style.display = f.elements.paid.checked ? "" : "none"; });
  f.querySelectorAll("[data-rp]").forEach((b) => (b.onclick = async () => { try { await q(T("payments").delete().eq("id", b.dataset.rp)); closeSheet(); reload(); } catch {} }));
  f.querySelector("[data-pay]")?.addEventListener("click", () => { closeSheet(); aPay(id); });
  fillHints(f, () => S.hints?.exp?.[catName(fv(f, "c"))]); f.elements.c.addEventListener("change", () => fillHints(f, () => S.hints?.exp?.[catName(fv(f, "c"))]));
}
function payOpts(pm) {
  const D = S.D, workers = [...new Set([...S.P.members.filter((m) => m.role !== "partner" && (!m.event_id || m.event_id === D.ev.id)).map((m) => m.user_id), ...D.advances.map((a) => a.user_id)])];
  return pm.full ? [...S.P.wallets.map((w) => ["w:" + w.id, w.name]), ...workers.map((u) => ["a:" + u, "Подотчёт · " + nm(u)])] : [["a:" + meId(), "Из моего подотчёта или своих"]];
}
const payRow = (expense_id, amount, w, ev) => ({ expense_id, event_id: ev, amount, wallet_id: w.startsWith("w:") ? w.slice(2) : null, advance_user_id: w.startsWith("a:") ? w.slice(2) : null, created_by: meId() });
const lastPayW = () => { try { return localStorage.getItem("pay_w") || ""; } catch { return ""; } };
const saveLastW = (w) => { try { localStorage.setItem("pay_w", w); } catch {} };
const defPay = (pm) => { const o = payOpts(pm), mine = pm.full ? S.P.wallets.find((w) => w.user_id === meId()) : null; return mine ? "w:" + mine.id : (o.find((x) => x[0] === lastPayW()) || o[0])[0]; };
const payLbl = (pm, v) => payOpts(pm).find((x) => x[0] === v)?.[1] || "";
const isPaid = (x) => cost(x) > 0.5 && cost(x) - paidOf(x.id) <= 0.5;
const swRow = (x, pm, row) => { if (S.D.ev.status === "closed") return row; const paid = isPaid(x);
  return `<div class="sw" data-sw="${x.id}" data-st="${paid ? "p" : "u"}"><div class="swb swl">✓ Оплачено</div><div class="swb swr ${paid ? "un" : "dl"}">${paid ? "↺ Не оплачено" : "🗑 Удалить"}</div>${row}</div>`; };
const swD = (kind, id, row) => (S.D.ev.status === "closed" ? row : `<div class="sw" data-sw="${id}" data-st="d" data-k="${kind}"><div class="swb swr dl">🗑 Удалить</div>${row}</div>`);
const swD2 = (ok, kind, id, row) => (ok ? swD(kind, id, row) : row);
const RESTORE_NOTE = '<p class="note">Если ошиблись, удалённое можно вернуть во вкладке «История».</p>';
function swDelK(kind, id) {
  const pm = perms(), D = S.D, mine = (x) => pm.full || x?.created_by === meId();
  if (kind === "inc") { const x = D.income.find((i) => i.id === id); if (!x || !pm.full || x.source === "door") return;
    return void sheet("Удалить доход?", `<p><b>${esc(x.title)}</b> · ${fmt(x.kind === "partner" ? net(x) : incVal(x))}</p>${RESTORE_NOTE}`, async () => q(T("income").delete().eq("id", id)), { saveText: "Удалить" }); }
  if (kind === "req") { const r = rqOf(id); if (!r) return; return void reqDel(id); }
  if (kind === "move") { const m = D.moves.find((x) => x.id === id); if (!m) return;
    if (m.redemption_id) return void toast("Это фри-дринк по QR: отмените во вкладке «Фри-дринки»");
    if (!mine(m)) return void toast("Удалять может автор записи или организатор");
    return void sheet("Удалить запись?", `<p>${esc(MOVE[m.kind])} · ${esc(pShort(prod(m.product_id)))}</p>${RESTORE_NOTE}`, async () => (m.kind === "open_left" ? rpc("undo_open_left", { p_move: id }) : q(T("stock_moves").delete().eq("id", id))), { saveText: "Удалить" }); }
  if (kind === "price") { const p = prod(id); if (!p) return;
    return void sheet("Убрать цену?", `<p><b>${esc(pShort(p))}</b>${D.prices[id] != null ? " · " + fmt(D.prices[id]) : ""}</p>${RESTORE_NOTE}`, async () => { const d = prD(); d.add = d.add.filter((x) => x !== id); delete d.v[id]; prKeep(); if (D.prices[id] != null) await q(T("event_prices").delete().eq("event_id", D.ev.id).eq("product_id", id)); }, { saveText: "Удалить" }); }
  if (kind === "pass") { const x = D.passes.find((p) => p.id === id); if (!x || !pm.full) return;
    return void sheet("Удалить QR?", `<p><b>${esc(x.holder_name || "Разовый QR")}</b></p>${RESTORE_NOTE}`, async () => q(T("drink_passes").delete().eq("id", id)), { saveText: "Удалить" }); }
  if (kind === "promo") { const x = D.promos.find((p) => p.id === id); if (!x || !pm.full) return;
    return void sheet("Удалить фри дринк для гостей?", `<p><b>${esc(x.name)}</b></p>${RESTORE_NOTE}`, async () => q(T("promos").delete().eq("id", id)), { saveText: "Удалить" }); }
}
async function swPay(id) {
  const pm = perms(), D = S.D, x = D.expenses.find((e) => e.id === id); if (!x) return;
  const rest = Math.max(cost(x) - paidOf(id), 0); if (rest < 0.5) { toast("Укажите цену, чтобы отметить оплату"); return reload(); }
  const w = defPay(pm);
  try { await q(T("payments").insert(payRow(id, rest, w, D.ev.id))); haptic("success"); toast(`Оплачено ${fmt(rest)} · ${payLbl(pm, w)}`); } catch {}
  reload();
}
async function swUnpay(id) {
  const pm = perms(), D = S.D, ps = D.payments.filter((p) => p.expense_id === id), ok = ps.filter((p) => pm.full || p.created_by === meId());
  if (!ok.length) { toast("Нет прав снять оплату"); return reload(); }
  try { await q(T("payments").delete().in("id", ok.map((p) => p.id))); haptic("success"); toast(ok.length < ps.length ? "Снята только ваша часть оплат" : "Оплата снята"); } catch {}
  reload();
}
function swDel(id) {
  const pm = perms(), D = S.D, x = D.expenses.find((e) => e.id === id); if (!x) return;
  if (!(pm.full || x.created_by === meId())) { toast("Удалять может автор строки или организатор"); return; }
  const n = D.payments.filter((p) => p.expense_id === id).length;
  sheet("Удалить статью?", `<p><b>${esc(x.title)}</b> · ${fmt(cost(x))}${n ? `<br>Вместе со статьёй удалятся отметки об оплате (${n}).` : ""}</p>`, async () => q(T("expenses").delete().eq("id", id)), { saveText: "Удалить" });
}
function payByText(x) { const ps = S.D.payments.filter((p) => p.expense_id === x.id); if (!ps.length) return "";
  return [...new Set(ps.map((p) => (p.wallet_id ? walletName(p.wallet_id) : "бюджет " + nm(p.advance_user_id) + (effOf(p) < num(p.amount) - 0.5 ? " · ждёт возврата" : ""))))].join(", "); }
function aPayBy(id) {
  const pm = perms(), D = S.D, x = D.expenses.find((e) => e.id === id); if (!x) return;
  const ps = D.payments.filter((p) => p.expense_id === id); if (!ps.length) return;
  const W = S.P.wallets.map((w) => [w.id, w.name]);
  const row = (p) => { const adv = !!p.advance_user_id, covered = effOf(p) >= num(p.amount) - 0.5;
    if (!pm.full) return `<div class="it st"><span class="l">${fmt(p.amount)}<small>${adv ? "бюджет: " + esc(nm(p.advance_user_id)) : esc(walletName(p.wallet_id))}</small></span></div>`;
    return `<label>${fmt(p.amount)} · ${adv ? "сейчас: бюджет " + esc(nm(p.advance_user_id)) : "сейчас: " + esc(walletName(p.wallet_id))}
      <select data-pid="${p.id}" data-cur="${p.wallet_id || ""}"${adv && !covered ? " disabled" : ""}>${adv ? '<option value="">— оставить бюджет сотрудника</option>' : ""}${opts(W, p.wallet_id)}</select>
      ${adv && !covered ? '<small class="note">Ждёт возврата сотруднику. Вернуть: Подотчёт → «Рассчитаться». После его подтверждения здесь можно выбрать, из какого кошелька это закрыто.</small>' : ""}</label>`; };
  sheet("Кем оплачено: " + x.title, ps.map(row).join(""), pm.full ? async (f) => { for (const sel of f.querySelectorAll("[data-pid]")) { if (sel.disabled || !sel.value || sel.value === sel.dataset.cur) continue; await rpc("payment_source", { p_payment: sel.dataset.pid, p_wallet: sel.value }); } } : null);
}
function aPayMulti() {
  const pm = perms(), D = S.D, sel = S.xpSel ||= new Set();
  const xs = D.expenses.filter((x) => sel.has(x.id) && pm.canCat(x.category_id) && cost(x) - paidOf(x.id) > 0.5);
  if (!xs.length) return toast("Отметьте статьи галочками");
  const tot = xs.reduce((t, x) => t + cost(x) - paidOf(x.id), 0);
  sheet(`Оплата: ${xs.length} ${xs.length < 5 ? "статьи" : "статей"}`, `<div class="box" style="margin:0">${xs.map((x) => `<div class="it st"><span class="l">${esc(x.title)}<small>${esc(catName(x.category_id))}</small></span><span class="r">${fmt(cost(x) - paidOf(x.id))}</span></div>`).join("")}</div>
  <label>Сумма счёта<input name="a" inputmode="decimal" value="${esc(fmtN(tot))}" required></label><label>Из чьих денег<select name="w">${opts(payOpts(pm), defPay(pm))}</select></label>
  <p class="note">Итого по отмеченным ${fmt(tot)}. Если платите меньше — деньги пойдут по порядку списка, остальное останется к оплате.</p>`,
    async (f) => { let a = num(fv(f, "a")), w = fv(f, "w"); if (!a || !w) return false; if (a > tot + 0.5) return toast("Больше, чем нужно оплатить"), false;
      const rows = []; for (const x of xs) { if (a <= 0.005) break; const v = Math.min(a, cost(x) - paidOf(x.id)); rows.push(payRow(x.id, v, w, D.ev.id)); a -= v; }
      await q(T("payments").insert(rows)); saveLastW(w); S.xpSel = new Set(); toast(`Оплачено статей: ${rows.length}`); }, { saveText: "Отметить оплату" });
}
function aPay(id) {
  const pm = perms(), D = S.D, x = D.expenses.find((e) => e.id === id); if (!x) return;
  const rest = Math.max(cost(x) - paidOf(id), 0);
  const o = payOpts(pm);
  sheet("Оплата: " + x.title, `<label>Сумма<input name="a" inputmode="decimal" value="${esc(fmtN(rest))}" required></label><label>Из чьих денег<select name="w">${opts(o, defPay(pm))}</select></label>
  ${x.payee ? `<p class="note">Кому: ${esc(x.payee)}</p>` : ""}${pm.full ? "" : '<p class="note">Спишется с вашего подотчёта. Если аванса не хватило — вам вернут разницу.</p>'}`,
    async (f) => { const a = num(fv(f, "a")), w = fv(f, "w"); if (!a || !w) return false;
      await q(T("payments").insert(payRow(id, a, w, D.ev.id))); saveLastW(w); },
    { saveText: "Отметить оплату" });
}
function ePay(pm) {
  const D = S.D, xs = D.expenses.filter((x) => pm.canCat(x.category_id) && cost(x) - paidOf(x.id) > 0.5);
  if (!xs.length) return '<div class="box"><div class="empty">Всё оплачено.</div></div>';
  const tot = xs.reduce((s, x) => s + cost(x) - paidOf(x.id), 0), sel = (S.xpSel ||= new Set());
  const cs = [...new Set(xs.map((x) => x.category_id))], fc = cs.includes(S.xpCat) ? S.xpCat : "", vis = fc ? xs.filter((x) => x.category_id === fc) : xs;
  const chosen = xs.filter((x) => sel.has(x.id)), cs_ = chosen.reduce((s, x) => s + cost(x) - paidOf(x.id), 0);
  return kpis([["Всего к оплате", fmt(tot), "var(--warn)"], ["Строк", xs.length]])
    + `<div class="box"><div class="row2">${cs.length > 1 ? `<select id="xpc" style="min-height:40px">${opts([["", "Все категории"], ...cs.map((c) => [c || "", catName(c)])], fc)}</select>` : ""}<button class="btn s" data-a="xpAll">${vis.every((x) => sel.has(x.id)) ? "Снять выбор" : "Выбрать все"}</button></div>
    <button class="btn p w" id="xpb" data-a="payMulti" style="margin-top:8px"${chosen.length ? "" : " disabled"}>${chosen.length ? `Оплатить выбранные: ${chosen.length} · ${fmt(cs_)}` : "Отметьте статьи галочками для общей оплаты"}</button></div>`
    + `<div class="box">${vis.map((x) => swRow(x, pm, `<div class="it" data-a="pay" data-id="${x.id}"><label class="pk" data-stay style="padding:8px 10px 8px 0"><input type="checkbox" data-xp="${x.id}"${sel.has(x.id) ? " checked" : ""}></label><span class="l">${x.flagged ? '<span class="flag"></span>' : ""}<b>${esc(x.title)}</b><small>${esc(catName(x.category_id))}${x.payee ? " · кому: " + esc(x.payee) : ""} · ${esc(nm(x.created_by))}</small></span><span class="r"><b class="rest">${fmt(cost(x) - paidOf(x.id))}</b><small>${pm.full ? "оплатить ›" : "оплатил ›"}</small></span></div>`)).join("")}</div><p class="note" style="padding:0 4px">Быстрая оплата: проведите по строке влево.</p>`;
}

/* ----- доходы ----- */
function eInc(pm) {
  const D = S.D, I = (k) => D.income.filter((x) => x.kind === k);
  const sum = (xs) => xs.reduce((s, x) => s + incVal(x), 0);
  const cashRows = (xs) => xs.map((x) => swD2(pm.full && x.source !== "door", "inc", x.id, `<div class="it" data-a="editInc" data-id="${x.id}"><span class="l">${esc(x.title)}<small>нал ${fmt(x.cash)} · безнал ${fmt(x.card)}</small></span><span class="r"><b>${fmt(incVal(x))}</b></span></div>`)).join("");
  let h = "";
  if (pm.full) h += kpis([["Доходы всего", fmt(sum(D.income))], ["Партнёры", fmt(sum(I("partner")))], ["Вход", fmt(sum(I("entrance")))], ["Бары", fmt(sum(I("bar")))], ["Мерч", fmt(sum(I("merch")))], ["Наличные / безнал", `${fmtN(D.income.reduce((s, x) => s + (x.kind === "partner" ? 0 : num(x.cash)), 0))} / ${fmtN(D.income.reduce((s, x) => s + (x.kind === "partner" ? 0 : num(x.card)), 0))}`]]);
  if (pm.full && D.ev.status !== "closed") h += '<button class="btn w" data-a="recog" data-id="inc" style="margin-bottom:12px">📷 Распознать доходы: фото, список или запись от руки</button>';
  if (pm.full) h += `<div class="box"><div class="bh"><h2>Партнёры</h2><button class="lnk" data-a="addInc" data-id="partner">+ Партнёр</button></div>${I("partner").map((x) => swD("inc", x.id, `<div class="it" data-a="editInc" data-id="${x.id}"><span class="l">${esc(x.title)}<small>${fmt(x.gross)} · ${esc(stepsText(x.steps))}</small></span><span class="r"><b>${fmt(net(x))}</b><small>на руки</small></span></div>`)).join("") || '<div class="empty">У каждого партнёра своя цепочка вычетов: НДС, комиссии, фиксированные суммы.</div>'}</div>`;
  if (pm.cashier) h += `<div class="box"><div class="bh"><h2>Вход</h2><button class="lnk" data-a="addInc" data-id="entrance">+ Касса</button></div>${cashRows(I("entrance")) || '<div class="empty">Внесите кассу входа: наличные и безнал.</div>'}</div>`;
  for (const b of pm.bars) { const xs = I("bar").filter((x) => x.bar_id === b.id);
    h += `<div class="box"><div class="bh"><h2>Касса · ${esc(b.name)}</h2><button class="lnk" data-a="addInc" data-id="bar:${b.id}">+ Касса</button></div>${cashRows(xs) || '<div class="empty">Можно вносить по сменам или одной суммой в конце.</div>'}</div>`; }
  if (pm.full) h += `<div class="box"><div class="bh"><h2>Мерч</h2><button class="lnk" data-a="addInc" data-id="merch">+ Касса</button></div>${cashRows(I("merch")) || '<div class="empty">Продажи мерча.</div>'}</div>`;
  return h;
}
function aInc(id, kindArg) {
  const D = S.D, P = S.P, x = id ? D.income.find((i) => i.id === id) : { kind: kindArg.split(":")[0], bar_id: kindArg.split(":")[1] || null, title: "", cash: "", card: "", gross: "", steps: [] };
  if (!x) return;
  const pm = perms(), isP = x.kind === "partner";
  const KN = { partner: "Партнёр", entrance: "Вход", bar: "Касса бара", merch: "Мерч" };
  if (!id && x.kind === "bar") x.title = "Касса " + (D.bars.find((b) => b.id === x.bar_id)?.name || "");
  if (!id && x.kind === "entrance") x.title = "Вход";
  if (!id && x.kind === "merch") x.title = "Мерч";
  const vatStep = (x.steps || []).find((s) => s.t === "vat"); let vr = vatStep ? num(vatStep.v) : vatRate();
  const sr = (s) => `<div class="g3 sr"><select>${opts([["pct", "Комиссия, %"], ["fixed", "Фикс. сумма, ₸"]], s.t)}</select><input inputmode="decimal" value="${esc(s.v ?? "")}" placeholder="0"><button type="button" class="btn s d rm">✕</button></div>`;
  const body = isP ? `<label>Партнёр<input name="t" required list="hl" value="${esc(x.title)}" placeholder="Ягерь, Red Bull…"></label><datalist id="hl"></datalist><label>Сумма по договору, ₸<input name="g" inputmode="decimal" value="${num(x.gross) ? esc(fmtN(x.gross)) : ""}"></label>
    <label class="chk"><input type="checkbox" name="vat"${vatStep ? " checked" : ""}> <span id="vl">С НДС ${fmtN(vr)}%</span></label>
    <div><h3>Вычеты по порядку</h3><div class="chips" style="margin:8px 0">${P.tpls.map((t) => `<button type="button" class="chip" data-tpl="${t.id}">${esc(t.name)}</button>`).join("")}</div>
    <div id="sl" style="display:grid;gap:6px">${(x.steps || []).filter((s) => s.t !== "vat").map(sr).join("")}</div>
    <div class="row2"><button type="button" class="btn s" id="sa">+ Вычет</button><button type="button" class="btn s" id="st">Сохранить схему</button></div>
    <div id="tn" style="display:none;margin-top:6px"><div class="g3" style="grid-template-columns:1fr auto"><input name="tnm" placeholder="Название схемы, например «Kaspi + агент»"><button type="button" class="btn s" id="tsv">Сохранить</button></div></div>
    <p class="note" id="vn">НДС выделяется из суммы первым шагом, каждая комиссия считается от остатка после предыдущего шага.</p><p class="big" id="pv" style="font-size:20px"></p></div>`
    : `<label>Название<input name="t" required list="hl" value="${esc(x.title)}"></label><datalist id="hl"></datalist><div class="g2"><label>Наличные<input name="c" inputmode="decimal" value="${num(x.cash) ? esc(fmtN(x.cash)) : ""}"></label><label>Безнал / Каспи<input name="k" inputmode="decimal" value="${num(x.card) ? esc(fmtN(x.card)) : ""}"></label></div>`;
  const read = (f) => [...(isP && f.elements.vat.checked ? [{ t: "vat", v: vr }] : []), ...[...f.querySelectorAll(".sr")].map((r) => ({ t: r.querySelector("select").value, v: num(r.querySelector("input").value) })).filter((s) => s.v)];
  const f = sheet(KN[x.kind], body, async (f) => { const t = fv(f, "t"); if (!t) return false;
    const d = isP ? { title: t, gross: num(fv(f, "g")), steps: read(f) } : { title: t, cash: num(fv(f, "c")), card: num(fv(f, "k")) };
    await q(id ? T("income").update(d).eq("id", id) : T("income").insert({ ...d, kind: x.kind, bar_id: x.bar_id, event_id: D.ev.id, created_by: meId() })); },
    { del: id && pm.full && x.source !== "door" ? async () => q(T("income").delete().eq("id", id)) : null });
  fillHints(f, () => S.hints?.inc?.[x.kind]);
  if (!isP) return;
  const upd = () => { const g = num(f.elements.g.value); f.querySelector("#pv").textContent = g ? "На руки: " + fmt(net({ gross: g, steps: read(f) })) : ""; };
  f.addEventListener("input", upd); f.addEventListener("change", upd); upd();
  f.querySelector("#sl").addEventListener("click", (e) => { if (e.target.classList.contains("rm")) { e.target.parentElement.remove(); upd(); } });
  f.querySelector("#sa").onclick = () => { f.querySelector("#sl").insertAdjacentHTML("beforeend", sr({ t: "pct", v: "" })); upd(); };
  const applyTpl = (t) => { const v = t.steps.find((s) => s.t === "vat"); f.elements.vat.checked = !!v; if (v) { vr = num(v.v); f.querySelector("#vl").textContent = `С НДС ${fmtN(vr)}%`; }
    f.querySelector("#sl").innerHTML = t.steps.filter((s) => s.t !== "vat").map(sr).join(""); upd(); };
  f.querySelectorAll("[data-tpl]").forEach((b) => (b.onclick = () => applyTpl(P.tpls.find((t) => t.id === b.dataset.tpl))));
  f.querySelector("#st").onclick = () => { const st = read(f); if (!st.length) return toast("Отметьте НДС или добавьте вычет");
    const tn = f.querySelector("#tn"); tn.style.display = ""; f.elements.tnm.value ||= stepsText(st); f.elements.tnm.focus(); f.elements.tnm.select(); };
  f.querySelector("#tsv").onclick = async () => { const st = read(f), name = fv(f, "tnm"); if (!st.length) return toast("Отметьте НДС или добавьте вычет"); if (!name) return toast("Введите название");
    try { const [t] = await q(T("deduction_templates").insert({ project_id: P.proj.id, name, steps: st }).select()); P.tpls.push(t);
      f.querySelector(".chips").insertAdjacentHTML("beforeend", `<button type="button" class="chip on" data-tpl="${t.id}">${esc(t.name)}</button>`);
      f.querySelector(`[data-tpl="${t.id}"]`).onclick = () => applyTpl(t); f.querySelector("#tn").style.display = "none"; f.elements.tnm.value = ""; toast("Схема «" + name + "» сохранена"); } catch {} };
  f.elements.tnm.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); f.querySelector("#tsv").click(); } });
}

/* ----- бары и склад ----- */
const MOVE = { in: "Поступило", free: "Бесплатно", return: "Возврат поставщику", to_stock: "На мой склад", open_left: "Открытая бутылка" };
const snap = (p) => ({ bottle_ml: p.bottle_ml, portion_ml: p.portion_ml, bottle_cost: p.bottle_cost, sale_price: p.sale_price, loss_ml: p.loss_ml || 0 });
const unitWord = (p) => (isKeg(p) ? "кег" : isPour(p) ? "бут" : "шт");
function eBars(pm) {
  const D = S.D; let bar = pm.bars.find((b) => b.id === S.barId) || pm.bars[0];
  if (!bar) return `<div class="empty">В этом мероприятии пока нет баров</div>${pm.full || pm.chef ? '<button class="btn p" data-a="editBar">+ Добавить бар</button>' : ""}`;
  S.barId = bar.id;
  const rows = stock(bar.id), cash = D.income.filter((x) => x.kind === "bar" && x.bar_id === bar.id).reduce((s, x) => s + incVal(x), 0);
  const noPrice = rows.filter((r) => r.noPrice).length;
  const all = rows.length && rows.every((r) => r.counted) && !noPrice, exp = rows.reduce((s, r) => s + (r.exp || 0), 0), diff = cash - exp;
  const freeCost = rows.reduce((s, r) => s + r.freeCost, 0), inCost = rows.reduce((s, r) => s + r.inCost, 0);
  const moves = D.moves.filter((m) => m.bar_id === bar.id).slice().reverse();
  const bad = all && exp && Math.abs(diff) > exp * 0.03;
  return `<nav class="tabs">${pm.bars.map((b) => `<button class="tab${b.id === bar.id ? " on" : ""}" data-a="bar" data-id="${b.id}">${esc(b.name)}</button>`).join("")}${pm.full || pm.chef ? '<button class="tab" data-a="editBar">+ Бар</button>' : ""}</nav>
  ${kpis([["Касса бара", fmt(cash)], ["Должно быть по складу", all ? fmt(exp) : "—"], ["Расхождение", all ? (diff >= 0 ? "+" : "") + fmt(diff) : "—", all ? (bad ? "var(--warn)" : "var(--ok)") : ""], ["Бесплатно (себест.)", fmt(freeCost)]])}
  ${rows.length && rows.some((r) => !r.counted) ? `<p class="note" style="padding:0 4px 8px">Остатки внесены по ${rows.filter((r) => r.counted).length} из ${rows.length} позиций — сверка посчитается, когда будут все.</p>` : ""}
  ${noPrice ? `<p class="note rest" style="padding:0 4px 8px">Нет цены продажи у ${noPrice} поз. — укажите во вкладке «Цены».</p>` : ""}
  <div class="row2"><button class="btn p" data-a="barIn">+ Поступление</button><button class="btn" data-a="barFree">+ Бесплатно</button><button class="btn" data-a="barCount">Остатки</button></div>
  ${barCloseBox(pm, bar)}
  <div class="box"><h2>Сверка по позициям</h2>${rows.length ? `<table><thead><tr><th>Позиция</th><th class="n">Пришло</th><th class="n">Беспл.</th><th class="n">Осталось</th><th class="n">Продано</th></tr></thead><tbody>
  ${rows.map((r) => { const p = r.p || {}, u = isPour(p) ? (x) => fq(x / num(p.portion_ml)) : fq;
    return `<tr class="click" data-a="barCount" data-id="${r.pid}"><td>${esc(pShort(p))}${r.exp != null ? `<br><small class="mut">${fmt(r.exp)}</small>` : ""}</td><td class="n">${u(r.in)}</td><td class="n">${u(r.free)}</td><td class="n">${r.counted ? u(r.left) : '<span class="pill w">внести</span>'}</td><td class="n"><b>${r.sold == null ? "—" : u(r.sold)}</b>${r.loss ? `<br><small class="mut">потери ${u(r.loss)}</small>` : ""}</td></tr>`; }).join("")}</tbody></table>
  <p class="note">Разливное — в порциях, штучное — в штуках. Продано = пришло − бесплатно − осталось (возврат + на склад + открытые) − допустимая погрешность кег. Себестоимость поступившего: ${fmt(inCost)}.</p>` : '<div class="empty">Внесите, что пришло на бар.</div>'}</div>
  <div class="box"><h2>Записи</h2>${moves.map((m) => { const p = prod(m.product_id), cm = !m.redemption_id && (pm.full || m.created_by === meId());
    return swD2(cm, "move", m.id, `<div class="it" data-a="delMove" data-id="${m.id}"><span class="l">${MOVE[m.kind]} · ${esc(pShort(p))}<small>${esc(nm(m.created_by))} · ${ftime(m.created_at)}${m.supplier_id ? " · " + esc(supName(m.supplier_id)) : ""}${m.reason ? " · " + esc(m.reason) : ""}</small></span><span class="r">${m.bottles != null && m.kind !== "free" ? `${fq(m.bottles)} ${unitWord(p)}` : qtyText(m.qty, p)}</span></div>`); }).join("") || '<div class="empty">Пока пусто</div>'}</div>
  ${pm.full || pm.chef ? `<button class="lnk" data-a="editBar" data-id="${bar.id}">Переименовать или удалить «${esc(bar.name)}»</button>` : ""}`;
}
/* ----- строки поступления: несколько позиций в одном окне, бутылки или коробки ----- */
function unitOpts(p, sel) { const w = unitWord(p), o = [["u", w]]; if (num(p?.box_qty) > 1) o.push(["box", `кор. по ${p.box_qty}`]); return opts(o, sel); }
function lineRow(withSup) {
  return `<div class="ln" style="display:grid;gap:6px;padding:10px 0;border-top:1px solid var(--line)">
  <div class="g3" style="grid-template-columns:1fr auto"><select data-f="p" aria-label="Позиция">${prodOpts((p) => p.group_name !== "Коктейль")}</select><button type="button" class="btn s d rm" aria-label="Убрать">✕</button></div>
  <div class="g3" style="grid-template-columns:84px 1fr 1fr"><input data-f="q" inputmode="decimal" placeholder="кол-во" aria-label="Количество"><select data-f="u" aria-label="Единица"></select><input data-f="c" inputmode="decimal" placeholder="себест. за ед." aria-label="Себестоимость"></div>
  ${withSup ? '<select data-f="s" aria-label="Поставщик"></select>' : ""}<span class="note" data-f="h"></span></div>`;
}
function bindLines(f, cfg) {
  const box = f.querySelector("#lines");
  const setRow = (row) => { const p = prod(row.querySelector("[data-f=p]").value); if (!p) return;
    row.querySelector("[data-f=u]").innerHTML = unitOpts(p, "u");
    row.querySelector("[data-f=c]").value = fmtN(p.bottle_cost);
    row.querySelector("[data-f=c]").placeholder = "себест. за " + unitWord(p);
    const ss = row.querySelector("[data-f=s]"); if (ss) { const list = cfg.supList(p); ss.innerHTML = opts(list.map((x) => [x.id, x.name + (x.is_warehouse && x.name !== "Мой склад" ? " (склад)" : "")]), cfg.supDefault(p)); }
    upd(row); };
  const upd = (row) => { const p = prod(row.querySelector("[data-f=p]").value); if (!p) return; const n = num(row.querySelector("[data-f=q]").value), u = row.querySelector("[data-f=u]").value;
    const units = u === "box" ? n * num(p.box_qty) : n, c = num(row.querySelector("[data-f=c]").value);
    row.querySelector("[data-f=h]").textContent = [n ? `= ${fq(units)} ${unitWord(p)} · ${fmt(units * c)}` : "", cfg.hint?.(p)].filter(Boolean).join(" · "); };
  const add = () => { box.insertAdjacentHTML("beforeend", lineRow(!!cfg.supList)); setRow(box.lastElementChild); };
  box.addEventListener("change", (e) => { const row = e.target.closest(".ln"); if (!row) return; if (e.target.dataset.f === "p") setRow(row); else upd(row); });
  box.addEventListener("input", (e) => { const row = e.target.closest(".ln"); if (row) upd(row); });
  box.addEventListener("click", (e) => { if (e.target.classList.contains("rm")) { e.target.closest(".ln").remove(); if (!box.children.length) add(); } });
  f.querySelector("#addLine").onclick = add; add();
}
const readLines = (f) => [...f.querySelectorAll("#lines .ln")].map((row) => { const p = prod(row.querySelector("[data-f=p]").value), n = num(row.querySelector("[data-f=q]").value);
  if (!p || !n) return null; const units = row.querySelector("[data-f=u]").value === "box" ? n * num(p.box_qty) : n;
  return { p, units, cost: num(row.querySelector("[data-f=c]").value), sup: row.querySelector("[data-f=s]")?.value || null }; }).filter(Boolean);
async function aBarIn() {
  const D = S.D, bar = D.bars.find((b) => b.id === S.barId);
  const wh = await rpc("event_warehouse", { p_event: D.ev.id }), st = await rpc("warehouse_stock", { p_wh: wh });
  const whS = S.cat.suppliers.find((x) => x.id === wh) || { id: wh, name: "Мой склад", is_warehouse: true };
  const openList = st.open.filter((o) => o.status === "stock"), pre = new Set((D.rl || []).flatMap((l) => (l.open_nums || []).map(Number))), picked = new Set(openList.filter((o) => pre.has(Number(o.number))).map((o) => Number(o.number)));
  const f = sheet("Поступление · " + bar.name, `<p class="note">Внесите всё, что пришло на бар, в одном окне. Количество — в бутылках (штуках, кегах) или коробках.</p>
  <div id="lines"></div><button type="button" class="btn s" id="addLine">+ Ещё позиция</button>
  <div><h3 style="margin-top:8px">Открытые бутылки со склада</h3>${openList.length ? `<div class="chips" style="margin-top:6px">${openList.map((o) => `<button type="button" class="chip${picked.has(Number(o.number)) ? " on" : ""}" data-ob="${o.number}">№${o.number} · ${esc(pShort(prod(o.product_id)))} · ${fq(o.ml)} мл</button>`).join("")}</div>` : '<p class="note">На складе нет открытых бутылок.</p>'}
  <label style="margin-top:6px">Или номера вручную, через запятую<input name="on" inputmode="numeric" placeholder="например 12, 15"></label></div>`,
    async (f) => {
      const lines = readLines(f), nums = [...picked, ...fv(f, "on").split(/[,\s]+/).map(num).filter(Boolean)];
      if (!lines.length && !nums.length) return toast("Ничего не внесено"), false;
      if (lines.length) await q(T("stock_moves").insert(lines.map(({ p, units, cost, sup }) => ({ event_id: D.ev.id, bar_id: bar.id, product_id: p.id, kind: "in", bottles: units,
        qty: isPour(p) ? units * num(p.bottle_ml) : units, supplier_id: sup, ...snap(p), bottle_cost: cost, created_by: meId() }))));
      for (const n of [...new Set(nums)]) await rpc("issue_open_bottle", { p_number: n, p_bar: bar.id });
      toast(`Внесено: ${lines.length} поз.${nums.length ? ` + открытых ${nums.length}` : ""}`);
    }, { saveText: "Сохранить поступление" });
  bindLines(f, {
    // если у позиции есть поставщик — можно выбрать только его или мой склад
    supList: (p) => (p.supplier_id ? S.cat.suppliers.filter((x) => x.id === p.supplier_id).concat(whS) : [...S.cat.suppliers.filter((x) => !x.is_warehouse), whS]),
    supDefault: (p) => p.supplier_id || (st.full.some((r) => r.product_id === p.id && num(r.bottles) > 0) ? wh : S.cat.suppliers.find((x) => !x.is_warehouse)?.id),
    hint: (p) => { const r = st.full.find((x) => x.product_id === p.id); return r && num(r.bottles) > 0 ? `на складе ${fq(r.bottles)} ${unitWord(p)}` : ""; },
  });
  f.addEventListener("click", (e) => { const ob = e.target.closest("[data-ob]"); if (!ob) return; const n = num(ob.dataset.ob); picked.has(n) ? picked.delete(n) : picked.add(n); ob.classList.toggle("on", picked.has(n)); });
}
/* ----- распознавание чеков, списков и записей от руки ----- */
function shrink(file) {
  return new Promise((res, rej) => { const img = new Image(), u = URL.createObjectURL(file);
    img.onload = () => { const k = Math.min(1, 1800 / Math.max(img.width, img.height)), c = document.createElement("canvas");
      c.width = Math.round(img.width * k); c.height = Math.round(img.height * k); c.getContext("2d").drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(u);
      res({ type: "image/jpeg", data: c.toDataURL("image/jpeg", 0.85).split(",")[1] }); };
    img.onerror = () => rej(new Error("Не удалось открыть фото")); img.src = u; });
}
function aRecog(mode) {
  const exp = mode === "exp";
  const f = sheet(exp ? "Распознать расходы" : "Распознать доходы", `<label>Фото<input type="file" name="ph" accept="image/*" multiple></label>
  <p class="note">Чек, накладная, скриншот перевода или лист, написанный от руки. Можно несколько фото сразу.</p>
  <label>или текстом<textarea name="tx" rows="5" placeholder="${exp ? "Лёд 15000\nТакси для артиста 4500\nАренда звука 350 000" : "Вход нал 420000, каспи 1 150 000\nБар 1 нал 300к каспи 900к"}"></textarea></label>
  <p class="note" id="sst"></p>`,
    async (f) => { const files = [...f.elements.ph.files].slice(0, 6), text = fv(f, "tx"); if (!files.length && !text) return toast("Добавьте фото или текст"), false;
      const st = f.querySelector("#sst"); st.textContent = "Читаю… это занимает 10–30 секунд";
      let images; try { images = await Promise.all(files.map(shrink)); } catch (e) { toast(e.message); return false; }
      try { S.hints ||= await rpc("title_hints"); } catch {}
      const cats = S.P.cats.filter((c) => perms().canCat(c.id));
      const r = await fetch(SUPABASE_URL + "/functions/v1/recognize", { method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + S.token, apikey: SUPABASE_ANON_KEY },
        body: JSON.stringify({ event_id: S.D.ev.id, mode, images, text, categories: cats.map((c) => c.name), bars: S.D.bars.map((b) => b.name), hints: exp ? S.hints?.exp : undefined }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { st.textContent = ""; toast(j.error === "no_key" ? "Распознавание ещё не подключено — нужен ключ ANTHROPIC_API_KEY в Supabase" : j.error || "Не получилось"); return false; }
      if (!j.items?.length) { st.textContent = "Ничего не нашёл — попробуйте фото чётче"; return false; }
      setTimeout(() => (exp ? reviewExp(j, cats) : reviewInc(j)), 350); return false; }, { saveText: "Распознать" });
}
function reviewExp(j, cats) {
  const D = S.D; closeSheet();
  const pick = (name) => cats.find((c) => c.name.toLowerCase() === String(name || "").toLowerCase())?.id || cats[0]?.id;
  const row = (x, i) => `<div class="rv" style="display:grid;gap:6px;padding:10px 0;border-top:1px solid var(--line)">
    <div class="g3" style="grid-template-columns:auto 1fr"><input type="checkbox" data-f="on" checked aria-label="Добавить"><input data-f="t" value="${esc(x.title)}" aria-label="Статья"></div>
    <div class="g3" style="grid-template-columns:70px 1fr 1.2fr"><input data-f="q" inputmode="decimal" value="${esc(x.qty ?? 1)}" aria-label="Кол-во"><input data-f="p" inputmode="decimal" value="${esc(fmtN(x.price))}" aria-label="Цена"><select data-f="c" aria-label="Категория">${opts(cats.map((c) => [c.id, c.name]), pick(x.category))}</select></div>
    ${x.note ? `<span class="note rest">${esc(x.note)}</span>` : ""}</div>`;
  const f = sheet("Проверьте строки", `<label>Кому платили<input name="pe" value="${esc(j.payee || "")}"></label>
  <div id="rvl">${j.items.map(row).join("")}</div><p class="big" id="rvs" style="font-size:18px"></p>
  ${j.total_on_receipt ? `<p class="note">Итог на чеке: ${fmt(j.total_on_receipt)}</p>` : ""}
  <label class="chk"><input type="checkbox" name="fl"> Отметить «под вопросом» для проверки</label>`,
    async (f) => { const rows = [...f.querySelectorAll(".rv")].filter((r) => r.querySelector("[data-f=on]").checked).map((r) => ({ title: r.querySelector("[data-f=t]").value.trim(), qty: num(r.querySelector("[data-f=q]").value) || 1,
        price: num(r.querySelector("[data-f=p]").value), category_id: r.querySelector("[data-f=c]").value, payee: fv(f, "pe") || null, note: "распознано", flagged: f.elements.fl.checked, event_id: D.ev.id, created_by: meId() })).filter((r) => r.title);
      if (!rows.length) return toast("Ничего не отмечено"), false;
      await q(T("expenses").insert(rows)); toast(`Добавлено строк: ${rows.length}`); }, { saveText: "Добавить в смету" });
  const sum = () => { const t = [...f.querySelectorAll(".rv")].filter((r) => r.querySelector("[data-f=on]").checked).reduce((s, r) => s + num(r.querySelector("[data-f=q]").value || 1) * num(r.querySelector("[data-f=p]").value), 0);
    f.querySelector("#rvs").textContent = "Итого: " + fmt(t) + (j.total_on_receipt && Math.abs(t - j.total_on_receipt) > 1 ? " — не сходится с чеком, проверьте" : ""); };
  f.addEventListener("input", sum); f.addEventListener("change", sum); sum();
}
function reviewInc(j) {
  const D = S.D; closeSheet();
  const kinds = [["entrance", "Вход"], ...D.bars.map((b) => ["bar:" + b.id, "Касса · " + b.name]), ["merch", "Мерч"], ["partner", "Партнёр"]];
  const kv = (x) => (x.kind === "bar" ? "bar:" + (D.bars.find((b) => b.name.toLowerCase() === String(x.bar || "").toLowerCase()) || D.bars[0] || {}).id : x.kind);
  const row = (x) => `<div class="rv" style="display:grid;gap:6px;padding:10px 0;border-top:1px solid var(--line)">
    <div class="g3" style="grid-template-columns:auto 1fr 1fr"><input type="checkbox" data-f="on" checked aria-label="Добавить"><select data-f="k">${opts(kinds, kv(x))}</select><input data-f="t" value="${esc(x.title)}" aria-label="Название"></div>
    <div class="g3" style="grid-template-columns:1fr 1fr"><input data-f="c" inputmode="decimal" value="${esc(fmtN(x.kind === "partner" ? x.gross || 0 : x.cash || 0))}" placeholder="нал / по договору"><input data-f="d" inputmode="decimal" value="${esc(fmtN(x.card || 0))}" placeholder="безнал"></div>
    ${x.note ? `<span class="note rest">${esc(x.note)}</span>` : ""}</div>`;
  sheet("Проверьте доходы", `<p class="note">У партнёра первая сумма — по договору; НДС и комиссии добавьте потом в его карточке.</p><div id="rvl">${j.items.map(row).join("")}</div>`,
    async (f) => { const rows = [...f.querySelectorAll(".rv")].filter((r) => r.querySelector("[data-f=on]").checked).map((r) => { const k = r.querySelector("[data-f=k]").value, [kind, bar] = k.split(":"), a = num(r.querySelector("[data-f=c]").value), c = num(r.querySelector("[data-f=d]").value);
        return { kind, bar_id: bar || null, title: r.querySelector("[data-f=t]").value.trim() || kinds.find((x) => x[0] === k)[1], event_id: D.ev.id, created_by: meId(), ...(kind === "partner" ? { gross: a + c, steps: [] } : { cash: a, card: c }) }; });
      if (!rows.length) return toast("Ничего не отмечено"), false;
      await q(T("income").insert(rows)); toast(`Добавлено: ${rows.length}`); }, { saveText: "Добавить в доходы" });
}
/* ----- настройки аккаунта ----- */
const vatRate = () => (S.me?.settings?.vat_rate != null && S.me.settings.vat_rate !== "" ? num(S.me.settings.vat_rate) : 16);
async function loadSettings() { if (S.me.settings) return; try { const [r] = await q(T("profiles").select("settings").eq("id", meId())); S.me.settings = r?.settings || {}; } catch { S.me.settings = {}; } }
function aSettings() {
  sheet("Настройки аккаунта", `<label>НДС, %<input name="v" inputmode="decimal" value="${esc(fmtN(vatRate()))}"></label>
  <p class="note">Подставляется, когда у партнёра стоит галочка «С НДС». В уже внесённых партнёрах остаётся ставка, с которой их сохранили.</p>
  <p class="note">Скоро здесь: язык, город и другие настройки.</p>
  <p class="note">Версия приложения: __APP_VERSION__</p>`,
    async (f) => { const v = num(fv(f, "v")); if (!(v >= 0 && v < 100)) return toast("Ставка от 0 до 99"), false;
      const st = { ...(S.me.settings || {}), vat_rate: v }; await q(T("profiles").update({ settings: st }).eq("id", meId())); S.me.settings = st; toast("Сохранено"); });
}
/* ----- подсказки названий: свои для каждого раздела ----- */
async function fillHints(f, pick) { try { S.hints ||= await rpc("title_hints"); } catch { return; } const dl = f.querySelector("#hl"); if (!dl) return;
  const cur = fv(f, "t"); dl.innerHTML = (pick() || []).filter((t) => t !== cur).slice(0, 30).map((t) => `<option value="${esc(t)}">`).join(""); }
const FREE_REASONS = ["Артист", "Команда", "Гость", "Акция", "Бой / пролив"];
function aBarFree() {
  const D = S.D, bar = D.bars.find((b) => b.id === S.barId);
  const f = sheet("Бесплатно · " + bar.name, `<label>Позиция<select name="p">${prodOpts()}</select></label>
  <label><span id="qL">Порций</span><input name="q" inputmode="decimal" value="1" required></label>
  <div class="chips">${FREE_REASONS.map((r) => `<button type="button" class="chip" data-r="${r}">${r}</button>`).join("")}</div>
  <label>Кому / подробнее<input name="r" placeholder="Например: DJ X, охрана"></label>`,
    async (f) => { const p = prod(fv(f, "p")), n = num(fv(f, "q")); if (!p || !n) return false;
      const reason = [f.dataset.r, fv(f, "r")].filter(Boolean).join(": ") || null;
      if (p.group_name === "Коктейль") {
        const rows = (p.recipe || []).map((r) => { const i = prod(r.product_id); return i && { event_id: D.ev.id, bar_id: bar.id, product_id: i.id, kind: "free", qty: num(r.ml) * n, ...snap(i), reason: [reason, `${p.name} × ${n}`].filter(Boolean).join(" · "), created_by: meId() }; }).filter(Boolean);
        if (!rows.length) return toast("У коктейля нет рецепта"), false;
        await q(T("stock_moves").insert(rows));
      } else await q(T("stock_moves").insert({ event_id: D.ev.id, bar_id: bar.id, product_id: p.id, kind: "free", qty: isPour(p) ? n * num(p.portion_ml) : n, ...snap(p), reason, created_by: meId() }));
    });
  const setP = () => { const p = prod(fv(f, "p")); f.querySelector("#qL").textContent = p?.group_name === "Коктейль" ? "Коктейлей" : isPour(p) ? `Порций (по ${fq(p.portion_ml)} мл)` : "Штук"; };
  f.elements.p.addEventListener("change", setP); setP();
  f.addEventListener("click", (e) => { const b = e.target.closest("[data-r]"); if (!b) return; f.dataset.r = b.dataset.r; f.querySelectorAll("[data-r]").forEach((x) => x.classList.toggle("on", x === b)); });
}
// остатки по позиции: закрытые на возврат, полные на склад, открытые с номерами
async function aBarCount(pid) {
  const D = S.D, bar = D.bars.find((b) => b.id === S.barId), rows = stock(bar.id);
  if (!barClosed(bar)) return toast("Остатки вносятся после закрытия бара или окончания мероприятия");
  if (!pid) {
    if (!rows.length) return sheet("Остатки", "<p>Сначала внесите поступление на бар.</p>", null);
    const f = sheet("Остатки · " + bar.name, `<p class="note">Выберите позицию и внесите, что осталось.</p>${rows.map((r) => `<div class="it" data-pid="${r.pid}"><span class="l">${esc(pShort(r.p))}<small>${esc(r.p?.group_name || "")}</small></span><span class="r">${r.counted ? '<span class="pill g">внесено</span>' : '<span class="pill w">внести</span>'}</span></div>`).join("")}`, null);
    f.querySelectorAll("[data-pid]").forEach((x) => (x.onclick = () => { closeSheet(); aBarCount(x.dataset.pid); }));
    return;
  }
  const p = prod(pid); if (!p) return; const pour = isPour(p);
  const mv = D.moves.filter((m) => m.bar_id === bar.id && m.product_id === pid);
  const ret = mv.find((m) => m.kind === "return"), toSt = mv.find((m) => m.kind === "to_stock");
  const issuedOpen = mv.filter((m) => m.kind === "in" && m.open_bottle_id).map((m) => m.open_bottle_id);
  const lefts = mv.filter((m) => m.kind === "open_left");
  const pending = issuedOpen.filter((id) => !lefts.some((l) => l.open_bottle_id === id));
  const obNum = (m) => (m.reason || "").replace(/\D+/g, "");
  const inSup = mv.find((m) => m.kind === "in" && m.supplier_id && !m.open_bottle_id)?.supplier_id || p.supplier_id;
  const W1 = isKeg(p) ? "кеги" : pour ? "бутылки" : "штуки";
  const f = sheet(`${pShort(p)} · ${bar.name}`, `<label>Закрытые ${W1} на возврат поставщику<input name="r" inputmode="decimal" value="${ret ? esc(ret.bottles) : ""}" placeholder="0"></label>
  <label>Кому возврат<select name="rs">${opts(S.cat.suppliers.filter((x) => !x.is_warehouse).map((x) => [x.id, x.name]), ret?.supplier_id || inSup)}</select></label>
  <label>Полные ${W1} на мой склад<input name="t" inputmode="decimal" value="${toSt ? esc(toSt.bottles) : ""}" placeholder="0"></label>
  ${pour ? `<div><h3>${isKeg(p) ? "Начатые кеги" : "Открытые бутылки"}</h3>
  ${lefts.map((l) => `<div class="it st"><span class="l"><b>№${obNum(l)}</b> · осталось ${fq(l.qty)} мл</span><button type="button" class="btn s d" data-undo="${l.id}">✕</button></div>`).join("")}
  ${pending.length ? `<p class="note">Выданы на бар по номеру — внесите остаток:</p>${pending.map((id) => { const m = mv.find((x) => x.open_bottle_id === id); return `<label>№${obNum(m)} (было ${fq(m.qty)} мл), осталось мл<input data-ob="${obNum(m)}" inputmode="decimal" placeholder="0 = пустая"></label>`; }).join("")}` : ""}
  <div id="nb" style="display:grid;gap:8px"></div>
  <button type="button" class="btn s" id="addOb">+ ${isKeg(p) ? "Начатая кега" : "Новая открытая бутылка"}</button>
  <p class="note">Каждой открытой бутылке приложение выдаст номер — бармен пишет его маркером на бутылке. В следующий раз её можно выдать на бар по номеру.</p></div>` : ""}`,
    async (f) => {
      const rb = num(fv(f, "r")), tb = num(fv(f, "t")), wh = await rpc("event_warehouse", { p_event: D.ev.id });
      for (const m of [ret, toSt]) if (m) await q(T("stock_moves").delete().eq("id", m.id));
      const base = { event_id: D.ev.id, bar_id: bar.id, product_id: p.id, ...snap(p), created_by: meId() };
      const inCost = mv.find((m) => m.kind === "in" && !m.open_bottle_id)?.bottle_cost;
      const rows = [{ ...base, kind: "return", bottles: rb, qty: pour ? rb * num(p.bottle_ml) : rb, supplier_id: fv(f, "rs") || null, bottle_cost: inCost ?? p.bottle_cost },
        { ...base, kind: "to_stock", bottles: tb, qty: pour ? tb * num(p.bottle_ml) : tb, supplier_id: wh, bottle_cost: inCost ?? p.bottle_cost }].filter((r, i) => r.bottles || i === 1);
      await q(T("stock_moves").insert(rows));
      for (const inp of f.querySelectorAll("[data-ob]")) if (inp.value.trim() !== "") await rpc("close_open_bottle", { p_bar: bar.id, p_product: p.id, p_ml: num(inp.value), p_number: num(inp.dataset.ob) });
      const nums = [];
      for (const inp of f.querySelectorAll("[data-new]")) if (num(inp.value) > 0) nums.push(await rpc("close_open_bottle", { p_bar: bar.id, p_product: p.id, p_ml: num(inp.value), p_number: null }));
      if (nums.length) setTimeout(() => showNumber(nums.join(", №"), nums.length > 1 ? "Напишите номера маркером на бутылках (в том порядке, как вводили)." : undefined), 400);
    }, { saveText: "Сохранить остаток" });
  f.querySelector("#addOb")?.addEventListener("click", () => {
    const k = f.querySelectorAll("[data-new]").length + 1;
    f.querySelector("#nb").insertAdjacentHTML("beforeend", `<label>Новая открытая ${k}, осталось мл<input data-new inputmode="decimal" name="ml${k}"></label><div class="chips">${[["¼", 0.25], ["½", 0.5], ["¾", 0.75]].map(([l, v]) => `<button type="button" class="chip" data-fr="${v}" data-k="${k}">${l}</button>`).join("")}</div>`); });
  f.addEventListener("click", async (e) => {
    const fr = e.target.closest("[data-fr]"); if (fr) f.elements["ml" + fr.dataset.k].value = Math.round(num(p.bottle_ml) * num(fr.dataset.fr));
    const u = e.target.closest("[data-undo]"); if (u) { try { await rpc("undo_open_left", { p_move: u.dataset.undo }); closeSheet(); await reload(); aBarCount(pid); } catch {} }
  });
}
function aEditBar(id) {
  const b = id ? S.D.bars.find((x) => x.id === id) : { name: "Бар " + (S.D.bars.length + 1) };
  sheet(id ? "Бар" : "Новый бар", `<label>Название<input name="n" required value="${esc(b.name)}"></label><p class="note">Барменам доступ выдаётся по названию бара — например «Бар 1» на всех мероприятиях проекта.</p>`,
    async (f) => { const n = fv(f, "n"); if (!n) return false; if (id) await q(T("bars").update({ name: n }).eq("id", id)); else { const [x] = await q(T("bars").insert({ event_id: S.D.ev.id, name: n }).select()); S.barId = x.id; } },
    { del: id ? async () => q(T("bars").delete().eq("id", id)) : null });
}
function aDelMove(id) {
  const m = S.D.moves.find((x) => x.id === id); if (!m) return; const p = prod(m.product_id);
  const pm = perms(), can = !m.redemption_id && (pm.full || m.created_by === meId());
  sheet(MOVE[m.kind], `<p>${esc(pLabel(p))}</p><p>${m.bottles != null && m.kind !== "free" ? `${fq(m.bottles)} ${unitWord(p)}` : qtyText(m.qty, p)}${m.bottle_cost != null ? ` · себест. ${fmt(moveCost(m))}` : ""}</p><p class="note">${esc(nm(m.created_by))} · ${ftime(m.created_at)}${m.supplier_id ? " · " + esc(supName(m.supplier_id)) : ""}${m.reason ? " · " + esc(m.reason) : ""}</p>${m.redemption_id ? '<p class="note">Это фри-дринк по QR — отменяется во вкладке «Фри-дринки».</p>' : ""}`, null,
    { del: can ? async () => (m.kind === "open_left" ? rpc("undo_open_left", { p_move: id }) : q(T("stock_moves").delete().eq("id", id))) : null });
}
/* ----- поставщики мероприятия: кто кому сколько должен ----- */
function supplierCalc() {
  const by = {};
  const B = (id) => by[id] || (by[id] = { in: 0, ret: 0, credit: 0 });
  for (const m of S.D.moves) {
    if (m.kind === "in" && m.supplier_id) B(m.supplier_id).in += moveCost(m);
    if (m.kind === "return" && m.supplier_id) B(m.supplier_id).ret += moveCost(m);
    if ((m.kind === "to_stock" || m.kind === "open_left") && m.supplier_id) B(m.supplier_id).credit += moveCost(m);
  }
  return Object.entries(by).map(([id, r]) => ({ id, ...r, owe: r.in - r.ret - r.credit }));
}
function eSup() {
  const list = supplierCalc(), tot = list.reduce((s, r) => s + r.owe, 0);
  return kpis([["Итого поставщикам", fmt(tot)], ["Поставщиков", list.length]]) + `<div class="box"><h2>Взаиморасчёт по себестоимости</h2>
  ${list.map((r) => { const s = S.cat.suppliers.find((x) => x.id === r.id);
    return `<div class="it st"><span class="l"><b>${esc(s?.name || "?")}</b>${s?.is_warehouse ? ' <span class="pill g">склад</span>' : ""}<small>взяли ${fmt(r.in)}${r.ret ? ` · возврат −${fmt(r.ret)}` : ""}${r.credit ? ` · вернули на склад −${fmt(r.credit)}` : ""}</small>
    <span class="row2" style="margin:6px 0 0"><button class="btn s" data-a="supToSmeta" data-id="${r.id}">${S.D.expenses.some((x) => x.title === "Закуп: " + (s?.name || "")) ? "Обновить в смете" : "Внести в смету"}</button></span></span><span class="r"><b class="${r.owe < 0 ? "okc" : ""}">${fmt(r.owe)}</b><small>${r.owe < 0 ? "должны проекту" : "к оплате"}</small></span></div>`; }).join("") || '<div class="empty">Нет поступлений на бары.</div>'}</div>
  <p class="note" style="padding:0 4px">Считается по цене на момент поступления. «Мой склад»: взятое со склада минус полные и открытые бутылки, вернувшиеся на склад.</p>`;
}
async function aSupToSmeta(id) {
  const r = supplierCalc().find((x) => x.id === id), s = S.cat.suppliers.find((x) => x.id === id); if (!r || !s) return;
  const title = "Закуп: " + s.name, bar = S.P.cats.find((c) => c.name === "Бар") || S.P.cats[0], ex = S.D.expenses.find((x) => x.title === title);
  const d = { title, price: Math.round(r.owe), qty: 1, category_id: ex?.category_id || bar?.id, payee: s.name, note: "Посчитано по складу баров" };
  await q(ex ? T("expenses").update(d).eq("id", ex.id) : T("expenses").insert({ ...d, event_id: S.D.ev.id, created_by: meId() }));
  toast(`${title} — ${fmt(d.price)} в смете`); haptic("success"); reload();
}

/* ----- фри-дринки ----- */
function ruleRow(r) {
  const ps = S.cat.products.filter((p) => !p.archived), gs = GROUPS;
  const val = r.kind === "product" ? opts(ps.map((p) => [p.id, pShort(p)]), r.product_id) : r.kind === "group" ? opts(gs.map((g) => [g, g]), r.group) : '<option value="">любой</option>';
  return `<div class="rr" style="display:grid;gap:6px"><div class="chips cn" style="justify-content:center"><button type="button" class="chip${r.or ? "" : " on"}" data-or="0">и</button><button type="button" class="chip${r.or ? " on" : ""}" data-or="1">или</button></div>
  <div class="g3" style="grid-template-columns:1fr 1.3fr 64px auto"><select data-k>${opts([["product", "Напиток"], ["group", "Из группы"], ["any", "Любой"]], r.kind)}</select><select data-v>${val}</select><input data-q inputmode="numeric" value="${esc(r.qty ?? 1)}"><button type="button" class="btn s d rm">✕</button></div></div>`;
}
function allowEditor(f, allow) {
  const box = f.querySelector("#rl"); box.innerHTML = (allow || []).map(ruleRow).join("");
  // переключатель «и / или» есть у каждого правила, кроме первого
  const fix = () => box.querySelectorAll(".rr").forEach((r, i) => { r.querySelector(".cn").style.display = i ? "" : "none"; });
  const isOr = (row) => row.querySelector("[data-or].on")?.dataset.or === "1";
  box.addEventListener("change", (e) => { if (e.target.matches("[data-k]")) { const row = e.target.closest(".rr"); row.outerHTML = ruleRow({ kind: e.target.value, qty: row.querySelector("[data-q]").value, or: isOr(row) }); fix(); } });
  box.addEventListener("click", (e) => { if (e.target.classList.contains("rm")) { e.target.closest(".rr").remove(); fix(); }
    const o = e.target.closest("[data-or]"); if (o) o.parentElement.querySelectorAll("[data-or]").forEach((x) => x.classList.toggle("on", x === o)); });
  f.querySelector("#ra").onclick = () => { box.insertAdjacentHTML("beforeend", ruleRow({ kind: "any", qty: 1 })); fix(); };
  fix();
}
const readAllow = (f) => [...f.querySelectorAll(".rr")].map((r) => { const k = r.querySelector("[data-k]").value, v = r.querySelector("[data-v]").value, qn = num(r.querySelector("[data-q]").value);
  const x = k === "product" ? { kind: k, product_id: v, qty: qn } : k === "group" ? { kind: k, group: v, qty: qn } : { kind: "any", qty: qn };
  if (r.querySelector("[data-or].on")?.dataset.or === "1") x.or = true; return x; }).filter((r) => r.qty > 0 && (r.kind === "any" || r.product_id || r.group))
  .map((r, i) => { if (!i) delete r.or; return r; });
const allowText = (a) => (a || []).map((r, i) => `${i ? (r.or ? " или " : ", ") : ""}${r.kind === "product" ? prod(r.product_id)?.name || "?" : r.kind === "group" ? "любой «" + r.group + "»" : "любой"} × ${r.qty}`).join("") || "ничего";
const PASS = {
  artist: { title: "Артисты", add: "+ Артист", one: "Артист", nameL: "Имя артиста / DJ name", ph: "DJ Name", def: [{ kind: "any", qty: 3 }] },
  staff: { title: "Команда", add: "+ Человек", one: "Команда", nameL: "Имя и роль", ph: "Алия, бармен", def: [{ kind: "any", qty: 2 }] },
  guest: { title: "Разовые QR", one: "Разовый QR", nameL: "Кому (можно оставить пустым)", ph: "Например, Айдана +1", def: [{ kind: "any", qty: 1 }] },
};
function passRows(ps) {
  return ps.map((p) => { const l = leftOf(p.allowance, (x) => x.pass_id === p.id), left = l.reduce((s, r) => s + r.left, 0), all = l.reduce((s, r) => s + num(r.qty), 0);
    const tgS = p.holder_user_id ? ' <span class="pill g">QR у человека</span>' : p.holder_username ? ` <span class="pill">ждём @${esc(p.holder_username)}</span>` : "";
    return swD("pass", p.id, `<div class="it" data-a="editPass" data-id="${p.id}"><span class="l"><b>${esc(p.holder_name)}</b>${tgS}<small>${esc(l.map((r) => `${r.label} ${r.left}/${r.qty}`).join(" · "))}</small></span><span class="r"><b>${left}</b><small>из ${all}</small></span></div>`); }).join("");
}
function eFree(pm) {
  const D = S.D;
  let h = "";
  if (pm.full) for (const k of ["artist", "staff"]) { const ps = D.passes.filter((p) => p.kind === k);
    h += `<div class="box"><div class="bh"><h2>${PASS[k].title}</h2><button class="lnk" data-a="editPass" data-id="new:${k}">${PASS[k].add}</button></div>
    ${passRows(ps) || `<div class="empty">${k === "artist" ? "Укажите ник артиста в Telegram — личный QR появится у него в приложении." : "Бармены, охрана, фотографы — у каждого свой QR на это мероприятие."}</div>`}</div>`; }
  const gp = D.passes.filter((p) => p.kind === "guest");
  if (pm.full) h += `<div class="box"><div class="bh"><h2>Разовые QR</h2><button class="lnk" data-a="editPass" data-id="new:guest">+ Создать</button></div>
    ${passRows(gp) || '<div class="empty">QR на напиток, который можно сразу отправить человеку в Telegram или ссылкой. Использовали — QR погас.</div>'}</div>`;
  h += `<div class="box"><div class="bh"><h2>Гости</h2>${pm.full ? '<button class="lnk" data-a="editPromo">+ Фри дринк для гостей</button>' : ""}</div>
  ${D.promos.map((p) => { const act = D.pstats[p.id] || 0, red = D.reds.filter((x) => x.promo_id === p.id).length;
    const live = (!p.valid_from || new Date(p.valid_from) <= new Date()) && (!p.valid_to || new Date(p.valid_to) >= new Date());
    return swD2(pm.full, "promo", p.id, `<div class="it st"><span class="l"><b>${esc(p.name)}</b> ${live ? '<span class="pill g">действует</span>' : '<span class="pill">не сейчас</span>'}<small>каждому: ${esc(allowText(p.allowance))} · гостей ${act}${p.total_limit ? " из " + p.total_limit : ""}${p.paid_only ? " · только оплатившим" : ""} · выпито ${red}</small>
    <span class="row2" style="margin:8px 0 0"><button class="btn s p" data-a="activate" data-id="${p.id}">Выдать гостю карточку</button>${pm.full ? `<button class="btn s" data-a="editPromo" data-id="${p.id}">Изменить</button>` : ""}</span></span></div>`); }).join("")
    || '<div class="empty">Укажите, что получает каждый гость, сколько гостей и кому (например, только оплатившим). Гостю выдаётся QR-карточка, её активируют на входе.</div>'}
</div>`;
  if (pm.full) h += `<div class="box"><h2>Последние выдачи</h2>${D.reds.slice(0, 30).map((r) => { const p = r.pass_id ? D.passes.find((x) => x.id === r.pass_id) : null, pr = D.promos.find((x) => x.id === r.promo_id);
    return `<div class="it" data-a="undoRed" data-id="${r.id}"><span class="l">${esc(prod(r.product_id)?.name || "?")} · ${esc(p ? p.holder_name : pr ? pr.name : "карточка")}<small>${esc(D.bars.find((b) => b.id === r.bar_id)?.name || "")} · ${esc(nm(r.created_by))} · ${ftime(r.created_at)}</small></span><span class="r mut">отменить</span></div>`; }).join("") || '<div class="empty">Пока никто ничего не выпил</div>'}</div>`;
  return h;
}
function aEditPass(arg) {
  const D = S.D, isNew = arg.startsWith("new:"), kind = isNew ? arg.slice(4) : D.passes.find((x) => x.id === arg)?.kind;
  const K = PASS[kind] || PASS.artist, p = isNew ? { kind, holder_name: "", holder_username: "", allowance: K.def } : D.passes.find((x) => x.id === arg);
  if (!p) return;
  const tgLink = p.claim_code ? `https://t.me/${BOT_USERNAME}?start=pass_${p.claim_code}` : "", web = p.secret ? `${BASE}pass.html?s=${p.secret}` : "";
  const st = p.holder_user_id ? '<p class="note" style="color:var(--ok)">QR уже у человека в приложении.</p>' : p.holder_username ? `<p class="note">Ждём, когда @${esc(p.holder_username)} откроет бота @${esc(BOT_USERNAME)} — QR появится у него сам.</p>` : "";
  const one = kind === "guest";
  const f = sheet(isNew ? K.one + " · новый" : p.holder_name, `<label>${K.nameL}<input name="n"${one ? "" : " required"} value="${esc(p.holder_name)}" placeholder="${esc(K.ph)}"></label>
  ${one && isNew ? '<label>Сколько QR создать<input name="cnt" inputmode="numeric" value="1"></label>' : ""}
  <label>Ник в Telegram<input name="u" value="${p.holder_username ? "@" + esc(p.holder_username) : ""}" placeholder="@nickname" autocapitalize="off"></label>
  <p class="note">Когда человек откроет бота @${esc(BOT_USERNAME)}, у него появится личный QR. QR действует только на этом мероприятии — на следующем будет новый.</p>
  <div><h3>Что положено</h3><div id="rl" style="display:grid;gap:6px;margin-top:6px"></div><button type="button" class="btn s" id="ra" style="margin-top:6px">+ Правило</button>
  <p class="note">«и» — положено и то, и другое. «или» — человек выбирает одно: после первого напитка из варианта остальные варианты гаснут. Например: Ягерь × 1 или пиво × 2, и софт × 2.</p></div>
  ${isNew ? "" : `${st}<div><h3>Если ника нет</h3><p class="note">Ссылка в Telegram — QR и остаток будут в боте:</p>${linkBlock(tgLink, `Твои фри-дринки на «${D.ev.name}»`)}<p class="note" style="margin-top:10px">Без Telegram — веб-страница с QR:</p>${linkBlock(web, `Твои фри-дринки на «${D.ev.name}»`)}</div>
  <button type="button" class="btn w" data-show>Показать QR здесь</button>`}`,
    async (f) => { const d = { holder_name: fv(f, "n"), holder_username: fv(f, "u").replace(/^@+/, "") || null, kind, allowance: readAllow(f) };
      if (one && !d.holder_name) d.holder_name = "Гость"; if (!d.holder_name) return false;
      if (!d.allowance.length) return toast("Добавьте, что положено"), false;
      const cnt = one && isNew ? Math.min(Math.max(Math.round(num(fv(f, "cnt"))) || 1, 1), 50) : 1;
      if (cnt > 1) { const rows = Array.from({ length: cnt }, (_, i) => ({ ...d, holder_name: `${d.holder_name} ${i + 1}`, holder_username: null, event_id: D.ev.id, created_by: meId() }));
        const xs = await q(T("drink_passes").insert(rows).select()); setTimeout(() => oneOffList(xs), 400); return; }
      if (isNew) { const [x] = await q(T("drink_passes").insert({ ...d, event_id: D.ev.id, created_by: meId() }).select()); setTimeout(() => aEditPass(x.id), 400); }
      else await q(T("drink_passes").update(d).eq("id", p.id)); },
    { del: isNew ? null : async () => q(T("drink_passes").delete().eq("id", p.id)) });
  allowEditor(f, p.allowance);
  f.querySelector("[data-show]")?.addEventListener("click", () => { closeSheet(); openPass(p.id); });
}
function oneOffList(xs) {
  const D = S.D;
  sheet(`Разовые QR · ${xs.length}`, `<p class="note">Отправьте каждому свою ссылку — QR откроется в Telegram или в браузере. После использования QR гаснет.</p>
  ${xs.map((x) => `<div><h3>${esc(x.holder_name)}</h3>${linkBlock(`${BASE}pass.html?s=${x.secret}`, `Твой напиток на «${D.ev.name}»`)}</div>`).join("")}`, null);
}
function aEditPromo(id) {
  const D = S.D, p = id ? D.promos.find((x) => x.id === id) : { name: "", allowance: [{ kind: "any", qty: 1 }], total_limit: 100, paid_only: false, sponsor: "" };
  const dt = (v) => (v ? new Date(new Date(v).getTime() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16) : "");
  const f = sheet(id ? "Фри дринк для гостей" : "Фри дринк для гостей · новый", `<label>Название<input name="n" required value="${esc(p.name)}" placeholder="Шот Ягеря первым 100"></label>
  <div><h3>Каждый гость получает</h3><div id="rl" style="display:grid;gap:6px;margin-top:6px"></div><button type="button" class="btn s" id="ra" style="margin-top:6px">+ Правило</button></div>
  <label>Скольким гостям (лимит карточек)<input name="l" inputmode="numeric" value="${esc(p.total_limit ?? "")}" placeholder="без лимита"></label>
  <div class="g2"><label>Действует с<input name="vf" type="datetime-local" value="${dt(p.valid_from)}"></label><label>До<input name="vt" type="datetime-local" value="${dt(p.valid_to)}"></label></div>
  <label class="chk"><input type="checkbox" name="po"${p.paid_only ? " checked" : ""}> Только оплатившим (карточку активирует касса входа)</label>`,
    async (f) => { const d = { name: fv(f, "n"), allowance: readAllow(f), total_limit: num(fv(f, "l")) || null, valid_from: fv(f, "vf") ? new Date(fv(f, "vf")).toISOString() : null,
        valid_to: fv(f, "vt") ? new Date(fv(f, "vt")).toISOString() : null, paid_only: f.elements.po.checked };
      if (!d.name) return false; await q(id ? T("promos").update(d).eq("id", id) : T("promos").insert({ ...d, event_id: D.ev.id })); },
    { del: id ? async () => q(T("promos").delete().eq("id", id)) : null });
  allowEditor(f, p.allowance);
}
function aActivate(promoId) {
  const pr = S.D.promos.find((p) => p.id === promoId);
  scanQR(`«${pr.name}»: наведите на карточку`, async (code) => {
    let r; try { r = await rpc("activate_card", { p_code: code, p_promo: promoId }); } catch { return; }
    if (!r.ok) { haptic("error"); return sheet("Не получилось", `<p class="rest">${esc(r.error)}</p><button type="button" class="btn p w" data-next>Сканировать следующую</button>`, null).querySelector("[data-next]").onclick = () => { closeSheet(); aActivate(promoId); }; }
    haptic("success");
    sheet("Карточка активна", `<p class="big okc">№${r.number}</p><p>${esc(pr.name)} · выдано ${r.used}${r.limit ? " из " + r.limit : ""}</p><button type="button" class="btn p w" data-next>Сканировать следующую</button>`, null, { onClose: reload })
      .querySelector("[data-next]").onclick = () => { closeSheet(); aActivate(promoId); };
  });
}
function aScan() {
  const pm = perms(); if (!pm.bars.length) return;
  if (pm.bars.length > 1 && !pm.bars.some((b) => b.id === S.barId)) {
    const f = sheet("Какой бар?", `<div class="chips">${pm.bars.map((b) => `<button type="button" class="chip" data-bar="${b.id}">${esc(b.name)}</button>`).join("")}</div>`, null);
    f.querySelectorAll("[data-bar]").forEach((b) => (b.onclick = () => { S.barId = b.dataset.bar; closeSheet(); aScan(); }));
    return;
  }
  const bar = pm.bars.find((b) => b.id === S.barId) || pm.bars[0]; S.barId = bar.id;
  scanQR(`${bar.name}: QR артиста или карточки`, async (code) => {
    let info; try { info = await rpc("scan_code", { p_code: code, p_bar: bar.id }); } catch { return; }
    if (!info.ok) { haptic("error"); return sheet("Не выдаём", `<p class="rest" style="font-size:18px">${esc(info.error)}</p><button type="button" class="btn p w" data-next>Сканировать ещё</button>`, null).querySelector("[data-next]").onclick = () => { closeSheet(); aScan(); }; }
    const ps = S.cat.products.filter((p) => !p.archived);
    const avail = info.left.filter((r) => r.left > 0);
    const choices = new Map();
    for (const r of avail) for (const p of ps) if ((r.kind === "product" && r.product_id === p.id) || (r.kind === "group" && r.group === p.group_name) || r.kind === "any") choices.set(p.id, p);
    const f = sheet(info.name, `<div>${info.left.map((r) => `<div class="it st"><span class="l">${esc(r.label)}</span><span class="r"><b class="${r.left ? "okc" : "mut"}">${r.left} из ${r.qty}</b></span></div>`).join("")}</div>
    ${choices.size ? `<h3>Что наливаем? · ${esc(bar.name)}</h3><div class="chips">${[...choices.values()].map((p) => `<button type="button" class="chip" data-p="${p.id}" style="min-height:44px">${esc(pShort(p))}</button>`).join("")}</div>` : '<p class="rest">Лимит исчерпан</p>'}`, null);
    f.querySelectorAll("[data-p]").forEach((b) => (b.onclick = async () => {
      b.disabled = true; let r; try { r = await rpc("redeem_drink", { p_code: code, p_bar: bar.id, p_product: b.dataset.p }); } catch { b.disabled = false; return; }
      if (!r.ok) { haptic("error"); toast(r.error); b.disabled = false; return; }
      haptic("success"); closeSheet(); toast(`Выдано: ${r.product} — ${r.name}`); reload();
    }));
  });
}

/* ----- подотчёт ----- */
function eAdv(pm) {
  const D = S.D, c = calc(), sp = D.sp || [];
  const evRows = (u) => S.P.members.filter((m) => m.user_id === u && (!m.event_id || m.event_id === D.ev.id));
  const isW = (u) => evRows(u).some((m) => ["chef", "administrator"].includes(m.role)) || D.advances.some((a) => a.user_id === u);
  const people = pm.full ? [...new Set([...D.advances.map((a) => a.user_id), ...sp.filter((x) => num(x.salary) > 0).map((x) => x.user_id)])] : [meId()];
  let h = pm.full ? '<div class="row2"><button class="btn p" data-a="adv" data-id="out">Выдать аванс</button><button class="btn" data-a="adv" data-id="back">Принять возврат</button></div><button class="btn w" data-a="salaryNew" style="margin-top:8px">Назначить зарплату</button>'
    : pm.wallet ? '<div class="row2"><button class="btn p" data-a="adv" data-id="out">Я получил деньги</button><button class="btn" data-a="adv" data-id="back">Я вернул деньги</button></div><button class="btn w" data-a="spend">+ Моя трата</button>' : "";
  if (!people.length) return h + '<div class="box"><div class="empty">Здесь появятся сотрудники, которым вы выдали аванс или назначили зарплату.</div></div>';
  for (const u of people) {
    const w = isW(u), me = u === meId(), pay = sp.find((x) => x.user_id === u), sal = num(pay?.salary), paid = num(pay?.paid);
    const r = c.adv[u] || { out: 0, back: 0, spent: 0, hand: 0 }, list = D.advances.filter((a) => a.user_id === u);
    const spent = D.payments.filter((p) => p.advance_user_id === u);
    const owe = (sal - paid) - (w ? r.hand : 0);
    const role = evRows(u).map((m) => ROLES[m.role]).filter(Boolean)[0] || "";
    if (!pm.full && !w && !sal) { h += '<div class="box"><div class="empty">Зарплата пока не назначена.</div></div>'; continue; }
    const tot = !(sal || w) ? "" : owe === 0 ? '<span class="pill g">расчёт закрыт</span>'
      : pm.full ? (owe > 0 ? `<b class="rest">вы должны ${fmt(owe)}</b>` : `<b>должен вам ${fmt(-owe)}</b>`)
      : (owe > 0 ? `<b>вам должны ${fmt(owe)}</b>` : `<b class="rest">вы должны ${fmt(-owe)}</b>`);
    h += `<div class="box"><div class="bh"><h2>${esc(pm.full ? nm(u) : "Мои деньги")}${role && pm.full ? ` <small class="mut">${esc(role)}</small>` : ""}</h2><span class="r">${tot}</span></div>
    <div class="it st"><span class="l">Зарплата<small>${sal ? `выплачено ${fmt(paid)} из ${fmt(sal)}` : "не назначена"}</small></span><span class="r">${fmt(sal)}${pm.full ? `<br><button class="btn s" data-a="salary" data-id="${u}">${sal ? "Изменить" : "Назначить"}</button>` : ""}</span></div>
    ${w ? `<div class="it st"><span class="l">Кошелёк${pm.full && r.hand < 0 ? `<br><button class="btn s p" data-a="settle" data-id="${u}">Рассчитаться ${fmt(-r.hand)}</button>` : ""}<small>получено ${fmt(r.out)} · потрачено ${fmt(r.spent)} · возвращено ${fmt(r.back)}</small></span><span class="r">${r.hand < 0 ? `<b class="rest">должны ${fmt(-r.hand)}</b>` : `<b>${fmt(r.hand)}</b><small>на руках</small>`}</span></div>` : ""}
    ${list.map((a) => { const canOk = !a.confirmed_by && (a.created_by === u ? pm.full && meId() !== u : meId() === u);
      return `<div class="it st"><span class="l">${a.direction === "back" ? "Возврат в" : "Аванс из"} «${esc(walletName(a.wallet_id))}»<small>${ftime(a.created_at)} · ${esc(nm(a.created_by))}${a.note ? " · " + esc(a.note) : ""}</small></span>
      <span class="r">${a.direction === "back" ? "−" : "+"}${fmt(a.amount)}<br>${a.confirmed_by ? '<span class="pill g">подтверждено</span>' : canOk ? `<button class="btn s p" data-a="okAdv" data-id="${a.id}">Подтвердить</button>` : '<span class="pill w">ждёт</span>'}
      ${(pm.full || (a.created_by === meId() && !a.confirmed_by)) ? `<button class="lnk" data-a="delAdv" data-id="${a.id}">✕</button>` : ""}</span></div>`; }).join("")}
    ${spent.length ? `<h3 style="margin:8px 0 2px">Траты</h3>${spent.map((p) => { const x = D.expenses.find((e) => e.id === p.expense_id);
      return `<div class="it st"><span class="l">${esc(x?.title || "Трата")}<small>${x ? `${fq(num(x.qty) || 1)} шт · ${esc(catName(x.category_id))}` : ""}${x?.note ? " · " + esc(x.note) : ""}${effOf(p) < num(p.amount) ? ` · <b class="rest">ждёт возврата ${fmt(num(p.amount) - effOf(p))}</b>` : ""}</small></span><span class="r">${fmt(p.amount)}${me && x && x.created_by === meId() ? `<br><button class="lnk" data-a="delSpend" data-id="${x.id}">✕</button>` : ""}</span></div>`; }).join("")}` : ""}
    ${pm.full && sal ? '<p class="note">Выплату зарплаты отмечайте во вкладке «К оплате».</p>' : ""}</div>`;
  }
  return h;
}
function aSpend() {
  const D = S.D, cats = S.P.cats; if (!cats.length) return toast("Нет категорий в смете");
  sheet("Моя трата", `<label>Что купили<input name="t" required placeholder="Лёд"></label><div class="row2"><label>Кол-во<input name="q" inputmode="decimal" placeholder="1"></label><label>Сумма (всего)<input name="a" inputmode="decimal" required></label></div>
  <label>Категория сметы<select name="c">${opts(cats.map((c) => [c.id, c.name]))}</select></label><label>Комментарий<input name="n" placeholder="по желанию"></label><p class="note">Трата спишется с вашего кошелька и попадёт в общую смету.</p>`,
    async (f) => { const a = num(fv(f, "a")); if (!fv(f, "t").trim() || !a) return toast("Укажите название и сумму"), false;
      await rpc("wallet_spend", { p_event: D.ev.id, p_category: fv(f, "c"), p_title: fv(f, "t"), p_qty: num(fv(f, "q")) || 1, p_amount: a, p_note: fv(f, "n") || null }); });
}
function aSalaryNew() {
  const D = S.D, people = [...new Set(S.P.members.filter((m) => m.role !== "partner" && (!m.event_id || m.event_id === D.ev.id)).map((m) => m.user_id))];
  if (!people.length) return sheet("Нет работников", "<p>Сначала пригласите людей в команду.</p>", null);
  sheet("Назначить зарплату", `<label>Кому<select name="u">${opts(people.map((u) => [u, nm(u)]))}</select></label><label>Сумма за мероприятие<input name="a" inputmode="decimal" required placeholder="0"></label><p class="note">Попадёт в смету как расход «ЗП · имя» в категории «Зарплаты».</p>`,
    async (f) => { const a = num(fv(f, "a")); if (!a) return toast("Укажите сумму"), false; await rpc("set_salary", { p_event: D.ev.id, p_user: fv(f, "u"), p_amount: a }); });
}
function aSalary(u) {
  const D = S.D, cur = num((D.sp || []).find((x) => x.user_id === u)?.salary);
  sheet("Зарплата · " + nm(u), `<label>Сумма за мероприятие<input name="a" inputmode="decimal" value="${cur || ""}" placeholder="0"></label><p class="note">Попадёт в смету как расход «ЗП · ${esc(nm(u))}» в категории «Зарплаты». Ноль — убрать зарплату.</p>`,
    async (f) => { await rpc("set_salary", { p_event: D.ev.id, p_user: u, p_amount: num(fv(f, "a")) }); });
}
function aAdv(dir, u0, a0) {
  const pm = perms(), D = S.D;
  const people = [...new Set(S.P.members.filter((m) => m.role !== "partner" && (!m.event_id || m.event_id === D.ev.id)).map((m) => m.user_id))];
  if (pm.full && !people.length) return sheet("Нет работников", "<p>Сначала пригласите людей в команду.</p>", null);
  sheet(dir === "back" ? "Возврат денег" : pm.full ? "Выдать аванс" : "Я получил деньги", `${pm.full ? `<label>Кому<select name="u">${opts(people.map((u) => [u, nm(u)]), u0)}</select></label>` : ""}
  <label>Сумма<input name="a" inputmode="decimal" required${a0 ? ` value="${a0}"` : ""}></label><label>${dir === "back" ? "Куда вернули" : "Из чьих денег"}<select name="w">${opts(S.P.wallets.map((w) => [w.id, w.name]))}</select></label>
  <label>Заметка<input name="n" placeholder="На лёд и стаканы"></label><p class="note">Запись попадёт в расчёт после подтверждения второй стороной.</p>`,
    async (f) => { const a = num(fv(f, "a")); if (!a) return false;
      await q(T("advances").insert({ event_id: D.ev.id, user_id: pm.full ? fv(f, "u") : meId(), amount: a, wallet_id: fv(f, "w") || null, direction: dir, note: fv(f, "n") || null, created_by: meId() })); });
}

/* ----- итог ----- */
function eSum() {
  const D = S.D, c = calc(), W = S.P.wallets, sh = Object.fromEntries(D.shares.map((s) => [s.wallet_id, num(s.pct)]));
  const sum = Object.values(sh).reduce((s, v) => s + v, 0);
  const bars = D.bars.map((b) => { const rows = stock(b.id); const cash = D.income.filter((x) => x.kind === "bar" && x.bar_id === b.id).reduce((s, x) => s + incVal(x), 0);
    const exp = rows.reduce((s, r) => s + (r.exp || 0), 0); return { b, cash, exp, diff: cash - exp, free: rows.reduce((s, r) => s + r.freeCost, 0), ok: rows.length && rows.every((r) => r.counted) }; });
  const hand = Object.values(c.adv).reduce((s, r) => s + Math.max(0, r.hand), 0);
  return kpis([["Доходы", fmt(c.I)], ["Расходы", fmt(c.C)], ["Прибыль", fmt(c.profit), c.profit < 0 ? "var(--warn)" : "var(--ok)"], ["Не оплачено", fmt(c.R), c.R > 0.5 ? "var(--warn)" : ""]]) + beBox() + planBox() +
  `<div class="box"><div class="bh"><h2>Кто сколько получает</h2><button class="lnk" data-a="shares">Доли</button></div>
  <table><thead><tr><th>Кошелёк</th><th class="n">Вложил</th><th class="n">Доля</th><th class="n">К выплате</th></tr></thead><tbody>
  ${W.filter((w) => w.kind === "person" || sh[w.id]).map((w) => { const own = w.kind === "person" ? c.spentW[w.id] || 0 : 0, pr = (c.profit * (sh[w.id] || 0)) / 100;
    const parts = w.kind === "person" ? ownParts(w.id) : [];
    return `<tr><td>${esc(w.name)}</td><td class="n">${w.kind === "person" ? fmt(own) : "—"}</td><td class="n">${sh[w.id] || 0}%<br><small class="mut">${fmt(pr)}</small></td><td class="n"><b>${fmt(own + pr)}</b></td></tr>${parts.length ? `<tr><td colspan="4" style="padding-top:0">${parts.map((x) => `<small class="${x.warn ? "rest" : "mut"}" style="display:block">↳ ${esc(x.t)} ₸${x.sub ? ` — ${esc(x.sub)}` : ""}</small>`).join("")}</td></tr>` : ""}`; }).join("") || '<tr><td colspan="4" class="mut">Добавьте кошельки-людей в справочниках проекта.</td></tr>'}</tbody></table>
  ${sum && Math.abs(sum - 100) > 0.01 ? `<p class="note rest">Сумма долей ${sum}% — должно быть 100%.</p>` : ""}
  <p class="note">«Вложил» — что человек оплатил из своих, включая выданные авансы. Получает это обратно плюс долю прибыли. Прибыль уже посчитана за вычетом всех расходов, в том числе оплаченных из своих.</p>
  ${hand > 0.5 ? `<p class="note rest">Из выданных авансов ещё не потрачено ${fmt(hand)} — поэтому «Оплачено по смете» меньше, чем вложено.</p>` : ""}</div>
  ${settleBox()}${flowBox()}
  <div class="box"><h2>Сверка баров</h2>${bars.map((x) => `<div class="it st"><span class="l">${esc(x.b.name)}<small>касса ${fmt(x.cash)} · по складу ${fmt(x.exp)} · бесплатно ${fmt(x.free)}</small></span><span class="r">${x.ok ? `<b class="${Math.abs(x.diff) > x.exp * 0.03 ? "rest" : "okc"}">${x.diff >= 0 ? "+" : ""}${fmt(x.diff)}</b>` : '<span class="pill w">нет остатков</span>'}</span></div>`).join("") || '<div class="empty">Нет баров</div>'}</div>
  <div class="box"><h2>Что ещё не закрыто</h2><div class="it st"><span class="l">Не оплачено по смете</span><span class="r">${fmt(c.R)}</span></div><div class="it st"><span class="l">Деньги на руках у работников</span><span class="r">${fmt(hand)}</span></div>
  <div class="it st"><span class="l">Фри-дринки выдано</span><span class="r">${D.reds.length}</span></div></div>` + eReports();
}

/* ----- откуда «Вложил» и пошаговое движение денег ----- */
const dtS = (s) => { const d = new Date(s); return isNaN(d) ? "" : d.toLocaleString("ru-RU", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }).replace(",", ""); };
function ownParts(wid) {
  const D = S.D, c = calc(), ex = Object.fromEntries(D.expenses.map((x) => [x.id, x])), out = [];
  const pays = {}; for (const p of D.payments.filter((p) => !p.advance_user_id && p.wallet_id === wid)) { const k = ex[p.expense_id]?.title || "оплата"; pays[k] = (pays[k] || 0) + num(p.amount); }
  for (const [k, v] of Object.entries(pays)) out.push({ t: `${k} ${fmtN(v)}` });
  const by = {}; for (const a of D.advances.filter((a) => a.confirmed_by && a.wallet_id === wid)) by[a.user_id] = (by[a.user_id] || 0) + (a.direction === "back" ? -1 : 1) * num(a.amount);
  for (const [u, v] of Object.entries(by)) { if (Math.abs(v) < 0.5) continue; const r = c.adv[u] || { out: 0, back: 0, spent: 0, hand: 0 }, net = r.out - r.back || 1, k = v / net;
    const sp = Math.max(0, Math.min(v, r.spent * k)), hand = Math.max(0, v - sp);
    out.push({ t: `аванс ${nm(u)} ${fmtN(v)}`, sub: `потрачено ${fmtN(sp)}${hand > 0.5 ? ` · на руках ${fmtN(hand)}` : ""}`, warn: hand > 0.5 }); }
  return out;
}
function moneyFlow() {
  const D = S.D, W = Object.fromEntries(S.P.wallets.map((w) => [w.id, w.name])), ex = Object.fromEntries(D.expenses.map((x) => [x.id, x])), L = [];
  const KIND = { entrance: "Вход", bar: "Бар", partner: "Партнёр", merch: "Мерч" };
  for (const p of D.payments) L.push({ at: p.created_at, who: p.advance_user_id ? `${nm(p.advance_user_id)} (из аванса)` : W[p.wallet_id] || "—", what: `оплатил(а): ${ex[p.expense_id]?.title || "статья удалена"}`, v: -num(p.amount) });
  for (const a of D.advances) { const back = a.direction === "back";
    L.push({ at: a.created_at, who: back ? nm(a.user_id) : W[a.wallet_id] || "—", what: back ? `вернул(а) остаток аванса → ${W[a.wallet_id] || ""}` : `выдал(а) аванс → ${nm(a.user_id)}${a.note ? ` (${a.note})` : ""}`, v: back ? num(a.amount) : -num(a.amount), pend: !a.confirmed_by }); }
  for (const x of D.income) { const bar = x.bar_id ? D.bars.find((b) => b.id === x.bar_id)?.name : "";
    L.push({ at: x.created_at, who: `${KIND[x.kind] || "Доход"}${bar ? " · " + bar : ""}`, what: `доход: ${x.title || ""}${x.kind !== "partner" ? ` · нал ${fmtN(x.cash)} / карта ${fmtN(x.card)}` : x.gross ? ` · договор ${fmtN(x.gross)}` : ""}`, v: incVal(x), inc: true }); }
  return L.sort((a, b) => String(a.at).localeCompare(String(b.at)));
}
function flowBox() {
  const L = moneyFlow(); if (!L.length) return "";
  const all = S.flowAll, rows = all ? L : L.slice(-8);
  return `<div class="box"><div class="bh"><h2>Движение денег · ${L.length}</h2>${L.length > 8 ? `<button class="lnk" data-a="flowAll">${all ? "Свернуть" : "Показать всё"}</button>` : ""}</div>
  ${!all && L.length > 8 ? `<p class="note" style="margin-top:0">Последние 8 из ${L.length}.</p>` : ""}
  ${rows.map((r) => `<div class="it st"><span class="l"><b>${esc(r.who)}</b> ${esc(r.what)}<small>${dtS(r.at)}${r.pend ? ' · <span class="rest">не подтверждено</span>' : ""}</small></span><span class="r" style="color:${r.inc ? "var(--ok)" : r.v > 0 ? "var(--ok)" : "inherit"}">${r.v > 0 ? "+" : "−"}${fmt(Math.abs(r.v))}</span></div>`).join("")}
  <p class="note">Все оплаты, авансы, возвраты и доходы по времени. «Из аванса» — работник платил деньгами, которые ему выдали.</p></div>`;
}
function aShares() {
  const D = S.D, W = S.P.wallets, sh = Object.fromEntries(D.shares.map((s) => [s.wallet_id, s.pct]));
  sheet("Доли прибыли", W.map((w) => `<label>${esc(w.name)}, %<input name="s_${w.id}" inputmode="decimal" value="${esc(sh[w.id] ?? "")}" placeholder="0"></label>`).join("") + '<p class="note">В сумме 100.</p>',
    async (f) => { await q(T("shares").delete().eq("event_id", D.ev.id));
      const rows = W.map((w) => ({ event_id: D.ev.id, wallet_id: w.id, pct: num(f.elements["s_" + w.id].value) })).filter((r) => r.pct);
      if (rows.length) await q(T("shares").insert(rows)); });
}

/* ============================ экспорт в Excel (xlsx без библиотек) ============================ */
const XL = (() => {
  const enc = new TextEncoder(), X = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "");
  const crcT = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  const crc = (b) => { let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = crcT[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  function zip(files, mime) {
    const parts = [], cen = []; let off = 0;
    const u16 = (v) => [v & 255, (v >>> 8) & 255], u32 = (v) => [v & 255, (v >>> 8) & 255, (v >>> 16) & 255, (v >>> 24) & 255];
    for (const [name, text] of files) {
      const nb = enc.encode(name), data = typeof text === "string" ? enc.encode(text) : text, c = crc(data);
      const loc = [...u32(0x04034b50), ...u16(20), ...u16(0x0800), ...u16(0), ...u16(0), ...u16(0x21), ...u32(c), ...u32(data.length), ...u32(data.length), ...u16(nb.length), ...u16(0)];
      parts.push(new Uint8Array(loc), nb, data);
      cen.push(new Uint8Array([...u32(0x02014b50), ...u16(20), ...u16(20), ...u16(0x0800), ...u16(0), ...u16(0), ...u16(0x21), ...u32(c), ...u32(data.length), ...u32(data.length), ...u16(nb.length), ...u16(0), ...u16(0), ...u16(0), ...u16(0), ...u32(0), ...u32(off)]), nb);
      off += loc.length + nb.length + data.length;
    }
    const cl = cen.reduce((s, b) => s + b.length, 0);
    const end = new Uint8Array([...u32(0x06054b50), ...u16(0), ...u16(0), ...u16(files.length), ...u16(files.length), ...u32(cl), ...u32(off), ...u16(0)]);
    return new Blob([...parts, ...cen, end], { type: mime || "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
  }
  const col = (i) => { let s = ""; i++; while (i) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); } return s; };
  // стили: 0 обычный, 1 жирный, 2 деньги, 3 жирные деньги, 4 заголовок (жирный, серый фон), 5 крупный заголовок, 6 мелкий серый
  const styles = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<numFmts count="1"><numFmt numFmtId="164" formatCode="#,##0"/></numFmts>
<fonts count="4"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="14"/><name val="Calibri"/></font><font><sz val="9"/><color rgb="FF777777"/><name val="Calibri"/></font></fonts>
<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFEDEDED"/></patternFill></fill></fills>
<borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs>
<cellXfs count="7"><xf/><xf fontId="1" applyFont="1"/><xf numFmtId="164" applyNumberFormat="1"/><xf numFmtId="164" fontId="1" applyNumberFormat="1" applyFont="1"/><xf fontId="1" fillId="2" applyFont="1" applyFill="1"/><xf fontId="2" applyFont="1"/><xf fontId="3" applyFont="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;
  // sheet: { name, widths:[..], rows:[[cell..]] }, cell: string | number | {v, s}
  function sheetXml(sh) {
    const rows = sh.rows.map((r, ri) => `<row r="${ri + 1}">${r.map((c, ci) => {
      if (c == null || c === "") return ""; const o = typeof c === "object" ? c : { v: c }, ref = col(ci) + (ri + 1);
      if (typeof o.v === "number" && isFinite(o.v)) return `<c r="${ref}" s="${o.s ?? 2}"><v>${Math.round(o.v * 100) / 100}</v></c>`;
      return `<c r="${ref}" t="inlineStr" s="${o.s ?? 0}"><is><t xml:space="preserve">${X(o.v)}</t></is></c>`; }).join("")}</row>`).join("");
    const cols = (sh.widths || []).map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join("");
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">${sh.freeze ? `<sheetViews><sheetView workbookViewId="0"><pane ySplit="${sh.freeze}" topLeftCell="A${sh.freeze + 1}" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>` : ""}${cols ? `<cols>${cols}</cols>` : ""}<sheetData>${rows}</sheetData></worksheet>`;
  }
  function book(sheets) {
    const safe = (n, i) => (String(n).replace(/[\\/?*\[\]:]/g, " ").slice(0, 31) || "Лист" + (i + 1));
    const f = [["[Content_Types].xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join("")}</Types>`],
      ["_rels/.rels", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
      ["xl/workbook.xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${sheets.map((s, i) => `<sheet name="${X(safe(s.name, i))}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("")}</sheets></workbook>`],
      ["xl/_rels/workbook.xml.rels", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join("")}<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`],
      ["xl/styles.xml", styles], ...sheets.map((s, i) => [`xl/worksheets/sheet${i + 1}.xml`, sheetXml(s)])];
    return zip(f);
  }
  return { book, zip };
})();
const fileName = (s) => String(s).replace(/[^0-9A-Za-zА-Яа-яЁёӘәҒғҚқҢңӨөҰұҮүҺһІі ._-]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 80) || "file";
function smetaSheets() {
  const D = S.D, P = S.P, c = calc(), W = Object.fromEntries(P.wallets.map((w) => [w.id, w.name]));
  const B = (v) => ({ v, s: 1 }), H = (v) => ({ v, s: 4 }), M = (v) => ({ v: Math.round(num(v)), s: 2 }), MB = (v) => ({ v: Math.round(num(v)), s: 3 });
  const ev = D.ev, head = [[{ v: ev.name, s: 5 }], [[fdate(ev.date), ev.start_time ? String(ev.start_time).slice(0, 5) : "", ev.location || ""].filter(Boolean).join(" · ")], [{ v: "Выгружено " + new Date().toLocaleString("ru-RU"), s: 6 }], []];
  // сводка
  const sh = Object.fromEntries(D.shares.map((s) => [s.wallet_id, num(s.pct)]));
  const sum = [...head, [H("Показатель"), H("Сумма, ₸")], ["Доходы", M(c.I)], ["Расходы", M(c.C)], [B("Прибыль"), MB(c.profit)], ["Оплачено по смете", M(c.P)], ["Осталось оплатить", M(c.R)], [],
    [H("Кошелёк / партнёр"), H("Вложил, ₸"), H("Доля, %"), H("Доля прибыли, ₸"), H("К выплате, ₸")],
    ...P.wallets.filter((w) => w.kind === "person" || sh[w.id]).map((w) => { const own = w.kind === "person" ? c.spentW[w.id] || 0 : 0, pr = (c.profit * (sh[w.id] || 0)) / 100;
      return [w.name, w.kind === "person" ? M(own) : "—", { v: sh[w.id] || 0, s: 0 }, M(pr), MB(own + pr)]; })];
  // расходы
  const cats = [...P.cats, ...(D.expenses.some((x) => !x.category_id) ? [{ id: null, name: "Без категории" }] : [])];
  const exp = [...head, [H("Категория"), H("Статья"), H("Цена, ₸"), H("Кол-во"), H("Сумма, ₸"), H("Оплачено, ₸"), H("Остаток, ₸"), H("Кому"), H("Кем оплачено"), H("Примечание")]];
  for (const cat of cats) {
    const xs = D.expenses.filter((x) => (x.category_id || null) === cat.id); if (!xs.length) continue;
    for (const x of xs) {
      const C = cost(x), Pd = paidOf(x.id);
      const who = [...new Set(D.payments.filter((p) => p.expense_id === x.id).map((p) => (p.advance_user_id ? "аванс: " + (nm(p.advance_user_id) || "работник") : W[p.wallet_id] || "")))].filter(Boolean).join(", ");
      exp.push([cat.name, x.title, num(x.price) ? M(x.price) : "", { v: num(x.qty) || 1, s: 0 }, M(C), M(Pd), C - Pd > 0.5 ? M(C - Pd) : "", x.payee || "", who, x.note || ""]);
    }
    const t = xs.reduce((s, x) => s + cost(x), 0), tp = xs.reduce((s, x) => s + paidOf(x.id), 0);
    exp.push([B("Итого: " + cat.name), "", "", "", MB(t), MB(tp), t - tp > 0.5 ? MB(t - tp) : "", "", "", ""], []);
  }
  exp.push([B("ВСЕГО РАСХОДЫ"), "", "", "", MB(c.C), MB(c.P), MB(c.R)]);
  // доходы
  const KIND = { partner: "Партнёры", entrance: "Вход", bar: "Бары", merch: "Мерч" }, barName = (id) => D.bars.find((b) => b.id === id)?.name || "";
  const inc = [...head, [H("Вид"), H("Название"), H("Наличные, ₸"), H("Безнал, ₸"), H("Сумма договора, ₸"), H("Вычеты"), H("Итого, ₸")]];
  for (const k of Object.keys(KIND)) {
    const xs = D.income.filter((x) => x.kind === k); if (!xs.length) continue;
    for (const x of xs) {
      const steps = (x.steps || []).map((s) => (s.t === "vat" ? `НДС ${s.v}%` : s.t === "pct" ? `−${s.v}%` : `−${fmtN(num(s.v))}`) + (s.n ? " " + s.n : "")).join("; ");
      inc.push([KIND[k], x.title + (k === "bar" && x.bar_id ? " · " + barName(x.bar_id) : ""), k === "partner" ? "" : M(x.cash), k === "partner" ? "" : M(x.card), k === "partner" ? M(x.gross) : "", steps, MB(incVal(x))]);
    }
    inc.push([B("Итого: " + KIND[k]), "", "", "", "", "", MB(xs.reduce((s, x) => s + incVal(x), 0))], []);
  }
  inc.push([B("ВСЕГО ДОХОДЫ"), "", "", "", "", "", MB(c.I)]);
  return [{ name: "Сводка", widths: [28, 16, 10, 18, 16], rows: sum },
    { name: "Расходы", widths: [18, 34, 12, 8, 14, 14, 13, 20, 24, 30], rows: exp, freeze: 5 },
    { name: "Доходы", widths: [12, 34, 14, 14, 18, 28, 14], rows: inc, freeze: 5 }];
}
async function sendFileToBot(blob, name, caption) {
  const b64 = await new Promise((ok) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(",")[1]); r.readAsDataURL(blob); });
  try { const r = await fetch(SUPABASE_URL + "/functions/v1/export", { method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + S.token, apikey: SUPABASE_ANON_KEY },
      body: JSON.stringify({ name, b64, caption }) }); const j = await r.json(); return j.sent === true; } catch { return false; }
}
function saveBlob(blob, name) { const u = URL.createObjectURL(blob), a = document.createElement("a"); a.href = u; a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 5000); }
async function aExportSmeta() {
  if (!perms().full) return toast("Выгрузка доступна организатору и партнёрам");
  const name = fileName(`Смета ${S.D.ev.name} ${S.D.ev.date || ""}`) + ".xlsx", blob = XL.book(smetaSheets());
  toast("Готовлю файл…");
  if (tg?.initData && (await sendFileToBot(blob, name, `📊 Смета: ${S.D.ev.name}`))) { haptic("success"); return toast("Файл отправлен вам в бот"); }
  saveBlob(blob, name); toast("Файл скачан");
}
/* PDF: модуль и шрифты лежат на сайте (pdf.js, pdf-fonts.js) и грузятся только при выгрузке */
const PDF = { doc: async () => (await import(new URL("pdf.js", document.baseURI).href)).PDF.doc() };
const nfR = (v) => Math.round(num(v)).toLocaleString("ru-RU").replace(/\u00a0|\u202f/g, " ");
async function smetaPdf() {
  const D = S.D, P = S.P, c = calc(), ev = D.ev, W = Object.fromEntries(P.wallets.map((w) => [w.id, w.name])), d = await PDF.doc();
  const sh = Object.fromEntries(D.shares.map((s) => [s.wallet_id, num(s.pct)]));
  d.h("Смета: " + ev.name, 18).p([fdate(ev.date), ev.start_time ? String(ev.start_time).slice(0, 5) : "", ev.location || ""].filter(Boolean).join(" · "), { color: "666666" }).hr();
  d.table(["Показатель", "Сумма, ₸"], [["Доходы", nfR(c.I)], ["Расходы", nfR(c.C)], [{ v: "Прибыль", b: true }, { v: nfR(c.profit), b: true }], ["Оплачено по смете", nfR(c.P)], ["Осталось оплатить", nfR(c.R)]], [3, 1]);
  const ws = P.wallets.filter((w) => w.kind === "person" || sh[w.id]);
  if (ws.length) d.h("Кто сколько получает", 13).table(["Кошелёк", "Вложил, ₸", "Доля", "Доля прибыли, ₸", "К выплате, ₸"], ws.map((w) => { const own = w.kind === "person" ? c.spentW[w.id] || 0 : 0, pr = (c.profit * (sh[w.id] || 0)) / 100;
    const parts = w.kind === "person" ? ownParts(w.id) : [];
    return [w.name + parts.map((x) => "\n  " + x.t + (x.sub ? ` (${x.sub})` : "")).join(""), w.kind === "person" ? nfR(own) : "—", (sh[w.id] || 0) + "%", nfR(pr), { v: nfR(own + pr), b: true }]; }), [5, 2, 1, 2, 2]);
  d.p(`Прибыль ${nfR(c.profit)} = доходы ${nfR(c.I)} − расходы ${nfR(c.C)} (включая оплаченное из своих). К выплате = вложенное + доля прибыли.`, { sz: 8.5, color: "666666" });
  d.h("Расходы", 15);
  const cats = [...P.cats, ...(D.expenses.some((x) => !x.category_id) ? [{ id: null, name: "Без категории" }] : [])];
  for (const cat of cats) { const xs = D.expenses.filter((x) => (x.category_id || null) === cat.id); if (!xs.length) continue;
    const t = xs.reduce((s, x) => s + cost(x), 0), tp = xs.reduce((s, x) => s + paidOf(x.id), 0);
    d.p(cat.name, { b: true, sz: 11.5, after: 4 }).table(["Статья", "Шт.", "Сумма, ₸", "Оплачено, ₸", "Остаток, ₸", "Кем оплачено"], [...xs.map((x) => { const C = cost(x), Pd = paidOf(x.id);
      const who = [...new Set(D.payments.filter((p) => p.expense_id === x.id).map((p) => (p.advance_user_id ? "аванс: " + (nm(p.advance_user_id) || "работник") : W[p.wallet_id] || "")))].filter(Boolean).join(", ");
      return [x.title + (x.payee ? ` (${x.payee})` : ""), String(num(x.qty) || 1), nfR(C), nfR(Pd), C - Pd > 0.5 ? { v: nfR(C - Pd), color: "C62828" } : "", who]; }),
      [{ v: "Итого", b: true }, "", { v: nfR(t), b: true }, { v: nfR(tp), b: true }, t - tp > 0.5 ? { v: nfR(t - tp), b: true, color: "C62828" } : "", ""]], [5, 1, 2, 2, 2, 3], { right: [false, true, true, true, true, false] }); }
  d.p([{ t: "Всего расходы: ", b: true }, { t: `${nfR(c.C)} ₸ · оплачено ${nfR(c.P)} ₸ · осталось ${nfR(c.R)} ₸` }], { sz: 11 });
  const KIND = { partner: "Партнёры", entrance: "Вход", bar: "Бары", merch: "Мерч" }, barName = (id) => D.bars.find((b) => b.id === id)?.name || "", rows = [];
  for (const k of Object.keys(KIND)) for (const x of D.income.filter((y) => y.kind === k))
    rows.push([KIND[k], x.title + (k === "bar" && x.bar_id ? " · " + barName(x.bar_id) : ""), k === "partner" ? "" : nfR(x.cash), k === "partner" ? "" : nfR(x.card), k === "partner" ? nfR(x.gross) : "", nfR(incVal(x))]);
  if (rows.length) d.h("Доходы", 15).table(["Вид", "Название", "Наличные", "Безнал", "Договор", "Итого, ₸"], [...rows, [{ v: "Всего", b: true }, "", "", "", "", { v: nfR(c.I), b: true }]], [2, 4, 2, 2, 2, 2], { right: [false, false, true, true, true, true] });
  const FL = moneyFlow();
  if (FL.length) d.h("Движение денег", 15).table(["Когда", "Кто", "Что", "Сумма, ₸"], FL.map((r) => [dtS(r.at), r.who, r.what + (r.pend ? " (не подтверждено)" : ""), { v: (r.v > 0 ? "+" : "−") + nfR(Math.abs(r.v)), color: r.v > 0 ? "2E7D32" : undefined }]), [2, 3, 6, 2], { right: [false, false, false, true] });
  return d.blob(`${ev.name} · выгружено ${new Date().toLocaleString("ru-RU")} · Event Planner`);
}
async function aExportSmetaPdf() {
  if (!perms().full) return toast("Выгрузка доступна организатору и партнёрам");
  toast("Готовлю PDF…");
  try { const blob = await smetaPdf(), name = fileName(`Смета ${S.D.ev.name} ${S.D.ev.date || ""}`) + ".pdf";
    if (tg?.initData && (await sendFileToBot(blob, name, `📄 Смета: ${S.D.ev.name}`))) { haptic("success"); return toast("PDF отправлен вам в бот"); }
    saveBlob(blob, name); toast("PDF скачан"); } catch (e) { reportErr("pdf: " + (e?.message || e), e?.stack); toast("Не удалось сделать PDF"); }
}
async function repPdf(t, V, guests) {
  const D = S.D, ctx = { ev: D.ev.name, date: fdate(D.ev.date), place: D.ev.location || "", partner: t.partner || "", guests: "" };
  const gb = t.blocks.find((b) => b.t === "guests"); ctx.guests = String((gb && V[gb.id]) || guests || "");
  const ids = t.blocks.filter((b) => b.t === "photos").flatMap((b) => V[b.id]?.photos || []);
  const atts = ids.length ? Object.fromEntries((await q(T("attachments").select("id,data").in("id", ids))).map((a) => [a.id, a.data])) : {};
  const d = await PDF.doc();
  for (const b of t.blocks) {
    if (b.t === "heading") d.h(repFill(b.text, ctx), 17);
    else if (b.t === "text") { for (const line of repFill(b.text, ctx).split("\n")) { if (/:\s*$/.test(line)) continue; line.trim() ? d.p(line, { after: 2 }) : d.space(6); } d.space(4); }
    else if (b.t === "field") { if (V[b.id]) d.p([{ t: b.label + ": ", b: true }, { t: V[b.id] }]); }
    else if (b.t === "guests") d.p([{ t: b.label + ": ", b: true }, { t: ctx.guests || "—" }]);
    else if (b.t === "list") { const v = V[b.id] || {}; d.h(b.label, 13);
      (b.items || []).forEach((it, i) => { const ok = (v.done || []).includes(i); d.p([{ t: ok ? "✓  " : "✗  ", b: true, color: ok ? "2E7D32" : "C62828" }, { t: it }], { after: 2 }); });
      if (v.note) d.p(v.note, { color: "555555" }); d.space(4); }
    else if (b.t === "sales") { const v = V[b.id] || {}, nf = (n) => (n == null ? "—" : Number(n).toLocaleString("ru-RU", { maximumFractionDigits: 1 }).replace(/\u00a0|\u202f/g, " "));
      const vals = repSales(b).map((x) => [x.name, v[x.pid] ?? x.n]), tot = vals.reduce((s, r) => s + (num(r[1]) || 0), 0), rows = vals.map((r) => [r[0], nf(r[1])]);
      d.h(b.label, 13).table(["Позиция", b.unit === "portions" ? "Порций" : "Продано, бут./шт."], [...rows, ...(rows.length > 1 ? [[{ v: "Итого", b: true }, { v: nf(tot), b: true }]] : [])], [3, 1]); }
    else if (b.t === "photos") { const v = V[b.id] || {}; if (!(v.links || []).length && !(v.photos || []).length) continue;
      d.h(b.label, 13); for (const l of v.links || []) d.p(l, { color: "1155CC", after: 2 });
      for (const id of v.photos || []) { const s = atts[id]; if (s && /^data:image\/jpe?g/.test(s)) d.img(Uint8Array.from(atob(s.split(",")[1]), (c) => c.charCodeAt(0)), { w: 380 }); } }
  }
  const blob = d.blob(`Сформировано ${new Date().toLocaleDateString("ru-RU")} · Event Planner`), name = fileName(`${t.name} ${D.ev.name} ${D.ev.date || ""}`) + ".pdf";
  if (tg?.initData && (await sendFileToBot(blob, name, `📄 ${t.name}: ${D.ev.name}`))) { haptic("success"); return toast("PDF отправлен вам в бот"); }
  saveBlob(blob, name); toast("PDF скачан");
}
/* ============================ отчёты партнёрам: шаблоны и Word ============================ */
const DOCX = (() => {
  const X = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "");
  const run = (t, o = {}) => `<w:r><w:rPr>${o.b ? "<w:b/>" : ""}${o.color ? `<w:color w:val="${o.color}"/>` : ""}${o.sz ? `<w:sz w:val="${o.sz}"/><w:szCs w:val="${o.sz}"/>` : ""}</w:rPr><w:t xml:space="preserve">${X(t)}</w:t></w:r>`;
  const P = (runs, o = {}) => `<w:p><w:pPr>${o.center ? '<w:jc w:val="center"/>' : ""}<w:spacing w:after="${o.after ?? 120}"/></w:pPr>${Array.isArray(runs) ? runs.join("") : run(runs, o)}</w:p>`;
  const cell = (t, o = {}) => `<w:tc><w:tcPr>${o.w ? `<w:tcW w:w="${o.w}" w:type="dxa"/>` : ""}${o.fill ? `<w:shd w:val="clear" w:color="auto" w:fill="${o.fill}"/>` : ""}</w:tcPr><w:p><w:pPr>${o.right ? '<w:jc w:val="right"/>' : ""}<w:spacing w:after="0"/></w:pPr>${run(t, o)}</w:p></w:tc>`;
  const B = '<w:top w:val="single" w:sz="4" w:color="BBBBBB"/><w:left w:val="single" w:sz="4" w:color="BBBBBB"/><w:bottom w:val="single" w:sz="4" w:color="BBBBBB"/><w:right w:val="single" w:sz="4" w:color="BBBBBB"/><w:insideH w:val="single" w:sz="4" w:color="BBBBBB"/><w:insideV w:val="single" w:sz="4" w:color="BBBBBB"/>';
  const table = (head, rows, widths) => `<w:tbl><w:tblPr><w:tblW w:w="0" w:type="auto"/><w:tblBorders>${B}</w:tblBorders><w:tblCellMar><w:left w:w="100" w:type="dxa"/><w:right w:w="100" w:type="dxa"/></w:tblCellMar></w:tblPr>`
    + `<w:tr>${head.map((h, i) => cell(h, { b: true, fill: "EDEDED", w: widths?.[i], right: i > 0 })).join("")}</w:tr>`
    + rows.map((r) => `<w:tr>${r.map((c, i) => cell(c.v ?? c, { b: c.b, w: widths?.[i], right: i > 0 })).join("")}</w:tr>`).join("") + "</w:tbl>" + P("", { after: 120 });
  // картинки: { bytes, w, h }, ширина до 15 см
  function image(i, img) {
    const maxW = 5400000, cx = maxW, cy = Math.round((maxW * img.h) / img.w);
    return `<w:p><w:pPr><w:spacing w:after="120"/></w:pPr><w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="${i + 1}" name="Фото ${i + 1}"/>`
      + `<a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture">`
      + `<pic:nvPicPr><pic:cNvPr id="${i + 1}" name="img${i + 1}.jpeg"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="rImg${i + 1}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>`
      + `<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>`;
  }
  function build(body, images) {
    const doc = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"><w:body>${body}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134" w:header="567" w:footer="567" w:gutter="0"/></w:sectPr></w:body></w:document>`;
    const styles = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Calibri" w:eastAsia="Calibri"/><w:sz w:val="22"/><w:szCs w:val="22"/><w:lang w:val="ru-RU"/></w:rPr></w:rPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style></w:styles>`;
    return XL.zip([
      ["[Content_Types].xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="jpeg" ContentType="image/jpeg"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>`],
      ["_rels/.rels", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`],
      ["word/_rels/document.xml.rels", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rSt" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>${images.map((_, i) => `<Relationship Id="rImg${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/img${i + 1}.jpeg"/>`).join("")}</Relationships>`],
      ["word/document.xml", doc], ["word/styles.xml", styles], ...images.map((im, i) => [`word/media/img${i + 1}.jpeg`, im.bytes])],
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document");
  }
  return { run, P, table, image, build };
})();
const RB = { heading: "Заголовок", text: "Текст", field: "Поле для заполнения", list: "Обязанности (с отметками)", sales: "Продажи позиций", guests: "Количество гостей", photos: "Фото" };
const RB_HINT = { heading: "Крупная строка", text: "Можно вставлять: {мероприятие} {дата} {место} {партнёр} {гостей}", field: "Заполняется в каждом мероприятии: номер договора, даты, ответственный…",
  list: "Пункты — по строке; в мероприятии отмечаете, что выполнено", sales: "Считается по закрытию баров; цифру можно поправить", guests: "Берётся из входа; можно поправить", photos: "Ссылки и/или загруженные фото" };
const rbId = () => Math.random().toString(36).slice(2, 9);
const REP_PRESETS = {
  full: () => [{ id: rbId(), t: "heading", text: "Отчёт о проведении мероприятия" }, { id: rbId(), t: "text", text: "Мероприятие: {мероприятие}\nДата: {дата}\nМесто: {место}\nПартнёр: {партнёр}" },
    { id: rbId(), t: "field", label: "Номер договора" }, { id: rbId(), t: "field", label: "Даты размещения" },
    { id: rbId(), t: "list", label: "Выполненные обязательства", items: ["Размещение логотипа на афише", "Брендированная зона / стойка", "Упоминание в соцсетях", "Продажа продукции на барах"] },
    { id: rbId(), t: "guests", label: "Количество гостей" }, { id: rbId(), t: "sales", label: "Продажи продукции", products: [], unit: "bottles" },
    { id: rbId(), t: "photos", label: "Фотоотчёт" }, { id: rbId(), t: "field", label: "Комментарий" }],
  short: () => [{ id: rbId(), t: "heading", text: "Отчёт: {мероприятие}" }, { id: rbId(), t: "sales", label: "Продано", products: [], unit: "bottles" }, { id: rbId(), t: "photos", label: "Фото" }],
};
async function loadReports() {
  const D = S.D; if (D._repLoading) return; D._repLoading = true;
  try { [D.rt, D.er] = await Promise.all([q(T("report_templates").select("*").eq("project_id", S.P.proj.id).order("created_at")), q(T("event_reports").select("*").eq("event_id", D.ev.id))]); }
  catch { D.rt = D.rt || []; D.er = D.er || []; }
  D._repLoading = false; if (S.view === "event" && !ov.classList.contains("on")) render();
}
function eReports() {
  const D = S.D; if (!D.rt) { loadReports(); return '<div class="box"><h2>Отчёты партнёрам</h2><div class="empty">Загрузка…</div></div>'; }
  return `<div class="box"><div class="bh"><h2>Отчёты партнёрам</h2><button class="lnk" data-a="repTpl" data-id="new">+ Шаблон</button></div>
  ${D.rt.map((t) => { const r = D.er.find((x) => x.template_id === t.id);
    return `<div class="it"><span class="l" data-a="repFill" data-id="${t.id}" style="flex:1"><b>${esc(t.name)}</b>${r ? ' <span class="pill g">заполнен</span>' : ""}<small>${esc(t.partner || "")}${t.partner ? " · " : ""}${t.blocks.length} блоков · нажмите, чтобы заполнить</small></span><button class="lnk" data-a="repTpl" data-id="${t.id}">Шаблон</button></div>`; }).join("")
    || '<div class="empty">Создайте шаблон отчёта для партнёра — он сохранится в проекте и будет доступен на всех мероприятиях.</div>'}</div>`;
}
function repBlockRow(b) {
  const ps = (S.cat?.products || []).filter((p) => !p.archived);
  const extra = b.t === "heading" ? `<input data-k="text" value="${esc(b.text || "")}" placeholder="Текст заголовка">`
    : b.t === "text" ? `<textarea data-k="text" rows="3" placeholder="Текст">${esc(b.text || "")}</textarea>`
    : b.t === "list" ? `<input data-k="label" value="${esc(b.label || "")}" placeholder="Название списка"><textarea data-k="items" rows="4" placeholder="Пункт на строку">${esc((b.items || []).join("\n"))}</textarea>`
    : b.t === "sales" ? `<input data-k="label" value="${esc(b.label || "")}" placeholder="Название блока"><select data-k="unit">${[["bottles", "в бутылках / штуках"], ["portions", "в порциях"]].map(([v, l]) => `<option value="${v}"${b.unit === v ? " selected" : ""}>${l}</option>`).join("")}</select>
        <details><summary>Позиции партнёра: выбрано ${(b.products || []).length}</summary><div style="max-height:220px;overflow:auto">${ps.map((p) => `<label class="chk"><input type="checkbox" data-p="${p.id}"${(b.products || []).includes(p.id) ? " checked" : ""}> ${esc(p.name)} <small class="mut">${esc(p.group_name || "")}</small></label>`).join("") || '<div class="empty">Каталог пуст</div>'}</div></details>`
    : `<input data-k="label" value="${esc(b.label || "")}" placeholder="Название">`;
  return `<div class="rb" data-id="${b.id}" data-t="${b.t}" style="display:grid;gap:6px;padding:8px;border:1px solid var(--line,#ddd);border-radius:10px">
    <div class="row2" style="margin:0;flex-wrap:nowrap;align-items:center"><b style="flex:1">${RB[b.t]}</b><button type="button" class="btn s" data-mv="-1">↑</button><button type="button" class="btn s" data-mv="1">↓</button><button type="button" class="btn s" data-rm>×</button></div>
    <small class="mut">${RB_HINT[b.t]}</small>${extra}</div>`;
}
const readBlocks = (box) => [...box.querySelectorAll(".rb")].map((r) => { const b = { id: r.dataset.id, t: r.dataset.t }; r.querySelectorAll("[data-k]").forEach((i) => { b[i.dataset.k] = i.dataset.k === "items" ? i.value.split("\n").map((x) => x.trim()).filter(Boolean) : i.value.trim(); });
  if (b.t === "sales") b.products = [...r.querySelectorAll("[data-p]:checked")].map((i) => i.dataset.p); return b; });
function aRepTpl(id) {
  const D = S.D, t = id === "new" ? null : D.rt.find((x) => x.id === id); if (id !== "new" && !t) return;
  const f = sheet(t ? `Шаблон: ${t.name}` : "Новый шаблон отчёта", `<label>Название шаблона *<input name="n" required value="${esc(t?.name || "")}" placeholder="Например: Gorilla — отчёт бренду"></label>
    <label>Партнёр<input name="p" value="${esc(t?.partner || "")}" placeholder="Кому отчёт"></label>
    ${t ? "" : `<div><div class="note">Начать с заготовки</div><div class="chips" style="margin-top:6px"><button type="button" class="chip on" data-pr="full">Подробный (договор, обязанности, фото)</button><button type="button" class="chip" data-pr="short">Короткий (продажи и фото)</button></div></div>`}
    <h3>Блоки отчёта</h3><div id="rbs" style="display:grid;gap:8px"></div>
    <select id="rbadd"><option value="">+ Добавить блок…</option>${Object.entries(RB).map(([k, l]) => `<option value="${k}">${l}</option>`).join("")}</select>`,
    async (g) => { const d = { name: fv(g, "n"), partner: fv(g, "p") || null, blocks: readBlocks(g.querySelector("#rbs")), updated_at: new Date().toISOString() }; if (!d.name) return false;
      if (t) await q(T("report_templates").update(d).eq("id", t.id)); else await q(T("report_templates").insert({ ...d, project_id: S.P.proj.id, created_by: S.me.id }));
      D.rt = null; }, { del: t ? async () => { await q(T("report_templates").delete().eq("id", t.id)); D.rt = null; } : null });
  const box = f.querySelector("#rbs"), draw = (bs) => { box.innerHTML = bs.map(repBlockRow).join(""); };
  draw(t ? t.blocks : REP_PRESETS.full());
  f.querySelectorAll("[data-pr]").forEach((b) => (b.onclick = () => { f.querySelectorAll("[data-pr]").forEach((x) => x.classList.toggle("on", x === b)); draw(REP_PRESETS[b.dataset.pr]()); }));
  box.addEventListener("click", (e) => { const r = e.target.closest(".rb"); if (!r) return;
    if (e.target.dataset.rm != null) r.remove(); else if (e.target.dataset.mv) { const s = +e.target.dataset.mv > 0 ? r.nextElementSibling : r.previousElementSibling; if (s) +e.target.dataset.mv > 0 ? s.after(r) : s.before(r); } });
  f.querySelector("#rbadd").onchange = (e) => { const t2 = e.target.value; if (!t2) return; box.insertAdjacentHTML("beforeend", repBlockRow({ id: rbId(), t: t2, label: RB[t2], items: [], products: [], unit: "bottles" })); e.target.value = ""; };
}
function repSales(b) {
  const out = []; for (const pid of b.products || []) { let n = null, open = false;
    for (const bar of S.D.bars) { const r = stock(bar.id).find((x) => x.pid === pid); if (!r) continue; if (r.sold == null) { open = true; continue; }
      const v = b.unit === "portions" ? r.portions : isPour(r.snap || r.p) ? r.sold / num((r.snap || r.p).bottle_ml) : r.sold; n = (n || 0) + num(v); }
    out.push({ pid, name: prod(pid)?.name || "позиция", n: n == null ? null : Math.round(n * 10) / 10, open }); }
  return out;
}
const repFill = (s, ctx) => String(s || "").replace(/\{мероприятие\}/g, ctx.ev).replace(/\{дата\}/g, ctx.date).replace(/\{место\}/g, ctx.place).replace(/\{партн[её]р\}/g, ctx.partner).replace(/\{гостей\}/g, ctx.guests);
async function aRepFill(tid) {
  const D = S.D, t = D.rt.find((x) => x.id === tid); if (!t) return;
  const r = D.er.find((x) => x.template_id === tid), V = JSON.parse(JSON.stringify(r?.vals || {}));
  let guests = null; try { const l = await rpc("door_log", { p_event: D.ev.id, p_limit: 1 }); guests = l?.people ?? null; } catch {}
  const phIds = new Set(t.blocks.filter((b) => b.t === "photos").flatMap((b) => V[b.id]?.photos || []));
  const thumbs = phIds.size ? Object.fromEntries((await q(T("attachments").select("id,data").in("id", [...phIds])).catch(() => [])).map((a) => [a.id, a.data])) : {};
  const ph = (bid) => (V[bid]?.photos || []).map((id) => `<span class="rph" data-ph="${id}" style="position:relative;display:inline-block;margin:4px"><img src="${thumbs[id] || ""}" style="width:84px;height:84px;object-fit:cover;border-radius:8px"><button type="button" data-rmph="${bid}:${id}" style="position:absolute;top:-6px;right:-6px" class="btn s">×</button></span>`).join("");
  const html = t.blocks.map((b) => {
    if (b.t === "heading") return `<h3>${esc(b.text || "")}</h3>`;
    if (b.t === "text") return `<p class="note" style="white-space:pre-wrap">${esc(b.text || "")}</p>`;
    if (b.t === "field") return `<label>${esc(b.label)}<input data-f="${b.id}" value="${esc(V[b.id] || "")}"></label>`;
    if (b.t === "list") { const v = V[b.id] || {}; return `<div><b>${esc(b.label)}</b>${(b.items || []).map((it, i) => `<label class="chk"><input type="checkbox" data-l="${b.id}" data-i="${i}"${(v.done || []).includes(i) ? " checked" : ""}> ${esc(it)}</label>`).join("")}<input data-ln="${b.id}" value="${esc(v.note || "")}" placeholder="Комментарий к обязанностям"></div>`; }
    if (b.t === "guests") return `<label>${esc(b.label)} <small class="mut">по входу: ${guests ?? "—"}</small><input data-g="${b.id}" inputmode="numeric" value="${esc(V[b.id] ?? "")}" placeholder="${guests ?? ""}"></label>`;
    if (b.t === "sales") { const ss = repSales(b), v = V[b.id] || {};
      return `<div><b>${esc(b.label)}</b> <small class="mut">${b.unit === "portions" ? "порций" : "бутылок / шт"}</small>${ss.map((x) => `<div class="row2" style="margin:4px 0;align-items:center"><span style="flex:1">${esc(x.name)}<br><small class="mut">${x.n != null ? "по барам: " + x.n : x.open ? "бар ещё не закрыт" : "продаж нет"}</small></span><input data-s="${b.id}" data-p="${x.pid}" inputmode="decimal" style="width:90px" value="${esc(v[x.pid] ?? "")}" placeholder="${x.n ?? ""}"></div>`).join("") || '<div class="empty">В шаблоне не выбраны позиции</div>'}</div>`; }
    if (b.t === "photos") { const v = V[b.id] || {}; return `<div><b>${esc(b.label)}</b><textarea data-pl="${b.id}" rows="2" placeholder="Ссылки на фото / альбом, по строке">${esc((v.links || []).join("\n"))}</textarea>
      <div data-phbox="${b.id}">${ph(b.id)}</div><label class="btn s" style="margin-top:4px">+ Фото<input type="file" accept="image/*" multiple hidden data-up="${b.id}"></label></div>`; }
    return "";
  }).join("");
  const collect = (g) => { const o = { ...V };
    g.querySelectorAll("[data-f]").forEach((i) => (o[i.dataset.f] = i.value.trim()));
    g.querySelectorAll("[data-g]").forEach((i) => (o[i.dataset.g] = i.value.trim()));
    for (const b of t.blocks.filter((x) => x.t === "list")) o[b.id] = { done: [...g.querySelectorAll(`[data-l="${b.id}"]:checked`)].map((i) => +i.dataset.i), note: g.querySelector(`[data-ln="${b.id}"]`)?.value.trim() || "" };
    for (const b of t.blocks.filter((x) => x.t === "sales")) { const m = {}; g.querySelectorAll(`[data-s="${b.id}"]`).forEach((i) => { if (i.value.trim() !== "") m[i.dataset.p] = num(i.value.replace(",", ".")); }); o[b.id] = m; }
    for (const b of t.blocks.filter((x) => x.t === "photos")) o[b.id] = { links: (g.querySelector(`[data-pl="${b.id}"]`)?.value || "").split("\n").map((x) => x.trim()).filter(Boolean), photos: V[b.id]?.photos || [] };
    return o; };
  const save = async (g) => { const vals = collect(g); Object.assign(V, vals);
    const [row] = await q(T("event_reports").upsert({ event_id: D.ev.id, template_id: tid, vals, updated_at: new Date().toISOString() }, { onConflict: "event_id,template_id" }).select());
    const i = D.er.findIndex((x) => x.template_id === tid); if (i >= 0) D.er[i] = row; else D.er.push(row); return vals; };
  const f = sheet(t.name, html + '<div style="display:flex;gap:8px;margin-top:12px"><button type="button" class="btn w" data-word style="flex:1">📝 Word</button><button type="button" class="btn w" data-pdf style="flex:1">📄 PDF</button></div><p class="note" style="text-align:center">Перед формированием всё сохраняется</p>', async (g) => { await save(g); toast("Сохранено"); return false; });
  f.addEventListener("change", async (e) => { const up = e.target.dataset?.up; if (!up) return;
    for (const file of e.target.files) { try { const data = await shrinkImage(file); const a = await q(T("attachments").insert({ event_id: D.ev.id, data }).select("id").single());
      (V[up] ||= { links: [], photos: [] }).photos = [...(V[up].photos || []), a.id]; thumbs[a.id] = data; } catch {} }
    f.querySelector(`[data-phbox="${up}"]`).innerHTML = ph(up); e.target.value = ""; });
  f.addEventListener("click", (e) => { const rm = e.target.dataset?.rmph; if (!rm) return; const [bid, id] = rm.split(":"); V[bid].photos = V[bid].photos.filter((x) => x !== id); f.querySelector(`[data-phbox="${bid}"]`).innerHTML = ph(bid); });
  f.querySelector("[data-word]").onclick = async (e) => { const b = e.target; b.disabled = true;
    try { const vals = await save(f); await repWord(t, vals, guests); } catch {} finally { b.disabled = false; } };
  f.querySelector("[data-pdf]").onclick = async (e) => { const b = e.target; b.disabled = true; toast("Готовлю PDF…");
    try { const vals = await save(f); await repPdf(t, vals, guests); } catch (er) { reportErr("pdf: " + (er?.message || er), er?.stack); toast("Не удалось сделать PDF"); } finally { b.disabled = false; } };
}
async function repWord(t, V, guests) {
  const D = S.D, W = DOCX, ctx = { ev: D.ev.name, date: fdate(D.ev.date), place: D.ev.location || "", partner: t.partner || "", guests: "" };
  const gb = t.blocks.find((b) => b.t === "guests"); ctx.guests = String((gb && V[gb.id]) || guests || "");
  const ids = t.blocks.filter((b) => b.t === "photos").flatMap((b) => V[b.id]?.photos || []);
  const atts = ids.length ? Object.fromEntries((await q(T("attachments").select("id,data").in("id", ids))).map((a) => [a.id, a.data])) : {};
  const images = [], body = [];
  for (const b of t.blocks) {
    if (b.t === "heading") body.push(W.P(repFill(b.text, ctx), { b: true, sz: 32, after: 200 }));
    else if (b.t === "text") for (const line of repFill(b.text, ctx).split("\n")) { if (/:\s*$/.test(line)) continue; body.push(W.P(line, { after: 60 })); }
    else if (b.t === "field") { if (V[b.id]) body.push(W.P([W.run(b.label + ": ", { b: true }), W.run(V[b.id])])); }
    else if (b.t === "guests") body.push(W.P([W.run(b.label + ": ", { b: true }), W.run(ctx.guests || "—")]));
    else if (b.t === "list") { const v = V[b.id] || {}; body.push(W.P(b.label, { b: true, sz: 26, after: 80 }));
      (b.items || []).forEach((it, i) => body.push(W.P([W.run((v.done || []).includes(i) ? "✓  " : "✗  ", { b: true, color: (v.done || []).includes(i) ? "2E7D32" : "C62828" }), W.run(it)], { after: 40 })));
      if (v.note) body.push(W.P(v.note, { color: "555555" })); }
    else if (b.t === "sales") { const v = V[b.id] || {}, nf = (n) => (n == null ? "—" : Number(n).toLocaleString("ru-RU", { maximumFractionDigits: 1 }));
      const vals = repSales(b).map((x) => [x.name, v[x.pid] ?? x.n]), tot = vals.reduce((s, r) => s + (num(r[1]) || 0), 0), rows = vals.map((r) => [r[0], nf(r[1])]);
      body.push(W.P(b.label, { b: true, sz: 26, after: 80 }), W.table(["Позиция", b.unit === "portions" ? "Порций" : "Продано, бут./шт."], [...rows, ...(rows.length > 1 ? [[{ v: "Итого", b: true }, { v: nf(tot), b: true }]] : [])], [6500, 3000])); }
    else if (b.t === "photos") { const v = V[b.id] || {}; if (!(v.links || []).length && !(v.photos || []).length) continue;
      body.push(W.P(b.label, { b: true, sz: 26, after: 80 }));
      for (const l of v.links || []) body.push(W.P(l, { color: "1155CC", after: 40 }));
      for (const id of v.photos || []) { const d = atts[id]; if (!d) continue;
        const bytes = Uint8Array.from(atob(d.split(",")[1]), (c) => c.charCodeAt(0));
        const dim = await new Promise((ok) => { const i = new Image(); i.onload = () => ok({ w: i.width, h: i.height }); i.onerror = () => ok({ w: 4, h: 3 }); i.src = d; });
        images.push({ bytes, ...dim }); body.push(W.image(images.length - 1, images[images.length - 1])); } }
  }
  body.push(W.P(`Сформировано ${new Date().toLocaleDateString("ru-RU")} · Event Planner`, { color: "999999", sz: 16 }));
  const blob = DOCX.build(body.join(""), images), name = fileName(`${t.name} ${D.ev.name} ${D.ev.date || ""}`) + ".docx";
  if (tg?.initData && (await sendFileToBot(blob, name, `📄 ${t.name}: ${D.ev.name}`))) { haptic("success"); return toast("Отчёт отправлен вам в бот"); }
  saveBlob(blob, name); toast("Отчёт скачан");
}
/* ----- план/факт и точка безубыточности ----- */
function planBox() {
  const D = S.D, xs = D.expenses;
  if (!xs.some((x) => x.plan != null)) return `<div class="box"><h2>План и факт</h2><p class="note">План ещё не зафиксирован. Когда смета согласована — зафиксируйте её: дальше по каждой статье будет видно перерасход или экономию.</p><button class="btn w" data-a="fixPlan" data-id="new">Зафиксировать текущую смету как план</button></div>`;
  const rows = S.P.cats.map((c) => { const ys = xs.filter((x) => x.category_id === c.id); return { n: c.name, p: ys.reduce((s, x) => s + (planOf(x) ?? 0), 0), f: ys.reduce((s, x) => s + cost(x), 0) }; })
    .filter((r) => r.p || r.f).map((r) => ({ ...r, d: r.f - r.p })).sort((a, b) => b.d - a.d);
  const P = rows.reduce((s, r) => s + r.p, 0), F = rows.reduce((s, r) => s + r.f, 0), d = F - P, nop = xs.filter((x) => x.plan == null && cost(x) > 0);
  const dd = (v) => (Math.abs(v) < 0.5 ? '<span class="mut">0</span>' : `<b class="${v > 0 ? "rest" : "okc"}">${v > 0 ? "+" : "−"}${fmt(Math.abs(v))}</b>`);
  return `<div class="box"><div class="bh"><h2>План и факт</h2><button class="lnk" data-a="fixPlan" data-id="all">Обновить план</button></div>
  <div class="kpis"><div class="kpi"><b>${fmt(P)}</b><span>План</span></div><div class="kpi"><b>${fmt(F)}</b><span>Факт</span></div><div class="kpi"><b style="color:${d > 0.5 ? "var(--warn)" : "var(--ok)"}">${d > 0.5 ? "+" : d < -0.5 ? "−" : ""}${fmt(Math.abs(d))}</b><span>${d > 0.5 ? "Перерасход" : d < -0.5 ? "Экономия" : "Точно по плану"}</span></div></div>
  <table><thead><tr><th>Категория</th><th class="n">План</th><th class="n">Факт</th><th class="n">Разница</th></tr></thead><tbody>${rows.map((r) => `<tr><td>${esc(r.n)}</td><td class="n">${fmt(r.p)}</td><td class="n">${fmt(r.f)}</td><td class="n">${dd(r.d)}</td></tr>`).join("")}</tbody></table>
  ${nop.length ? `<p class="note">Вне плана: ${nop.length} ${nop.length === 1 ? "строка" : "строк"} на ${fmt(nop.reduce((s, x) => s + cost(x), 0))} — добавлены после фиксации плана.</p>` : ""}</div>`;
}
async function aFixPlan(mode) {
  if (mode === "all") return sheet("Обновить план", '<p>Текущие суммы всех строк станут новым планом. Прежний план по строкам будет перезаписан.</p>', async () => { const n = await rpc("smeta_fix_plan", { p_event: S.D.ev.id, p_overwrite: true }); toast(`План обновлён: ${n} строк`); }, { saveText: "Обновить" });
  const n = await rpc("smeta_fix_plan", { p_event: S.D.ev.id, p_overwrite: false }); haptic("success"); toast(`План зафиксирован: ${n} строк`); await reload();
}
async function loadBE() {
  const D = S.D; if (D._beL) return; D._beL = true;
  try { const [log, types] = await Promise.all([rpc("door_log", { p_event: D.ev.id, p_limit: 1 }).catch(() => null), q(T("entry_types").select("name,price,active").eq("event_id", D.ev.id)).catch(() => [])]);
    D._be = { people: num(log?.people), money: num(log?.cash) + num(log?.card), types: types || [] }; }
  catch { D._be = { people: 0, money: 0, types: [] }; }
  if (S.view === "event" && !ov.classList.contains("on")) render();
}
function beBox() {
  const D = S.D, c = calc(); if (!D._be) { loadBE(); return ""; }
  const door = D.income.filter((x) => x.kind === "entrance").reduce((s, x) => s + incVal(x), 0), need = c.C - (c.I - door);
  const paidT = D._be.types.filter((t) => num(t.price) > 0 && t.active !== false), real = D._be.people > 0 && D._be.money > 0;
  const avg = real ? D._be.money / D._be.people : paidT.length ? paidT.reduce((s, t) => s + num(t.price), 0) / paidT.length : 0;
  let body;
  if (need <= 0.5) body = `<p>✅ Расходы уже покрыты доходами без входа (партнёры, бары, мерч). Каждый гость — в плюс.</p>`;
  else if (!avg) body = `<p>Нужно получить со входа <b>${fmt(need)}</b>. Укажите цены во вкладке «Вход» — посчитаю, сколько это гостей.</p>`;
  else { const g = Math.ceil(need / avg), have = D._be.people, pct = Math.min(100, Math.round((have / g) * 100));
    body = `<p>Чтобы выйти в ноль, вход должен принести <b>${fmt(need)}</b> — это примерно <b>${g} гостей</b> по ${fmt(avg)} <small class="mut">(${real ? "средний чек входа сейчас" : "средняя цена билетов"})</small>.</p>
    <div style="height:10px;border-radius:6px;background:var(--bg2,#eee);overflow:hidden;margin:6px 0"><div style="height:100%;width:${pct}%;background:${pct >= 100 ? "var(--ok,#2e7d32)" : "#e0a800"}"></div></div>
    <p class="note" style="margin:0">Пришло: ${have} из ${g}${have >= g ? " — точка пройдена 🎉" : ` · ещё ${g - have}`}</p>`; }
  return `<div class="box"><h2>Точка безубыточности</h2>${body}<p class="note">Считается от расходов по смете и уже внесённых доходов. Выручка баров учитывается, когда внесена в «Доходы».</p></div>`;
}
/* ----- живая панель организатора: гости, деньги входа, темп по 15 минут, бары ----- */
async function loadLive(force) {
  const D = S.D; if (!D || (D._lvL && !force)) return; D._lvL = true;
  try { D.lv = await rpc("event_live", { p_event: D.ev.id }); D.lvAt = Date.now(); } catch { D.lv ||= null; }
  if (S.view === "event" && S.tab === "live" && !ov.classList.contains("on")) render();
}
function livePoll() {
  if (S.liveT) return;
  S.liveT = setInterval(() => { if (S.view !== "event" || S.tab !== "live" || !S.D) { clearInterval(S.liveT); S.liveT = null; return; } if (!document.hidden && !ov.classList.contains("on")) loadLive(true); }, 20000);
}
function eLive() {
  const D = S.D, L = D.lv, c = calc(); livePoll();
  if (!L) { loadLive(); return '<div class="box"><div class="empty">Загружаю…</div></div>'; }
  const money = num(L.cash) + num(L.card), d15 = num(L.last15) - num(L.prev15);
  const pace = (L.pace || []); let i0 = pace.findIndex((x) => x.n || x.r); i0 = i0 < 0 ? Math.max(0, pace.length - 8) : Math.max(0, i0 - 1);
  const pc = pace.slice(Math.max(i0, pace.length - 24)), mx = Math.max(1, ...pc.map((x) => Math.max(num(x.n), num(x.r))));
  const now15 = pc.length ? pc[pc.length - 1] : null;
  const chart = pc.length ? `<div style="display:flex;align-items:flex-end;gap:3px;height:120px;margin:8px 0 2px">${pc.map((x) => `<div style="flex:1;display:flex;flex-direction:column;justify-content:flex-end;align-items:center;height:100%;position:relative" title="${esc(x.t)}: гостей ${x.n}, фри-дринков ${x.r}">
      ${x.n ? `<small style="font-size:10px;line-height:1">${x.n}</small>` : ""}<div style="width:100%;height:${(num(x.n) / mx) * 100}%;min-height:${x.n ? 3 : 0}px;background:var(--acc,#6c4cf5);border-radius:3px 3px 0 0;opacity:${x === now15 ? 0.55 : 1}"></div>
      <div style="position:absolute;bottom:0;left:30%;width:40%;height:${(num(x.r) / mx) * 100}%;background:#e0a800;border-radius:2px 2px 0 0"></div></div>`).join("")}</div>
    <div style="display:flex;gap:3px">${pc.map((x, k) => `<small class="mut" style="flex:1;text-align:center;font-size:9px">${k % 4 === 0 ? x.t : ""}</small>`).join("")}</div>
    <p class="note" style="margin:4px 0 0"><span style="color:var(--acc,#6c4cf5)">■</span> гости за 15 мин · <span style="color:#e0a800">■</span> фри-дринки · последний столбик ещё набирается</p>` : '<div class="empty">Проходов пока нет</div>';
  const door = D.income.filter((x) => x.kind === "entrance").reduce((s, x) => s + incVal(x), 0), need = c.C - (c.I - door);
  const avg = L.people > 0 && money > 0 ? money / L.people : 0, g = need > 0.5 && avg ? Math.ceil(need / avg) : 0;
  const be = need <= 0.5 ? '<p class="note okc" style="margin:0">Расходы уже покрыты без входа — каждый гость в плюс.</p>'
    : g ? (() => { const pct = Math.min(100, Math.round((L.people / g) * 100)); return `<div style="height:10px;border-radius:6px;background:var(--bg2,#eee);overflow:hidden;margin:6px 0"><div style="height:100%;width:${pct}%;background:${pct >= 100 ? "var(--ok,#2e7d32)" : "#e0a800"}"></div></div>
      <p class="note" style="margin:0">Точка безубыточности ≈ ${g} гостей по ${fmt(avg)} · ${L.people >= g ? "пройдена 🎉" : `ещё ${g - L.people}${L.last15 > 0 ? ` (≈ ${Math.ceil(((g - L.people) / L.last15) * 15)} мин при текущем темпе)` : ""}`}</p>`; })()
    : '<p class="note" style="margin:0">Точка безубыточности появится после первых платных проходов.</p>';
  const bars = D.bars.map((b) => { const rd = D.reds.filter((r) => r.bar_id === b.id), r15 = rd.filter((r) => Date.now() - new Date(r.created_at) < 15 * 60000).length;
    const inc = D.income.filter((x) => x.kind === "bar" && x.bar_id === b.id).reduce((s, x) => s + incVal(x), 0);
    const top = Object.entries(rd.reduce((m, r) => ((m[r.product_id] = (m[r.product_id] || 0) + 1), m), {})).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([p, n]) => `${esc(prod(p)?.name || "—")} ${n}`).join(" · ");
    return `<div class="it st"><span class="l"><b>${esc(b.name)}</b><small>фри-дринков ${rd.length}${r15 ? ` · за 15 мин ${r15}` : ""}${top ? ` · ${top}` : ""}</small></span><span class="r">${inc ? fmt(inc) : '<small class="mut">касса не сдана</small>'}</span></div>`; }).join("");
  const rq = (D.reqs || []).filter((x) => x.status !== "received").length;
  const alerts = [rq ? `Заявок на склад в работе: ${rq}` : "", L.flags ? `⚠️ Повторных проходов: ${L.flags}` : "", L.voided ? `Отменённых проходов: ${L.voided}` : "", c.R > 0.5 ? `Не оплачено по смете: ${fmt(c.R)}` : ""].filter(Boolean);
  const ago = D.lvAt ? Math.round((Date.now() - D.lvAt) / 1000) : 0;
  return `<div class="bh" style="padding:0 2px 6px"><span>${L.door_on ? '<span class="pill" style="background:#e53935;color:#fff">● вход открыт</span>' : '<span class="pill">вход закрыт</span>'}</span><button class="lnk" data-a="liveRefresh">↻ обновлено ${ago < 5 ? "только что" : ago + " с назад"}</button></div>
  ${kpis([["Гостей", String(L.people)], ["За 15 мин", (L.last15 ? "+" + L.last15 : "0") + (d15 ? ` <small style="font-size:12px;color:${d15 > 0 ? "var(--ok)" : "var(--warn)"}">${d15 > 0 ? "▲" : "▼"}${Math.abs(d15)}</small>` : "")], ["Вход", fmt(money)], ["Фри-дринки", `${D.reds.length}${L.reds_last15 ? ` <small style="font-size:12px">+${L.reds_last15}</small>` : ""}`]])}
  <div class="box"><h2>Темп входа</h2>${chart}</div>
  <div class="box"><h2>Деньги входа</h2><div class="it st"><span class="l">Наличные</span><span class="r">${fmt(L.cash)}</span></div><div class="it st"><span class="l">Карта / перевод</span><span class="r">${fmt(L.card)}</span></div>
    ${avg ? `<div class="it st"><span class="l">Средний чек входа</span><span class="r">${fmt(avg)}</span></div>` : ""}${be}</div>
  ${L.by_type?.length ? `<div class="box"><h2>По типам входа</h2>${L.by_type.map((x) => `<div class="it st"><span class="l">${esc(x.type || "—")}<small>${x.people} чел.</small></span><span class="r">${fmt(x.money)}</span></div>`).join("")}</div>` : ""}
  ${D.bars.length ? `<div class="box"><h2>Бары</h2>${bars}<p class="note">Выручка бара появляется, когда бармен сдаёт кассу. Фри-дринки и заявки — в реальном времени.</p></div>` : ""}
  ${alerts.length ? `<div class="box"><h2>Обратить внимание</h2>${alerts.map((a) => `<div class="it st"><span class="l">${a}</span></div>`).join("")}</div>` : ""}
  <p class="note" style="text-align:center">Обновляется сама каждые 20 секунд, пока открыта эта вкладка.</p>`;
}
async function aLiveRefresh() { await loadLive(true); haptic("success"); }
/* ----- расчёт между партнёрами: у кого деньги → минимальный список переводов ----- */
async function loadSettle() {
  const D = S.D; if (D._stL) return; D._stL = true;
  try { const r = await q(T("event_settle").select("*").eq("event_id", D.ev.id)); D.st = r[0] || { held: {}, done: [] }; } catch { D.st = { held: {}, done: [] }; }
  if (S.view === "event" && !ov.classList.contains("on")) render();
}
function settleCalc() {
  const D = S.D, c = calc(), sh = Object.fromEntries(D.shares.map((s) => [s.wallet_id, num(s.pct)])), held = D.st.held || {}, ppl = [];
  for (const w of S.P.wallets) { const own = w.kind === "person" ? c.spentW[w.id] || 0 : 0, should = own + (c.profit * (sh[w.id] || 0)) / 100, h = num(held[w.id]);
    if (Math.abs(should) > 0.5 || h || w.kind === "person") ppl.push({ k: "w:" + w.id, n: w.name, should, held: h, cash: w.kind !== "person" }); }
  for (const [u, r] of Object.entries(c.adv)) if (Math.abs(r.hand) > 0.5) ppl.push({ k: "a:" + u, n: "Подотчёт · " + nm(u), should: 0, held: r.hand, auto: true });
  const g = ppl.map((p) => ({ ...p, net: p.held - p.should }));
  const give = g.filter((p) => p.net > 0.5).sort((a, b) => b.net - a.net), get = g.filter((p) => p.net < -0.5).sort((a, b) => a.net - b.net);
  const gv = give.map((p) => p.net), gt = get.map((p) => -p.net), tr = []; let i = 0, j = 0;
  while (i < give.length && j < get.length) { const a = Math.min(gv[i], gt[j]); if (a > 0.5) tr.push({ from: give[i], to: get[j], a: Math.round(a) }); gv[i] -= a; gt[j] -= a; if (gv[i] <= 0.5) i++; if (gt[j] <= 0.5) j++; }
  return { ppl, tr, heldSum: ppl.reduce((s, p) => s + p.held, 0), shouldSum: ppl.reduce((s, p) => s + p.should, 0), R: c.R };
}
const trKey = (t) => `${t.from.k}>${t.to.k}:${t.a}`;
function settleBox() {
  const D = S.D; if (!D.st) { loadSettle(); return ""; }
  const x = settleCalc(), done = new Set(D.st.done || []), diff = x.heldSum - x.shouldSum;
  if (!Object.values(D.st.held || {}).some((v) => num(v))) return `<div class="box"><div class="bh"><h2>Кто кому переводит</h2></div>
    <p class="note">Укажите, у кого сейчас деньги мероприятия (наличные из кассы и баров, переводы на карту). Посчитаю, кто кому сколько должен перевести, чтобы каждый получил своё.</p>
    <button class="btn w" data-a="settleHeld">💸 Указать, у кого деньги</button></div>`;
  const left = x.tr.filter((t) => !done.has(trKey(t))).length;
  return `<div class="box"><div class="bh"><h2>Кто кому переводит${x.tr.length ? ` · ${left ? "осталось " + left : "всё переведено ✅"}` : ""}</h2><button class="lnk" data-a="settleHeld">У кого деньги</button></div>
  ${x.tr.map((t) => { const k = trKey(t), ok = done.has(k);
    return `<div class="it" data-a="settleDone" data-id="${esc(k)}"><span class="l"><b>${esc(t.from.n)} → ${esc(t.to.n)}</b><small>${ok ? '<span class="okc">✓ переведено</span>' : "нажмите, когда переведёте"}</small></span><span class="r" style="${ok ? "text-decoration:line-through;opacity:.6" : ""}">${fmt(t.a)}</span></div>`; }).join("") || '<div class="empty">Переводы не нужны — у каждого уже его сумма.</div>'}
  <div class="it st"><span class="l">На руках всего</span><span class="r">${fmt(x.heldSum)}</span></div><div class="it st"><span class="l">Нужно раздать (вложения + доли)</span><span class="r">${fmt(x.shouldSum)}</span></div>
  ${Math.abs(diff) > 0.5 ? `<p class="note rest">${diff > 0 ? `Лишние ${fmt(diff)} никому не распределены — проверьте суммы на руках${x.R > 0.5 ? " или это деньги на неоплаченные строки сметы" : ""}.` : `Не хватает ${fmt(-diff)} — у кого-то ещё есть деньги мероприятия, или не все доходы внесены.`}</p>` : '<p class="note okc">Сумма на руках сходится с тем, что нужно раздать.</p>'}
  ${x.R > 0.5 ? `<p class="note">По смете ещё не оплачено ${fmt(x.R)} — лучше закрыть до расчёта.</p>` : ""}</div>`;
}
function aSettleHeld() {
  const D = S.D, x = settleCalc(), held = D.st.held || {};
  sheet("У кого сейчас деньги", `<p class="note">Сколько денег мероприятия сейчас у каждого — наличные и на карте. Деньги в кассах («Вход», «Доход» и т.п.) укажите на кассе или у того, кто их забрал.</p>
    ${S.P.wallets.map((w) => { const p = x.ppl.find((y) => y.k === "w:" + w.id); return `<label>${esc(w.name)} <small class="mut">${w.kind === "person" ? "должен получить " + fmt(p?.should || 0) : "касса"}</small><input data-w="${w.id}" inputmode="decimal" value="${held[w.id] ? esc(fmtN(held[w.id])) : ""}" placeholder="0"></label>`; }).join("")}
    ${x.ppl.filter((p) => p.auto).map((p) => `<div class="it st"><span class="l">${esc(p.n)}<small>не потрачено из выданного — считается автоматически</small></span><span class="r">${fmt(p.held)}</span></div>`).join("")}`,
    async (f) => { const h = {}; f.querySelectorAll("[data-w]").forEach((i) => { const v = num(i.value); if (v) h[i.dataset.w] = v; });
      const [row] = await q(T("event_settle").upsert({ event_id: D.ev.id, held: h, done: D.st.done || [], updated_at: new Date().toISOString() }, { onConflict: "event_id" }).select()); D.st = row; },
    { saveText: "Посчитать переводы" });
}
async function aSettleDone(k) {
  const D = S.D, s = new Set(D.st.done || []); s.has(k) ? s.delete(k) : s.add(k);
  try { const [row] = await q(T("event_settle").upsert({ event_id: D.ev.id, held: D.st.held || {}, done: [...s], updated_at: new Date().toISOString() }, { onConflict: "event_id" }).select()); D.st = row; haptic("success"); } catch {}
  render();
}
/* ----- команда мероприятия, история, настройки ----- */
function eTeam() {
  const P = S.P, D = S.D, E = D.ev.id, main = P.staff.filter((x) => !x.event_id), here = P.staff.filter((x) => x.event_id === E);
  const repOf = new Map(here.filter((x) => x.replaces).map((x) => [x.replaces, x])), added = here.filter((x) => !x.replaces);
  const ms = P.members.filter((m) => !m.derived && (m.event_id === E || !m.event_id));
  return `${vDeals(E, null)}<div class="box"><h2>Основной штат</h2>${main.map((st) => { const r = repOf.get(st.id);
    return r ? `<div class="it" data-a="editStaff" data-id="${r.id}"><span class="l"><b>${esc(personOf(r.person_id)?.name || "?")}</b> <span class="pill w">замена</span><small>вместо ${esc(personOf(st.person_id)?.name || "?")} · ${r.roles.map((x) => ROLES[x] || x).join(" + ") || "без доступа"}</small></span><span class="r">›</span></div>`
      : `<div class="it"><span class="l" data-a="editStaff" data-id="${st.id}" style="flex:1"><b>${esc(personOf(st.person_id)?.name || "?")}</b>${personOf(st.person_id) && !personOf(st.person_id).user_id ? ' <span class="pill w">ждёт аккаунт</span>' : ""}<small>${st.roles.map((x) => ROLES[x] || x).join(" + ") || "без доступа"}</small></span><span class="r"><button type="button" class="btn s" data-a="replaceStaff" data-id="${st.id}">Заменить</button></span></div>`; }).join("") || '<div class="empty">Штат проекта пуст — заполните вкладку «Штат» в проекте</div>'}</div>
  ${added.length ? `<div class="box"><h2>Добавлены на это мероприятие</h2>${added.map((x) => staffLine(x)).join("")}</div>` : ""}
  <button class="btn p w" data-a="addStaff" data-id="${E}">+ Добавить участника на мероприятие</button>
  ${ms.length ? `<div class="box" style="margin-top:12px"><h2>Приглашены ссылкой, вне базы</h2>${memberGroups(ms).map(memberLine).join("")}</div>` : ""}
  <button class="btn w" data-a="invite" data-id="${E}" style="margin-top:8px">Пригласить вручную (без базы)</button>
  <p class="note" style="padding:8px 4px">«Заменить» подставляет другого человека только на это мероприятие. Основной штат меняется во вкладке «Штат» проекта.</p>`;
}
const TBL = { requests: "Заявка", event_prices: "Цена", expenses: "Расход", payments: "Оплата", income: "Доход", advances: "Подотчёт", stock_moves: "Склад", drink_passes: "Пасс", promos: "Акция", members: "Команда", bars: "Бар", shares: "Доли" };
const OP = { INSERT: "добавлено", UPDATE: "изменено", DELETE: "удалено" };
function logText(l) {
  const n = l.new || {}, o = l.old || {}, x = l.op === "DELETE" ? o : n; let d = "";
  if (l.tbl === "expenses") { d = `«${x.title}» ${fmt(num(x.price) * num(x.qty))}`;
    if (l.op === "UPDATE") { const ch = []; if (num(o.price) !== num(n.price)) ch.push(`цена ${fmtN(o.price)} → ${fmtN(n.price)}`); if (num(o.qty) !== num(n.qty)) ch.push(`кол-во ${o.qty} → ${n.qty}`); if (o.title !== n.title) ch.push(`было «${o.title}»`); if (o.category_id !== n.category_id) ch.push(`категория → ${catName(n.category_id)}`); if (ch.length) d = `«${n.title}»: ${ch.join(", ")}`; } }
  else if (l.tbl === "payments") d = `${fmt(x.amount)} · ${x.wallet_id ? walletName(x.wallet_id) : "подотчёт " + nm(x.advance_user_id)} · ${S.D.expenses.find((e) => e.id === x.expense_id)?.title || ""}`;
  else if (l.tbl === "income") d = `«${x.title}» ${fmt(incVal(x))}${l.op === "UPDATE" ? ` (было ${fmt(incVal(o))})` : ""}`;
  else if (l.tbl === "advances") d = `${x.direction === "back" ? "возврат" : "аванс"} ${fmt(x.amount)} · ${nm(x.user_id)}${l.op === "UPDATE" && n.confirmed_by ? " — подтверждено" : ""}`;
  else if (l.tbl === "stock_moves") { const p = prod(x.product_id); d = `${(MOVE[x.kind] || x.kind).toLowerCase()} · ${pShort(p)} · ${x.bottles != null && x.kind !== "free" ? fq(x.bottles) + " " + unitWord(p) : isPour(p) ? fq(x.qty) + " мл" : fq(x.qty) + " шт"}${x.reason ? " · " + x.reason : ""}`; }
  else if (l.tbl === "requests") d = `«${x.title}»${l.op === "DELETE" ? " · позиций " + (x._lines || []).length : ""}`;
  else if (l.tbl === "event_prices") d = `${pShort(prod(x.product_id))} · ${fmt(x.price)}`;
  else if (l.tbl === "members") d = `${nm(x.user_id)} · ${ROLES[x.role] || ""}`;
  else d = x.name || x.holder_name || "";
  return `${TBL[l.tbl] || l.tbl} ${OP[l.op]}: ${d}`;
}
const RESTORABLE = new Set(["expenses", "income", "stock_moves", "promos", "drink_passes", "advances", "payments", "requests", "event_prices"]);
const logKey = (l, r) => (l.tbl === "event_prices" ? (r?.event_id || "") + ":" + (r?.product_id || "") : r?.id);
function eLog() {
  const log = S.D.log, pm = perms();
  const back = (l) => l.op === "DELETE" && RESTORABLE.has(l.tbl) && !(l.tbl === "stock_moves" && l.old?.kind === "open_left");
  const done = (l) => log.some((x) => x.op === "INSERT" && x.tbl === l.tbl && x.id > l.id && logKey(x, x.new) === logKey(l, l.old));
  return `<div class="box">${log.map((l) => { const b = pm.full && back(l), d = b && done(l);
    return `<div class="it st"><span class="l">${esc(logText(l))}<small>${esc(nm(l.user_id))} · ${ftime(l.created_at)}${d ? " · возвращено" : ""}</small></span>${b && !d ? `<span class="r"><button class="btn s" data-a="restore" data-id="${l.id}">↩ Вернуть</button></span>` : ""}</div>`; }).join("") || '<div class="empty">Изменений пока нет</div>'}</div>`;
}
async function aRestore(id) {
  try { await rpc("restore_deleted", { p_log: Number(id) }); haptic("success"); toast("Возвращено"); } catch { return; }
  reload();
}
function aEditEvent() {
  const e = S.D.ev;
  sheet("Мероприятие", `<label>Название *<input name="n" required value="${esc(e.name)}"></label><label>Дата *<input name="d" type="date" value="${esc(e.date || "")}"></label>
  <label>Время<input name="tm" value="${esc(e.start_time || "")}" placeholder="Например, 22:00 – 06:00"></label><label>Локация<input name="loc" value="${esc(e.location || "")}"></label><label>Ссылка на локацию (2ГИС)<input name="lu" inputmode="url" value="${esc(e.location_url || "")}" placeholder="https://2gis.kz/…"></label>
  <label class="chk"><input type="checkbox" name="c"${e.status === "closed" ? " checked" : ""}> Закрыто</label>`,
    async (f) => q(T("events").update({ name: fv(f, "n") || e.name, date: fv(f, "d") || null, start_time: fv(f, "tm") || null, location: fv(f, "loc") || null, location_url: fv(f, "lu") || null, status: f.elements.c.checked ? "closed" : "open" }).eq("id", e.id)),
    { del: S.P.full ? async () => { await q(T("events").delete().eq("id", e.id)); S.view = "project"; } : null });
}

/* ============================ отрисовка и события ============================ */
function render() {
  const a = document.activeElement, aid = a?.id, sel = aid && a.selectionStart;
  const tsc = app.dataset.v === S.view ? [...app.querySelectorAll(".tabs,.subtabs")].map((n) => n.scrollLeft) : [];
  app.innerHTML = S.view === "home" ? vHome() : S.view === "project" ? vProject() : S.view === "event" ? vEvent() : S.view === "catalog" ? vCatalog() : S.view === "people" ? vPeople() : S.view === "pros" ? vPros() : S.view === "warehouse" ? vWarehouse() : S.view === "compare" ? vCompare() : "";
  app.dataset.v = S.view; if (tsc.length) app.querySelectorAll(".tabs,.subtabs").forEach((n, i) => { if (tsc[i]) n.scrollLeft = tsc[i]; });
  if (aid) { const e = document.getElementById(aid); if (e) { e.focus(); try { e.setSelectionRange(sel, sel); } catch {} } }
  syncBack();
}
const A = {
  project: (id) => openProject(id), event: (id) => { S.tab = null; openEvent(id); }, pass: (id) => openPass(id),
  ptab: (id) => { S.ptab = id; render(); }, tab: (id) => { S.tab = id; render(); }, grp: (g) => { const G = (S.grps || []).find((x) => x[0] === g); if (!G) return; const k = S.subOf?.[g]; S.tab = G[2].some((x) => x[0] === k) ? k : G[2][0][0]; render(); }, salaryNew: aSalaryNew, bar: (id) => { S.barId = id; render(); },
  newProject: aNewProject, newEvent: aNewEvent, invite: (id) => aInvite(id), showInvite, editMember: aEditMember, people: () => openPeople(), pros: () => openPros(), pkind: (id) => { S.pkind = id; S.pact = ""; render(); }, pact: (id) => { S.pact = id; render(); }, editPro: aEditPro, viewPro: aViewPro, bkIn: aBkIn, bkOut: aBkOut, offer: aOffer, applyPro: aApplyPro, pickPro: aPickPro, offerNew: (id) => aOfferNew(id), openApps: aOpenApps, gtab: (id) => { S.gtab = id; render(); }, editPerson: aEditPerson, addStaff: (id) => aAddStaff(id || null), editStaff: aEditStaff, replaceStaff: (id) => aAddStaff(S.eid, id),
  editCat: aEditCat, editWallet: aEditWallet, editProduct: aEditProduct, newBatch: aNewBatch, batch: aBatch,
  addExp: (id) => aExp(null, id), editExp: (id) => aExp(id), pay: aPay, addInc: (id) => aInc(null, id), editInc: (id) => aInc(id),
  barIn: aBarIn, barFree: aBarFree, barCount: (id) => aBarCount(id), editBar: aEditBar, delMove: aDelMove, supToSmeta: aSupToSmeta,
  catalog: (id) => openCatalog(id), ctab: (id) => { S.ctab = id; render(); }, editSup: aEditSup, priceUp: async () => { if (!S.cat) await loadCatalog(); aPriceUpload(); }, warehouse: openWarehouse, whIn: aWhIn, whOpen: aWhOpen, whBottle: aWhBottle,
  whDel: (id) => sheet("Удалить запись прихода?", "<p>Остаток склада пересчитается.</p>", async () => q(T("warehouse_moves").delete().eq("id", id)), { saveText: "Удалить" }), editPass: aEditPass, editPromo: aEditPromo, activate: aActivate, scan: aScan,
  undoRed: (id) => sheet("Отменить выдачу?", "<p>Напиток вернётся человеку, запись «бесплатно» уйдёт со склада.</p>", async () => rpc("undo_redemption", { p_id: id }), { saveText: "Отменить выдачу" }),
  payMulti: aPayMulti, xpAll: () => { const pm = perms(), D = S.D, s = (S.xpSel ||= new Set()); const vis = D.expenses.filter((x) => pm.canCat(x.category_id) && cost(x) - paidOf(x.id) > 0.5 && (!S.xpCat || x.category_id === S.xpCat)); const all = vis.every((x) => s.has(x.id)); vis.forEach((x) => (all ? s.delete(x.id) : s.add(x.id))); render(); },
  payBy: aPayBy, adv: aAdv, settle: (u) => { const r = calc().adv[u]; aAdv("out", u, r ? Math.max(0, -r.hand) : 0); }, spend: aSpend, salary: aSalary, delSpend: (id) => sheet("Удалить трату?", "<p>Трата уберётся из сметы и вернётся на ваш баланс.</p>", async () => { await rpc("wallet_spend_del", { p_expense: id }); }, { saveText: "Удалить" }), okAdv: async (id) => { await rpc("confirm_advance", { p_id: id }); haptic("success"); reload(); },
  delAdv: (id) => sheet("Удалить запись?", "<p>Запись подотчёта будет удалена.</p>", async () => q(T("advances").delete().eq("id", id)), { saveText: "Удалить" }),
  shares: aShares, editEvent: aEditEvent,
};
let swX = 0, swY = 0, swEl = null, swDx = 0, swDir = 0;
const swReset = (w) => { const r = w.querySelector(".it"); r.style.transition = ""; r.style.transform = ""; w.removeAttribute("data-d"); w.classList.remove("go"); };
app.addEventListener("touchstart", (e) => { const w = e.target.closest(".sw"); if (!w || e.touches.length !== 1) { swEl = null; return; } swEl = w; swX = e.touches[0].clientX; swY = e.touches[0].clientY; swDx = 0; swDir = 0; }, { passive: true });
app.addEventListener("touchmove", (e) => { if (!swEl) return; const dx = e.touches[0].clientX - swX, dy = e.touches[0].clientY - swY;
  if (!swDir) { if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return; swDir = Math.abs(dx) > Math.abs(dy) * 1.4 ? 1 : -1; } if (swDir !== 1) return;
  swDx = swEl.dataset.st === "u" ? dx : Math.max(0, dx); const t = Math.max(-170, Math.min(170, swDx));
  const r = swEl.querySelector(".it"); r.style.transition = "none"; r.style.transform = `translateX(${t}px)`; swEl.dataset.d = t < 0 ? "l" : t > 0 ? "r" : ""; swEl.classList.toggle("go", Math.abs(t) >= 90); }, { passive: true });
app.addEventListener("touchend", () => { if (!swEl) return; const w = swEl; swEl = null; if (swDir !== 1) return; S.swipedAt = Date.now();
  const id = w.dataset.sw, paid = w.dataset.st === "p", r = w.querySelector(".it"), commit = Math.abs(swDx) >= 90;
  if (!commit) return swReset(w);
  if (w.dataset.st === "d") { swReset(w); return void swDelK(w.dataset.k, id); }
  if (swDx < 0) { r.style.transition = "transform .15s"; r.style.transform = "translateX(-110%)"; return void setTimeout(() => swPay(id), 120); }
  if (paid) { r.style.transition = "transform .15s"; r.style.transform = "translateX(110%)"; return void setTimeout(() => swUnpay(id), 120); }
  swReset(w); swDel(id); });
app.addEventListener("click", (e) => { if (Date.now() - (S.swipedAt || 0) < 400) return;
  if (e.target.closest("[data-stay]")) return; const t = e.target.closest("[data-a]"); if (!t) return; const f = A[t.dataset.a]; if (f) Promise.resolve().then(() => f(t.dataset.id)).catch(() => {}); });
app.addEventListener("input", (e) => { if (e.target.id === "q") { S.q = e.target.value; render(); } if (e.target.id === "cq") { S.cq = e.target.value; render(); } if (e.target.id === "pq") { S.pq = e.target.value; render(); } });

/* ============================ старт ============================ */
(async () => {
  let sp;
  try { sp = await login(); } catch (e) { app.innerHTML = `<div class="box"><div class="empty">Нет связи с сервером. Попробуйте ещё раз.</div></div>`; return; }
  if (sp === null) return;
  try {
    if (sp.startsWith("inv_")) { const pid = await rpc("redeem_invite", { p_code: sp.slice(4) }); haptic("success"); toast("Вы в команде!"); return openProject(pid); }
    if (sp.startsWith("of_")) { await openPros(); return aOffer(sp.slice(3)); }
    if (sp.startsWith("bk_")) { await openPros(); return aBkIn(sp.slice(3)); }
    if (sp.startsWith("tk_")) { const id = await rpc("invite_claim", { p_code: sp.slice(3) }); haptic("success"); await openHome(); return openInviteSheet(id); }
    if (sp.startsWith("wel_")) { const id = await rpc("claim_welcome", { p_code: sp.slice(4) }); haptic("success"); return openPass(id); }
    if (sp.startsWith("pass_")) { const id = await rpc("claim_pass", { p_code: sp.slice(5) }); return openPass(id); }
  } catch {}
  await openHome();
  if (S.home.projects.length === 1 && !S.home.passes.length) openProject(S.home.projects[0].id);
})();

/* ============================ закупка по прошлым ивентам ============================ */
// расход позиции на мероприятии = пришло − осталось (возврат + на склад + открытые): продано + бесплатно + потери
function consumption(moves) {
  const by = {};
  for (const m of moves) {
    const r = by[m.product_id] || (by[m.product_id] = 0);
    if (m.kind === "in") by[m.product_id] = r + num(m.qty);
    else if (["return", "to_stock", "open_left"].includes(m.kind)) by[m.product_id] = r - num(m.qty);
  }
  return by;
}
function ePlan() {
  const D = S.D, P = S.P, pl = S.plan?.eid === D.ev.id ? S.plan : null;
  const others = P.events.filter((e) => e.id !== D.ev.id);
  const sel = pl ? pl.refs : others.slice(0, 3).map((e) => e.id);
  let h = `<div class="box"><h2>По каким ивентам считать</h2><p class="note">Берём, сколько реально ушло (продано + бесплатно + потери) на выбранных ивентах, усредняем, вычитаем то, что уже лежит на моём складе.</p>
  <div class="chips" style="margin:8px 0">${others.map((e) => `<label class="chip"><input type="checkbox" name="pref" value="${e.id}"${sel.includes(e.id) ? " checked" : ""}> ${esc(e.name)}</label>`).join("") || '<span class="note">Других мероприятий в проекте пока нет.</span>'}</div>
  <label>Ожидаем гостей относительно этих ивентов, %<input id="pk" inputmode="decimal" value="${pl ? pl.k : 100}" style="background:var(--bg2)"></label>
  <button class="btn p w" data-a="planCalc" style="margin:10px 0">Рассчитать закупку</button></div>`;
  if (!pl) return h;
  if (!pl.rows.length) return h + '<div class="box"><div class="empty">На выбранных мероприятиях нет данных склада баров — нечего усреднять.</div></div>';
  const groups = {};
  for (const r of pl.rows) (groups[r.sup || ""] ||= []).push(r);
  const tot = pl.rows.reduce((s, r) => s + r.cost, 0);
  h += kpis([["Закупка на сумму", fmt(tot)], ["Позиций", pl.rows.filter((r) => r.units > 0).length]]);
  for (const [sid, rows] of Object.entries(groups)) {
    const need = rows.filter((r) => r.units > 0), sum = need.reduce((s, r) => s + r.cost, 0);
    h += `<div class="box"><div class="bh"><h2>${esc(sid ? supName(sid) : "Без поставщика")}</h2><b>${fmt(sum)}</b></div>
    <table><thead><tr><th>Позиция</th><th class="n">Нужно</th><th class="n">На складе</th><th class="n">Купить</th></tr></thead><tbody>
    ${rows.map((r) => `<tr><td>${esc(pShort(r.p))}</td><td class="n">${fq(r.planU)}</td><td class="n">${fq(r.stockU)}</td><td class="n"><b>${r.units ? fq(r.units) + " " + unitWord(r.p) : "—"}</b>${r.units ? `<br><small class="mut">${fmt(r.cost)}</small>` : ""}</td></tr>`).join("")}</tbody></table>
    ${need.length && sid ? `<div class="row2"><button class="btn s p" data-a="planSend" data-id="${sid}">Отправить заявку в Telegram</button></div>` : ""}</div>`;
  }
  return h + '<p class="note" style="padding:0 4px">«Нужно» и «На складе» — в бутылках/кегах/штуках, открытые бутылки на складе учтены по объёму. Округляем вверх до целой единицы.</p>';
}
async function aPlanCalc() {
  const D = S.D, refs = [...app.querySelectorAll("[name=pref]:checked")].map((i) => i.value), k = num(app.querySelector("#pk")?.value) || 100;
  if (!refs.length) return toast("Выберите хотя бы одно мероприятие");
  const [moves, st] = await Promise.all([q(T("stock_moves").select("event_id,product_id,kind,qty").in("event_id", refs)), rpc("warehouse_stock", { p_wh: await rpc("event_warehouse", { p_event: D.ev.id }) })]);
  const per = refs.map((id) => consumption(moves.filter((m) => m.event_id === id)));
  const ids = [...new Set(per.flatMap((x) => Object.keys(x)))];
  const rows = ids.map((pid) => {
    const p = prod(pid); if (!p || p.group_name === "Коктейль") return null;
    const avg = per.reduce((s, x) => s + Math.max(0, x[pid] || 0), 0) / refs.length, plan = (avg * k) / 100;
    const unit = isPour(p) ? num(p.bottle_ml) : 1;
    const stockQty = (st.full.find((r) => r.product_id === pid)?.bottles || 0) * unit + st.open.filter((o) => o.product_id === pid && o.status === "stock").reduce((s, o) => s + num(o.ml), 0);
    const units = Math.max(0, Math.ceil((plan - stockQty) / unit - 0.001));
    return { p, sup: p.supplier_id, planU: plan / unit, stockU: stockQty / unit, units, cost: units * num(p.bottle_cost) };
  }).filter(Boolean).sort((a, b) => b.cost - a.cost);
  S.plan = { eid: D.ev.id, refs, k, rows }; render();
}
function aPlanSend(sid) {
  const rows = S.plan.rows.filter((r) => r.sup === sid && r.units > 0);
  const text = `Заявка на «${S.D.ev.name}»${S.D.ev.date ? " (" + fdate(S.D.ev.date) + ")" : ""}:\n` + rows.map((r) => `• ${pShort(r.p)} — ${fq(r.units)} ${unitWord(r.p)}`).join("\n");
  const u = `https://t.me/share/url?url=${encodeURIComponent(" ")}&text=${encodeURIComponent(text)}`;
  if (tg?.openTelegramLink) tg.openTelegramLink(u); else copy(text);
}

/* ============================ сравнение мероприятий ============================ */
async function openCompare() {
  stopLive(); S.view = "compare";
  if (!S.cmpAll) S.cmpAll = await q(T("events").select("id,name,date,project_id,projects(name)").order("date", { ascending: false, nullsFirst: false }));
  if (!S.cmp) { const base = S.eid ? S.cmpAll.find((e) => e.id === S.eid) : null;
    S.cmp = { projects: base ? [base.project_id] : [], year: "all", ids: S.cmpAll.filter((e) => !base || e.project_id === base.project_id).slice(0, 4).map((e) => e.id) }; }
  await loadCompare();
}
async function loadCompare() {
  const ids = S.cmp.ids; S.cmpData = null;
  if (ids.length) {
    if (!S.cat) await loadCatalog();
    const [exps, inc, mv, cats] = await Promise.all([q(T("expenses").select("event_id,category_id,price,qty").in("event_id", ids)), q(T("income").select("*").in("event_id", ids)),
      q(T("stock_moves").select("*").in("event_id", ids)), q(T("categories").select("id,name"))]);
    S.cmpData = { exps, inc, mv, cats };
  }
  render();
}
function vCompare() {
  const C = S.cmp, all = S.cmpAll, projs = [...new Map(all.map((e) => [e.project_id, e.projects?.name || "—"])).entries()];
  const years = [...new Set(all.map((e) => (e.date || "").slice(0, 4)).filter(Boolean))].sort().reverse();
  const pool = all.filter((e) => (!C.projects.length || C.projects.includes(e.project_id)) && (C.year === "all" || (e.date || "").startsWith(C.year)));
  let h = `<div class="head"><h1>Сравнение</h1><div class="sub">Выберите проекты, год и мероприятия</div></div>
  <div class="box" style="padding-bottom:12px"><h2>Проекты</h2><div class="chips"><button class="chip${C.projects.length ? "" : " on"}" data-a="cmpProj" data-id="">Все</button>${projs.map(([id, n]) => `<button class="chip${C.projects.includes(id) ? " on" : ""}" data-a="cmpProj" data-id="${id}">${esc(n)}</button>`).join("")}</div>
  <h2 style="padding-top:12px">Год</h2><div class="chips"><button class="chip${C.year === "all" ? " on" : ""}" data-a="cmpYear" data-id="all">Все годы</button>${years.map((y) => `<button class="chip${C.year === y ? " on" : ""}" data-a="cmpYear" data-id="${y}">${y}</button>`).join("")}</div>
  <h2 style="padding-top:12px">Мероприятия</h2><div class="chips">${pool.map((e) => `<button class="chip${C.ids.includes(e.id) ? " on" : ""}" data-a="cmpEv" data-id="${e.id}">${esc(e.name)}</button>`).join("") || '<span class="note">Нет мероприятий по фильтру</span>'}</div>
  <div class="row2" style="margin:10px 0 0"><button class="btn s" data-a="cmpAllPool">Выбрать все по фильтру</button><button class="btn s" data-a="cmpNone">Снять выбор</button></div></div>`;
  if (!C.ids.length) return h + '<div class="box"><div class="empty">Выберите мероприятия для сравнения</div></div>';
  if (!S.cmpData) return h + '<div class="empty">Загрузка…</div>';
  const D = S.cmpData, evs = C.ids.map((id) => all.find((e) => e.id === id)).filter(Boolean);
  const catN = (id) => D.cats.find((c) => c.id === id)?.name || "Без категории";
  const M = evs.map((e) => {
    const inc = D.inc.filter((x) => x.event_id === e.id), ex = D.exps.filter((x) => x.event_id === e.id), mv = D.mv.filter((x) => x.event_id === e.id);
    const I = (k) => inc.filter((x) => x.kind === k).reduce((s, x) => s + incVal(x), 0);
    const income = inc.reduce((s, x) => s + incVal(x), 0), costs = ex.reduce((s, x) => s + cost(x), 0);
    const byCat = {}; for (const x of ex) byCat[catN(x.category_id)] = (byCat[catN(x.category_id)] || 0) + cost(x);
    let barCost = 0, freeCost = 0;
    for (const m of mv) { const c = moveCost(m); if (m.kind === "in") barCost += c; else if (m.kind === "free") freeCost += c; else barCost -= c; }
    const bars = I("bar");
    return { e, income, costs, profit: income - costs, entrance: I("entrance"), bars, partner: I("partner"), merch: I("merch"), byCat, barCost, freeCost, barPct: bars ? (barCost / bars) * 100 : null };
  });
  const catsAll = [...new Set(M.flatMap((m) => Object.keys(m.byCat)))];
  const row = (label, f, opt = {}) => { const vals = M.map(f); const best = opt.best ? Math.max(...vals.filter((v) => v != null)) : null;
    return `<tr${opt.b ? ' style="font-weight:700"' : ""}><td>${label}</td>${vals.map((v) => `<td class="n"${opt.best && v === best && M.length > 1 ? ' style="color:var(--ok)"' : ""}>${v == null ? "—" : opt.pct ? fq(v) + "%" : fmt(v)}</td>`).join("")}</tr>`; };
  const maxP = Math.max(...M.map((m) => Math.abs(m.profit)), 1);
  h += `<div class="box"><h2>Прибыль</h2>${M.map((m) => `<div style="padding:6px 0"><div class="bh" style="padding:0"><span>${esc(m.e.name)}</span><b class="${m.profit < 0 ? "rest" : "okc"}">${fmt(m.profit)}</b></div><div style="height:8px;border-radius:4px;background:var(--bg2);margin-top:4px"><div style="height:8px;border-radius:4px;width:${(Math.abs(m.profit) / maxP) * 100}%;background:${m.profit < 0 ? "var(--warn)" : "var(--ok)"}"></div></div></div>`).join("")}</div>
  <div class="box" style="overflow-x:auto"><table style="min-width:${180 + M.length * 120}px"><thead><tr><th></th>${M.map((m) => `<th class="n">${esc(m.e.name)}<br><small>${esc(m.e.projects?.name || "")}${m.e.date ? " · " + esc(fdate(m.e.date)) : ""}</small></th>`).join("")}</tr></thead><tbody>
  ${row("Доходы", (m) => m.income, { b: true, best: true })}${row("· вход", (m) => m.entrance)}${row("· бары", (m) => m.bars)}${row("· партнёры", (m) => m.partner)}${row("· мерч", (m) => m.merch)}
  ${row("Расходы", (m) => m.costs, { b: true })}${catsAll.map((c) => row("· " + esc(c), (m) => m.byCat[c] || 0)).join("")}
  ${row("Прибыль", (m) => m.profit, { b: true, best: true })}${row("Рентабельность", (m) => (m.income ? (m.profit / m.income) * 100 : null), { pct: true, best: true })}
  ${row("Себестоимость бара", (m) => m.barCost)}${row("Себест. бара от выручки баров", (m) => m.barPct, { pct: true })}${row("Бесплатно (себест.)", (m) => m.freeCost)}
  </tbody></table></div><p class="note" style="padding:0 4px">Себестоимость бара — по складу: пришло на бары минус возвраты и остатки, по ценам на момент поступления.</p>`;
  return h;
}
Object.assign(A, {
  plan: () => {}, planCalc: aPlanCalc, planSend: aPlanSend, compare: () => { S.cmp = null; openCompare(); },
  cmpProj: (id) => { const C = S.cmp; C.projects = id ? (C.projects.includes(id) ? C.projects.filter((x) => x !== id) : [...C.projects, id]) : []; render(); },
  cmpYear: (y) => { S.cmp.year = y; render(); },
  cmpEv: (id) => { const C = S.cmp; C.ids = C.ids.includes(id) ? C.ids.filter((x) => x !== id) : [...C.ids, id]; loadCompare(); },
  cmpAllPool: () => { const C = S.cmp; C.ids = S.cmpAll.filter((e) => (!C.projects.length || C.projects.includes(e.project_id)) && (C.year === "all" || (e.date || "").startsWith(C.year))).map((e) => e.id); loadCompare(); },
  cmpNone: () => { S.cmp.ids = []; render(); },
});

/* ============================ цены продажи на мероприятие ============================ */
/* черновик меню: цены, группы и порядок не теряются при добавлении позиций и переходах, сохраняются пачкой */
function prD() { const id = S.D.ev.id; if (S.prd?.ev !== id) { let v = null; try { v = JSON.parse(localStorage.getItem("prd_" + id) || "null"); } catch {} S.prd = { ev: id, add: v?.add || [], v: v?.v || {}, o: v?.o || {}, groups: v?.groups || null }; } return S.prd; }
function prKeep() { const d = S.prd; if (!d) return; try { if (!d.add.length && !Object.keys(d.v).length && !Object.keys(d.o).length && !d.groups) localStorage.removeItem("prd_" + d.ev); else localStorage.setItem("prd_" + d.ev, JSON.stringify({ add: d.add, v: d.v, o: d.o, groups: d.groups })); } catch {} }
async function loadMenu() { const D = S.D; if (D._mnL) return; D._mnL = true; try { const r = await q(T("event_menu").select("*").eq("event_id", D.ev.id)); D.menuG = r[0]?.groups || []; } catch { D.menuG = []; } if (S.tab === "prices" && !ov.classList.contains("on")) render(); }
const prChg = (pid) => { const D = S.D, d = prD(), v = d.v[pid]; return pid in d.v && (v === "" ? D.prices[pid] != null : num(v) !== D.prices[pid]); };
const prGrpOf = (p) => { const d = prD(), m = S.D.prmeta?.[p.id]; return d.o[p.id]?.g ?? m?.grp ?? p.group_name; };
const prSortOf = (p, i) => { const d = prD(), m = S.D.prmeta?.[p.id]; return d.o[p.id]?.s ?? m?.sort ?? 100000 + i; };
function prDirty() { const D = S.D, d = prD(), ids = new Set([...Object.keys(d.v).filter(prChg), ...Object.keys(d.o).filter((pid) => { const m = D.prmeta?.[pid] || {}, o = d.o[pid]; return o.g !== (m.grp ?? undefined) || o.s !== (m.sort ?? undefined); })]);
  return ids.size + (d.groups && JSON.stringify(d.groups) !== JSON.stringify(D.menuG || []) ? 1 : 0); }
// позиции меню, сгруппированные и отсортированные
function prMenu() {
  const D = S.D, d = prD(), used = new Set([...D.moves.map((m) => m.product_id), ...(D.rl || []).map((l) => l.product_id), ...Object.keys(D.prices), ...d.add]);
  const base = S.cat.products.filter((p) => used.has(p.id)).sort((a, b) => GROUPS.indexOf(a.group_name) - GROUPS.indexOf(b.group_name) || a.name.localeCompare(b.name));
  const items = base.map((p, i) => ({ p, g: prGrpOf(p), s: prSortOf(p, i) }));
  const order = [...(d.groups || D.menuG || [])];
  for (const g of [...GROUPS, ...items.map((x) => x.g)]) if (items.some((x) => x.g === g) && !order.includes(g)) order.push(g);
  return order.map((g) => ({ g, xs: items.filter((x) => x.g === g).sort((a, b) => a.s - b.s) }));
}
function ePrices(pm) {
  const D = S.D, d = prD(), ed = pm.full || pm.chef; if (D.menuG === undefined) loadMenu();
  const M = prMenu(), ord = ed && S.prOrd, others = S.P.events.filter((e) => e.id !== D.ev.id), dirty = ed ? prDirty() : 0, n = M.reduce((s, x) => s + x.xs.length, 0);
  const arrows = (a, id, first, last) => `<span style="display:inline-flex;gap:4px;margin-right:6px"><button class="btn s" data-a="${a}Up" data-id="${esc(id)}"${first ? " disabled" : ""} aria-label="Выше">▲</button><button class="btn s" data-a="${a}Dn" data-id="${esc(id)}"${last ? " disabled" : ""} aria-label="Ниже">▼</button></span>`;
  const row = (x, k, xs) => { const p = x.p, c = portionCost(p), saved = D.prices[p.id], has = p.id in d.v, v = has ? d.v[p.id] : saved != null ? fmtN(saved) : "", pr = has ? (d.v[p.id] === "" ? null : num(d.v[p.id])) : saved, ch = prChg(p.id);
    const inner = `<div class="it prr"${ch ? ' style="background:#fff8e1"' : ""}><span class="l" style="display:flex;align-items:center">${ord ? arrows("pi", p.id, k === 0, k === xs.length - 1) : ""}<span${ord ? ` data-a="piGrp" data-id="${p.id}" style="cursor:pointer"` : ""}>${esc(pShort(p))}<small>${ord ? "сменить группу ›" : esc(p.group_name)}${ch ? ' · <span class="rest">не сохранено</span>' : ""}</small></span></span>${ord ? "" : `<span class="n">${fmt(c)}</span><span class="n">${ed ? `<input data-price="${p.id}" inputmode="decimal" value="${esc(v)}" placeholder="цена" style="width:100%;text-align:right;min-height:38px;padding:6px 8px">` : pr != null ? fmt(pr) : "—"}</span><span class="n" data-mg="${p.id}">${prMargin(pr, c)}</span>`}</div>`;
    return ord ? inner : swD2(ed && (saved != null || d.add.includes(p.id)), "price", p.id, inner); };
  const body = !n ? '<div class="empty">Позиции появятся, когда на бар что-то поступит, или добавьте вручную.</div>'
    : (ord ? "" : `<div class="prh"><span>Позиция</span><span class="n">Себест.</span><span class="n">Цена</span><span class="n">Маржа</span></div>`) + M.map((G, gi) => `<div style="display:flex;align-items:center;gap:6px;margin:${gi ? 14 : 4}px 0 2px">${ord ? arrows("pg", G.g, gi === 0, gi === M.length - 1) : ""}<h3 style="margin:0;flex:1">${esc(G.g)} <small class="mut">${G.xs.length}</small></h3>${ord ? `<button class="lnk" data-a="pgRen" data-id="${esc(G.g)}">Переименовать</button>` : ""}</div>
      ${G.xs.map((x, k) => row(x, k, G.xs)).join("") || '<p class="note" style="margin:2px 0 6px">Пустая группа — перенесите сюда позиции через «сменить группу».</p>'}`).join("");
  return `<p class="note" style="padding:0 4px 8px">Цена продажи на этом мероприятии: за порцию, бокал, штуку или коктейль. Себестоимость берётся из каталога.</p>
  ${ed ? `<div class="row2"><button class="btn" data-a="priceAdd">+ Позиция</button>${ord ? '<button class="btn" data-a="pgAdd">+ Группа</button>' : others.length ? '<button class="btn" data-a="priceCopy">Скопировать цены с другого ивента</button>' : ""}</div>
    ${n ? `<button class="lnk" data-a="prOrd" style="display:block;margin:2px 4px 8px">${ord ? "✓ Готово — вернуться к ценам" : "↕ Группы и порядок"}</button>` : ""}` : ""}
  <div class="box">${body}</div>
  ${ed && n ? `<div style="position:sticky;bottom:10px;z-index:4"><button class="btn p w" data-a="priceSave" id="prSave">${dirty ? `Сохранить · ${dirty}` : "Сохранить"}</button>${dirty ? '<button class="lnk" data-a="priceDrop" style="display:block;margin:6px auto 0">Отменить несохранённое</button>' : ""}</div>` : ""}`;
}
const prMargin = (pr, c) => (pr ? `${fmt(pr - c)}<small>${Math.round(((pr - c) / pr) * 100)}%</small>` : "—");
app.addEventListener("input", (e) => { const i = e.target.closest?.("[data-price]"); if (!i || !S.D) return; const d = prD(), pid = i.dataset.price; d.v[pid] = i.value.trim(); prKeep();
  const p = prod(pid), mg = app.querySelector(`[data-mg="${pid}"]`); if (p && mg) mg.innerHTML = prMargin(d.v[pid] === "" ? null : num(d.v[pid]), portionCost(p));
  const n = prDirty(), b = app.querySelector("#prSave"); if (b) b.textContent = n ? `Сохранить · ${n}` : "Сохранить";
  const row = i.closest(".prr"); if (row) row.style.background = prChg(pid) ? "#fff8e1" : ""; });
// порядок: пересчитываем sort всей группы и меняем соседей местами
function piMove(pid, dir) { const d = prD(), G = prMenu().find((x) => x.xs.some((y) => y.p.id === pid)); if (!G) return; const xs = G.xs, k = xs.findIndex((y) => y.p.id === pid), j = k + dir; if (j < 0 || j >= xs.length) return;
  [xs[k], xs[j]] = [xs[j], xs[k]]; xs.forEach((y, i) => (d.o[y.p.id] = { g: G.g, s: (i + 1) * 10 })); prKeep(); render(); }
function pgMove(g, dir) { const d = prD(), gs = prMenu().map((x) => x.g), k = gs.indexOf(g), j = k + dir; if (j < 0 || j >= gs.length) return; [gs[k], gs[j]] = [gs[j], gs[k]]; d.groups = gs; prKeep(); render(); }
function pgSetItems(from, to) { const d = prD(); for (const G of prMenu()) if (G.g === from) G.xs.forEach((y, i) => (d.o[y.p.id] = { g: to, s: d.o[y.p.id]?.s ?? (i + 1) * 10 })); }
function aPgAdd() { sheet("Новая группа", '<label>Название<input name="n" required placeholder="Шоты, Коктейли, Безалкогольное…"></label>', async (f) => { const n = fv(f, "n"); if (!n) return false; const d = prD(), gs = prMenu().map((x) => x.g); if (gs.includes(n)) return toast("Такая группа уже есть"), false; d.groups = [...gs, n]; prKeep(); render(); }, { saveText: "Добавить" }); }
function aPgRen(g) { const gs = prMenu();
  sheet("Группа", `<label>Название<input name="n" required value="${esc(g)}"></label><p class="note">${gs.find((x) => x.g === g)?.xs.length ? "Если удалить группу, её позиции вернутся в группы по виду напитка." : "Группа пустая."}</p>`,
    async (f) => { const n = fv(f, "n"); if (!n || n === g) return; const d = prD(), names = gs.map((x) => x.g); if (names.includes(n)) return toast("Такая группа уже есть"), false; pgSetItems(g, n); d.groups = names.map((x) => (x === g ? n : x)); prKeep(); render(); },
    { del: async () => { const d = prD(), G = gs.find((x) => x.g === g); (G?.xs || []).forEach((y) => (d.o[y.p.id] = { g: y.p.group_name, s: d.o[y.p.id]?.s ?? 100000 })); d.groups = gs.map((x) => x.g).filter((x) => x !== g); prKeep(); } }); }
function aPiGrp(pid) { const p = prod(pid), gs = prMenu().map((x) => x.g), cur = prGrpOf(p);
  sheet(pShort(p), `<label>Группа<select name="g">${opts(gs.map((x) => [x, x]), cur)}<option value="">+ Новая группа</option></select></label><label id="ngW" style="display:none">Название новой группы<input name="ng"></label>`,
    async (f) => { const g = fv(f, "g") || fv(f, "ng"); if (!g) return false; const d = prD(); if (!gs.includes(g)) d.groups = [...gs, g]; else if (!d.groups) d.groups = gs;
      const last = prMenu().find((x) => x.g === g)?.xs.slice(-1)[0]; d.o[pid] = { g, s: (last ? prSortOf(last.p, 0) : 0) + 10 }; prKeep(); render(); }, { saveText: "Перенести" }).elements.g.onchange = (e) => (ov.querySelector("#ngW").style.display = e.target.value ? "none" : ""); }
async function aPriceSave() {
  const D = S.D, d = prD(), rows = [], del = [], now = new Date().toISOString();
  for (const i of app.querySelectorAll("[data-price]")) d.v[i.dataset.price] = i.value.trim();
  for (const G of prMenu()) G.xs.forEach((x) => { const pid = x.p.id, v = pid in d.v ? d.v[pid] : D.prices[pid] != null ? String(D.prices[pid]) : "", m = D.prmeta?.[pid];
    if (v === "") { if (D.prices[pid] != null) del.push(pid); return; }
    if (prChg(pid) || pid in d.o) rows.push({ event_id: D.ev.id, product_id: pid, price: num(v), grp: x.g, sort: x.s, updated_at: now }); });
  const gs = prMenu().map((x) => x.g), gch = d.groups && JSON.stringify(d.groups) !== JSON.stringify(D.menuG || []);
  try {
    if (rows.length) await q(T("event_prices").upsert(rows, { onConflict: "event_id,product_id" }));
    for (const pid of del) await q(T("event_prices").delete().eq("event_id", D.ev.id).eq("product_id", pid));
    if (gch) await q(T("event_menu").upsert({ event_id: D.ev.id, groups: gs, updated_at: now }, { onConflict: "event_id" }));
    const keepO = Object.fromEntries(Object.entries(d.o).filter(([pid]) => !rows.some((r) => r.product_id === pid) && !del.includes(pid)));
    d.v = {}; d.o = keepO; d.groups = null; d.add = d.add.filter((pid) => !del.includes(pid) && D.prices[pid] == null && !rows.some((r) => r.product_id === pid)); prKeep();
    D._mnL = false; D.menuG = undefined;
    toast(rows.length + del.length || gch ? "Меню сохранено" : "Изменений нет"); haptic("success"); reload();
  } catch {}
}
function aPriceAdd() {
  const d = prD(), gs = prMenu().map((x) => x.g);
  const f = sheet("Добавить позицию в меню", `<label>Позиция<select name="p">${prodOpts()}</select></label><label>Цена продажи, ₸<input name="pr" inputmode="decimal" placeholder="можно указать позже"></label>
    <label>Группа<select name="g"><option value="">по виду напитка</option>${opts(gs.map((x) => [x, x]), S.prLastG || "")}</select></label>
    <p class="note">Позиция попадёт в список как несохранённая. Добавьте сколько нужно и сохраните всё одной кнопкой.</p><button type="button" class="btn w" data-more>Добавить и ещё одну</button>`,
    async (f) => { add(f); render(); }, { saveText: "Добавить", onClose: () => S.view === "event" && render() });
  const add = (f) => { const pid = fv(f, "p"); if (!pid) return; if (!d.add.includes(pid)) d.add.push(pid); const v = fv(f, "pr"), g = fv(f, "g"); if (v) d.v[pid] = v;
    S.prLastG = g; if (g) { const last = prMenu().find((x) => x.g === g)?.xs.slice(-1)[0]; d.o[pid] = { g, s: (last ? prSortOf(last.p, 0) : 0) + 10 }; } prKeep(); toast(`Добавлено: ${pShort(prod(pid))}`); };
  f.querySelector("[data-more]").onclick = () => { add(f); f.elements.pr.value = ""; f.elements.p.selectedIndex = Math.min(f.elements.p.selectedIndex + 1, f.elements.p.options.length - 1); f.elements.pr.focus(); };
}
function aPriceDrop() { const d = prD(); d.v = {}; d.o = {}; d.groups = null; d.add = d.add.filter((pid) => S.D.prices[pid] != null); prKeep(); render(); }
function aPriceCopy() {
  const others = S.P.events.filter((e) => e.id !== S.D.ev.id);
  sheet("Скопировать цены", `<label>С мероприятия<select name="e">${opts(others.map((e) => [e.id, e.name]))}</select></label><label class="chk"><input type="checkbox" name="ow"> Заменить уже указанные цены</label>`,
    async (f) => { const src = await q(T("event_prices").select("product_id,price").eq("event_id", fv(f, "e"))); const ow = f.elements.ow.checked;
      const rows = src.filter((x) => ow || S.D.prices[x.product_id] == null).map((x) => ({ event_id: S.D.ev.id, product_id: x.product_id, price: x.price, updated_at: new Date().toISOString() }));
      if (rows.length) await q(T("event_prices").upsert(rows)); toast(`Скопировано цен: ${rows.length}`); }, { saveText: "Скопировать" });
}
Object.assign(A, { priceSave: aPriceSave, priceAdd: aPriceAdd, priceCopy: aPriceCopy, priceDrop: aPriceDrop, prOrd: () => { S.prOrd = !S.prOrd; render(); }, piUp: (id) => piMove(id, -1), piDn: (id) => piMove(id, 1), pgUp: (g) => pgMove(g, -1), pgDn: (g) => pgMove(g, 1), pgAdd: aPgAdd, pgRen: aPgRen, piGrp: aPiGrp });
/* ============================ касса входа ============================ */
const DOORST = { new: ["не получен", ""], handed: ["передан", ""], claimed: ["в приложении", "g"], used: ["использован", "mut"] };
const doorLink = (code) => `https://t.me/${BOT_USERNAME}?start=wel_${code}`;
const doorOn = () => S.view === "event" && S.tab === "door";
async function loadDoor() {
  const eid = S.eid; if (!eid) return;
  await rpc("door_seed_types", { p_event: eid });
  const [types, log, itypes, invs] = await Promise.all([q(T("entry_types").select("*").eq("event_id", eid).order("sort").order("created_at")), rpc("door_log", { p_event: eid }), q(T("invite_types").select("*").eq("event_id", eid).order("created_at")), rpc("invite_list", { p_event: eid })]);
  const left = await rpc("door_drinks_left", { p_event: eid }).catch(() => ({}));
  const vrows = log.entries?.some((x) => x.void) ? await q(T("entries").select("id,void_reason,void_photo").eq("event_id", eid).not("voided_at", "is", null)).catch(() => []) : [];
  if (S.eid !== eid || S.view !== "event") return;
  const d = (S.door ||= { qty: 1, pay: "cash", custom: null });
  d.vr = Object.fromEntries(vrows.map((x) => [x.id, x])); d.left = left || {}; d.types = types; d.itypes = itypes; d.invs = invs; d.log = log; d._s = JSON.stringify(log);
  if (!types.some((t) => t.id === d.sel && t.active)) d.sel = types.find((t) => t.active)?.id || null;
  if (doorOn() && !ov.classList.contains("on")) render();
  icLoad(eid);
  doorPoll();
}
function doorPoll() {
  clearInterval(S.doorT);
  let tick = 0;
  S.doorT = setInterval(async () => {
    if (!doorOn()) return clearInterval(S.doorT);
    if (++tick % 5 === 0) icLoad(S.eid);
    try {
      const r = await S.sb.rpc("door_log", { p_event: S.eid }); if (r.error) return;
      const s = JSON.stringify(r.data); if (s === S.door._s) return;
      S.door._s = s; S.door.log = r.data;
      try { const l = await S.sb.rpc("door_drinks_left", { p_event: S.eid }); if (!l.error) S.door.left = l.data || {}; } catch {}
      if (ov.classList.contains("on")) doorChips(); else render();
    } catch {}
  }, 3500);
}
const doorPasses = () => (S.door?.log?.entries || []).flatMap((e) => e.passes);
function doorChips() {
  const ps = doorPasses();
  ov.querySelectorAll("[data-pst]").forEach((el) => { const p = ps.find((x) => x.id === el.dataset.pst); if (!p) return;
    const [t, c] = DOORST[p.status]; el.className = "pill " + c; el.textContent = t; });
}
const PH_NAME = { new: "не начат", live: "идёт", done: "завершён" };
const phaseOf = (part) => { const e = S.D.ev; const [a, b] = part === "door" ? [e.door_started_at, e.door_ended_at] : [e.bars_started_at, e.bars_ended_at]; return b ? "done" : a ? "live" : "new"; };
function phaseBox(part, can, full) {
  const e = S.D.ev; if (e.status === "closed") return "";
  const st = phaseOf(part), w = part === "door" ? "вход" : "бары", t = part === "door" ? (st === "done" ? e.door_ended_at : e.door_started_at) : (st === "done" ? e.bars_ended_at : e.bars_started_at);
  const btn = st === "new" ? can && `<button class="btn p" data-a="phase" data-id="${part}:start">▶ Начать ${w}</button>` : st === "live" ? can && `<button class="btn d" data-a="phase" data-id="${part}:end">■ Закончить ${w}</button>` : full && `<button class="btn" data-a="phase" data-id="${part}:reopen">↺ Открыть заново</button>`;
  return `<div class="box"><div class="it st"><span class="l"><b>${part === "door" ? "Вход" : "Бары"}: ${PH_NAME[st]}</b><small>${t ? (st === "done" ? "закончено " : "начато ") + ftime(t) : can ? "нажмите старт, когда откроетесь" : "ждём старта от организатора"}</small></span><span class="r">${btn || ""}</span></div></div>`;
}
function aPhase(id) {
  const [part, act] = id.split(":"), w = part === "door" ? "вход" : "бары";
  const go = async () => { await rpc("event_phase", { p_event: S.eid, p_part: part, p_action: act }); if (part === "door") S.door = null; };
  if (act === "end") return void sheet(`Закончить ${w}?`, part === "door" ? "<p>Менеджер входа больше не сможет записывать и отменять входы. Открыть заново может организатор.</p>" : "<p>Фри-дринки по QR перестанут выдаваться. Остатки и закрытие смены вносить можно. Открыть заново может организатор.</p>", go, { saveText: "Закончить" });
  go().then(() => { haptic("success"); reload(); }).catch(() => {});
}
async function shrinkImage(file) {
  const url = URL.createObjectURL(file);
  try { const img = await new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = url; });
    const k = Math.min(1, 1100 / Math.max(img.width, img.height)), c = document.createElement("canvas"); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
    c.getContext("2d").drawImage(img, 0, 0, c.width, c.height); return c.toDataURL("image/jpeg", 0.7); } finally { URL.revokeObjectURL(url); }
}
function doorVoid(id) {
  const full = perms().full, e = S.door.log.entries.find((x) => x.id === id); if (!e) return;
  const f = sheet(`Отменить: ${e.type} × ${e.qty}`, `<label>Причина${full ? " (по желанию)" : ""}<textarea name="r" rows="3" placeholder="Например: гость передумал, ошиблись типом входа"></textarea></label>
  <label>Фото${full ? "" : " (если нет причины)"}<input type="file" name="p" accept="image/*" capture="environment"></label>${full ? "" : '<p class="note">Нужен комментарий или фото. Организатор увидит их в журнале.</p>'}`,
    async (fm) => { const r = fv(fm, "r").trim(), file = fm.querySelector("[name=p]").files[0];
      if (!full && !r && !file) return toast("Напишите причину или приложите фото"), false;
      let pid = null;
      if (file) { const data = await shrinkImage(file); pid = (await q(T("attachments").insert({ event_id: S.eid, data }).select("id").single())).id; }
      await rpc("door_void_why", { p_entry: id, p_reason: r || null, p_photo: pid }); haptic("success"); await loadDoor(); }, { saveText: "Отменить запись" });
  return f;
}
async function doorVoidInfo(id, box) {
  const v = S.door.vr?.[id]; if (!v) return;
  box.innerHTML = `<p><b>Причина:</b> ${esc(v.void_reason || "—")}</p><div class="ph"></div>`;
  if (v.void_photo) try { const a = await q(T("attachments").select("data").eq("id", v.void_photo).single()); box.querySelector(".ph").innerHTML = `<img src="${a.data}" style="max-width:100%;border-radius:12px">`; } catch {}
}
function eDoor(pm) {
  const d = S.door, D = S.D;
  if (!d?.log) { setTimeout(() => { if (doorOn() && !S.door?.log) loadDoor().catch((e) => 0); }, 0); return '<div class="box"><div class="empty">Загрузка…</div></div>'; }
  const L = d.log, closed = D.ev.status === "closed", act = d.types.filter((x) => x.active);
  const t = d.types.find((x) => x.id === d.sel), qty = d.qty, sum = d.custom != null ? d.custom : t ? num(t.price) * qty : 0;
  const ph = phaseOf("door"), canRec = !closed && (ph === "live" || pm.full);
  let h = dqBox() + phaseBox("door", pm.doorLead, pm.full) + kpis([["Зашло", fmtN(L.people)], ["Касса входа", fmt(num(L.cash) + num(L.card))], ["Дринки: выпито / выдано", `${L.used} / ${L.issued}`], ["Нал / безнал", `${fmtN(L.cash)} / ${fmtN(L.card)}`]]);
  if (canRec) h += '<button type="button" class="btn w" data-a="scanInv" style="margin-bottom:12px;min-height:50px">📷 Сканировать приглашение</button>';
  if (canRec) h += `<div class="box" style="padding:12px">
    <div class="door">${act.map((x) => `<button type="button" class="dt${x.id === d.sel ? " on" : ""}" data-a="doorType" data-id="${x.id}"><b>${esc(x.name)}</b><small>${num(x.price) ? fmt(x.price) : "бесплатно"}${x.allowance.length ? " · 🍹 " + esc(allowText(x.allowance)) + (x.drink_limit != null ? ` · осталось ${d.left?.[x.id] ?? x.drink_limit} из ${x.drink_limit}` : "") : ""}</small></button>`).join("") || '<div class="empty">Нет активных типов входа. Добавьте ниже.</div>'}</div>
    <div class="dq"><button type="button" class="btn" data-a="doorQty" data-id="-1">−</button><b>${qty}</b><button type="button" class="btn" data-a="doorQty" data-id="+1">+</button></div>
    <div class="dchips">${[1, 2, 3, 4, 5, 10].map((n) => `<button type="button" class="pill${n === qty ? " g" : ""}" data-a="doorQty" data-id="=${n}">${n}</button>`).join("")}</div>
    ${t && (num(t.price) > 0 || d.custom != null) ? `<div class="dpay"><button type="button" class="btn${d.pay === "cash" ? " p" : ""}" data-a="doorPay" data-id="cash">Наличные</button><button type="button" class="btn${d.pay === "card" ? " p" : ""}" data-a="doorPay" data-id="card">Карта / Kaspi</button></div>
    <div class="note" style="text-align:center">К оплате <b>${fmt(sum)}</b> · <button type="button" class="lnk" data-a="doorSum">другая сумма</button></div>` : ""}
    <button type="button" class="btn p w" data-a="doorGo" style="min-height:54px;font-size:18px;margin-top:8px"${t ? "" : " disabled"}>Записать · ${qty} ${qty === 1 ? "человек" : "чел."}${sum ? " · " + fmt(sum) : ""}</button></div>`;
  else h += `<div class="box"><div class="empty">${closed ? "Мероприятие закрыто — новые записи не принимаются." : ph === "new" ? "Вход ещё не открыт. Нажмите «Начать вход»." : "Вход закрыт — новые записи не принимаются."}</div></div>`;
  h += `<div class="box"><div class="bh"><h2>Журнал входа</h2></div>${dqRows()}${L.entries.map((e) => {
    const st = e.passes.map((p) => `<span class="pill ${DOORST[p.status][1]}">${DOORST[p.status][0]}</span>`).join(" ");
    return `<div class="it" data-a="doorEntry" data-id="${e.id}"><span class="l"><b${e.void ? ' style="text-decoration:line-through;opacity:.5"' : ""}>${esc(e.type)} × ${e.qty}</b>${e.void ? ' <span class="pill">отменено</span>' : ""}${e.flag === "repeat" ? ' <span class="pill w">⚠️ повторный проход</span>' : ""}${e.offline ? ' <span class="pill">📡 без связи</span>' : ""}<small>${ftime(e.at)}${num(e.cash) || num(e.card) ? " · " + (num(e.cash) ? "нал " + fmt(e.cash) : "") + (num(e.cash) && num(e.card) ? " · " : "") + (num(e.card) ? "карта " + fmt(e.card) : "") : ""}</small>${st ? `<span style="display:block;margin-top:4px">${st}</span>` : ""}</span><span class="r">›</span></div>`; }).join("")
    || (dqRows() ? "" : '<div class="empty">Записей пока нет.</div>')}</div>`;
  if (L.by_type.length) h += `<div class="box"><h2>По типам входа</h2>${L.by_type.map((x) => `<div class="it st"><span class="l">${esc(x.type)}</span><span class="r"><b>${fmtN(x.people)}</b> чел.${num(x.cash) + num(x.card) ? `<small>${fmt(num(x.cash) + num(x.card))}</small>` : ""}</span></div>`).join("")}</div>`;
  if (L.by_hour.length) h += `<div class="box"><h2>Кто во сколько зашёл</h2>${L.by_hour.map((x) => `<div class="it st"><span class="l">${x.h}:00–${x.h}:59</span><span class="r"><b>${fmtN(x.n)}</b> чел.</span></div>`).join("")}</div>`;
  if (pm.full) h += eInvites(pm);
  if (pm.full) h += `<div class="box"><div class="bh"><h2>Типы входа</h2><button class="lnk" data-a="editType" data-id="new">+ Тип</button></div>
    ${d.types.map((x) => `<div class="it" data-a="editType" data-id="${x.id}"><span class="l"><b>${esc(x.name)}</b>${x.active ? "" : ' <span class="pill">скрыт</span>'}<small>${num(x.price) ? fmt(x.price) : "бесплатно"}${x.allowance.length ? " · welcome: " + esc(allowText(x.allowance)) + (x.drink_limit != null ? ` · первым ${x.drink_limit}` : " · всем") : " · без дринка"}</small></span><span class="r">›</span></div>`).join("")}
    <div class="it" data-a="doorMulti"><span class="l">Один аккаунт может принять QR за нескольких гостей<small>${L.multi_claim ? "да — один человек может взять несколько QR" : "нет — один QR на аккаунт"}</small></span><span class="r">${L.multi_claim ? "Да" : "Нет"}</span></div></div>`;
  return h;
}
const doorSet = (k, v) => { S.door[k] = v; render(); };
/* ----- офлайн-очередь входа: записи без связи хранятся на телефоне и отправляются сами ----- */
const DQK = "door_queue_v1";
const dqGet = () => { try { return JSON.parse(localStorage.getItem(DQK) || "[]"); } catch { return []; } };
const dqSet = (a) => { try { localStorage.setItem(DQK, JSON.stringify(a)); } catch {} };
const newId = () => (crypto.randomUUID ? crypto.randomUUID() : "10000000-1000-4000-8000-100000000000".replace(/[018]/g, (c) => (c ^ (crypto.getRandomValues(new Uint8Array(1))[0] & (15 >> (c / 4)))).toString(16)));
async function doorCall(op) {
  if (roOn()) { roBlock(); return { err: "Режим просмотра" }; }
  try {
    const call = op.kind === "inv" ? S.sb.rpc("door_invite_admit", { p_code: op.code, p_qty: op.qty, p_cash: op.cash, p_card: op.card, p_client_id: op.cid, p_at: op.at })
      : S.sb.rpc("door_entry", { p_event: op.ev, p_type: op.type, p_qty: op.qty, p_cash: op.cash, p_card: op.card, p_client_id: op.cid, p_at: op.at });
    const r = await Promise.race([call,
      new Promise((_, no) => setTimeout(() => no(new Error("timeout")), 10000))]);
    if (r.error) return r.error.code ? { err: errText(r.error) } : { net: true };
    return { ok: true, data: r.data };
  } catch { return { net: true }; }
}
/* список приглашений на телефоне — для проверки QR без связи */
const invCode = (v) => { v = String(v || "").trim(); const m = v.match(/(?:start|startapp)=tk_([0-9a-z]+)/) || v.match(/^I:([0-9A-Za-z]+)$/); return (m ? m[1] : v).toLowerCase(); };
const icKey = (e) => "inv_cache_" + e;
function icGet(e) { try { return JSON.parse(localStorage.getItem(icKey(e)) || "null"); } catch { return null; } }
async function icLoad(e) {
  try { const r = await S.sb.rpc("door_invite_cache", { p_event: e }); if (r.error) return;
    const m = {}; for (const [code, seats, used, name, type, price, drink, claimed] of r.data || []) m[code] = { seats, used, name, type, price, drink, claimed };
    localStorage.setItem(icKey(e), JSON.stringify({ at: Date.now(), m })); } catch {}
}
const icPending = (e, code) => dqGet().filter((o) => o.kind === "inv" && o.ev === e && o.code === code && !o.err).reduce((s, o) => s + o.qty, 0);
let dqBusy = false;
async function dqFlush(manual) {
  if (dqBusy || !S.sb) return;
  if (!dqGet().some((x) => !x.err)) { if (manual) toast("Нечего отправлять"); return; }
  dqBusy = true; let sent = 0, reps = 0;
  try {
    for (const op of dqGet().filter((x) => !x.err)) {
      const r = await doorCall(op);
      if (r.net) break;
      const a = dqGet(), i = a.findIndex((x) => x.cid === op.cid);
      if (r.ok) { if (i >= 0) a.splice(i, 1); sent++; if (r.data?.repeat) reps++; } else if (i >= 0) a[i].err = r.err;
      dqSet(a);
    }
  } finally { dqBusy = false; }
  if (sent) { haptic(reps ? "warning" : "success"); toast(`Отправлено записей входа: ${sent}` + (reps ? ` · ⚠️ повторных проходов по приглашениям: ${reps} — см. журнал` : "")); if (doorOn()) await loadDoor().catch(() => 0); }
  else if (manual && dqGet().some((x) => !x.err)) toast("Связи всё ещё нет — попробуем позже");
  if (doorOn() && !ov.classList.contains("on")) render();
}
window.addEventListener("online", () => dqFlush());
setInterval(() => dqFlush(), 15000);
function dqBox() {
  const pend = dqGet().filter((x) => x.ev === S.eid), pw = pend.filter((x) => !x.err), pe = pend.filter((x) => x.err);
  if (!pend.length) return "";
  return `<div class="box" style="border:2px solid #e0a800">${pw.length ? `<h2>📡 Не отправлено: ${pw.reduce((s, x) => s + x.qty, 0)} чел. · ${fmt(pw.reduce((s, x) => s + num(x.cash) + num(x.card), 0))}</h2>
    <p class="note">Нет связи. Записи сохранены на этом телефоне и уйдут сами, когда появится интернет. Не закрывайте приложение и не очищайте данные Telegram.</p>
    <button type="button" class="btn w" data-a="dqSend">Отправить сейчас</button>` : ""}
    ${pe.map((x) => `<div class="it" data-a="dqErr" data-id="${x.cid}"><span class="l"><b>⚠️ ${esc(x.tname)} × ${x.qty}</b><small>${ftime(x.at)} · ${esc(x.err)}</small></span><span class="r">›</span></div>`).join("")}</div>`;
}
const dqRows = () => dqGet().filter((x) => x.ev === S.eid && !x.err).reverse().map((x) => `<div class="it st" style="opacity:.65"><span class="l"><b>${esc(x.tname)} × ${x.qty}</b> <span class="pill w">⏳ ждёт отправки</span><small>${ftime(x.at)}${num(x.cash) ? " · нал " + fmt(x.cash) : ""}${num(x.card) ? " · карта " + fmt(x.card) : ""}</small></span></div>`).join("");
function aDqErr(cid) {
  const x = dqGet().find((o) => o.cid === cid); if (!x) return;
  sheet("Запись не принята", `<p><b>${esc(x.tname)} × ${x.qty}</b>${num(x.cash) ? " · нал " + fmt(x.cash) : ""}${num(x.card) ? " · карта " + fmt(x.card) : ""}</p><p class="note">${ftime(x.at)} · ${esc(x.err)}</p>
    <p class="note">«Повторить» — отправить ещё раз. «Удалить» — убрать с телефона: в журнал она не попадёт. Деньги по ней пересчитайте вручную.</p>`,
    async () => { const a = dqGet(), i = a.findIndex((o) => o.cid === cid); if (i >= 0) { delete a[i].err; dqSet(a); } setTimeout(() => dqFlush(true), 100); },
    { saveText: "Повторить", del: async () => { dqSet(dqGet().filter((o) => o.cid !== cid)); render(); } });
}
async function aDoorGo() {
  const d = S.door, t = d.types.find((x) => x.id === d.sel); if (!t) return;
  const sum = d.custom != null ? d.custom : num(t.price) * d.qty;
  const op = { cid: newId(), ev: S.eid, type: t.id, tname: t.name, qty: d.qty, cash: d.pay === "cash" ? sum : 0, card: d.pay === "card" ? sum : 0, at: new Date().toISOString(), drink: (t.allowance || []).length > 0 };
  const res = await doorCall(op);
  if (res.err) { toast(res.err); haptic("error"); return; }
  if (res.net) {
    dqSet([...dqGet(), op]); haptic("warning"); d.qty = 1; d.custom = null; render();
    toast(op.drink ? "Нет связи — запись сохранена на телефоне. QR на welcome-дринк появится в журнале после отправки." : "Нет связи — запись сохранена на телефоне и отправится сама");
    return;
  }
  const r = res.data;
  haptic("success"); d.qty = 1; d.custom = null;
  await loadDoor();
  if (r.no_drink > 0) toast(r.passes?.length ? `Дринки закончились: без дринка ${r.no_drink} чел.` : "Дринки по этому типу закончились — гость без дринка");
  if (r.passes?.length) doorQR(r.entry); else if (!(r.no_drink > 0)) toast("Записано");
}
async function doorQR(entryId) {
  const e = S.door.log.entries.find((x) => x.id === entryId); if (!e) return;
  const lib = await qrLib();
  const svgs = await Promise.all(e.passes.map((p) => lib.toString(doorLink(p.code), { type: "svg", margin: 1, errorCorrectionLevel: "M" })));
  const body = `<p class="note">${esc(e.type)} × ${e.qty}. Гость наводит камеру на QR или сканирует его в приложении — тогда QR окажется в его кабинете. Если приложения нет — пусть сфотографирует экран, а вы нажмите «QR передан».</p>
  ${e.passes.map((p, i) => `<div style="text-align:center;margin:10px 0;padding-top:${i ? 10 : 0}px;${i ? "border-top:1px solid var(--line)" : ""}"><h3>Гость ${i + 1} из ${e.passes.length} <span class="pill ${DOORST[p.status][1]}" data-pst="${p.id}">${DOORST[p.status][0]}</span></h3>
    <div class="qr">${svgs[i]}</div>
    <div class="row2" style="justify-content:center"><button type="button" class="btn s p" data-hand="${p.id}">QR передан</button><button type="button" class="btn s" data-share="${esc(doorLink(p.code))}" data-text="Твой напиток на «${esc(S.D.ev.name)}»">Отправить ссылкой</button></div></div>`).join("")}
  ${e.void ? "" : '<button type="button" class="btn d w" data-void style="margin-top:8px">Отменить запись</button>'}`;
  const f = sheet("QR для гостей", body, null, { onClose: () => { S.door.open = null; if (doorOn()) render(); } });
  S.door.open = entryId;
  f.querySelectorAll("[data-hand]").forEach((b) => (b.onclick = async () => { try { await rpc("door_pass_handed", { p_pass: b.dataset.hand }); haptic("success"); b.textContent = "Передан ✓"; loadDoor(); } catch {} }));
  const v = f.querySelector("[data-void]");
  if (v) v.onclick = () => doorVoid(entryId);
}
function aDoorEntry(id) {
  const e = S.door.log.entries.find((x) => x.id === id); if (!e) return;
  if (e.passes.length) return doorQR(id);
  const f = sheet(`${e.type} × ${e.qty}`, `<p class="note">${ftime(e.at)}${e.void ? " · запись отменена" : ""}</p>${e.void ? '<div data-why></div>' : '<button type="button" class="btn d w" data-void>Отменить запись</button>'}`, null);
  f.querySelector("[data-void]")?.addEventListener("click", () => doorVoid(id));
  if (e.void) doorVoidInfo(id, f.querySelector("[data-why]"));
}
function aDoorSum() {
  const d = S.door, t = d.types.find((x) => x.id === d.sel);
  sheet("Другая сумма", `<label>Сколько оплатили за всех, ₸<input name="s" inputmode="decimal" value="${d.custom != null ? d.custom : t ? num(t.price) * d.qty : ""}"></label><p class="note">Например, скидка или оплата за часть группы. Сбросится после записи.</p>`,
    async (f) => { const v = num(fv(f, "s").replace(/\s/g, "").replace(",", ".")); if (v < 0) return false; d.custom = v; return; }, { saveText: "Применить" });
}
function aEditType(id) {
  const d = S.door, isNew = id === "new", x = isNew ? { name: "", price: 0, allowance: [], active: true } : d.types.find((t) => t.id === id); if (!x) return;
  const f = sheet(isNew ? "Новый тип входа" : x.name, `<label>Название<input name="n" required value="${esc(x.name)}" placeholder="Платно + дринк"></label>
  <label>Цена с человека, ₸ (0 — бесплатно)<input name="p" inputmode="decimal" value="${num(x.price) || ""}" placeholder="0"></label>
  <label class="chk"><input type="checkbox" name="wd"${x.allowance.length ? " checked" : ""}> Welcome-дринк: гость получает QR на напиток</label>
  <div id="wbox"${x.allowance.length ? "" : ' hidden'}><label>Сколько гостей получат дринк (пусто — всем, например 100 — первым сто)<input name="dl" inputmode="numeric" value="${x.drink_limit ?? ""}" placeholder="всем"></label><h3>Что положено</h3><div id="rl" style="display:grid;gap:6px;margin-top:6px"></div><button type="button" class="btn s" id="ra" style="margin-top:6px">+ Правило</button></div>
  <label class="chk"><input type="checkbox" name="ac"${x.active ? " checked" : ""}> Показывать кассиру</label>`,
    async (f) => { const name = fv(f, "n"); if (!name) return false;
      const allow = f.elements.wd.checked ? readAllow(f) : [];
      if (f.elements.wd.checked && !allow.length) return toast("Добавьте, что положено"), false;
      const row = { name, price: Math.max(0, num(fv(f, "p").replace(/\s/g, "").replace(",", ".")) || 0), allowance: allow, active: f.elements.ac.checked, drink_limit: allow.length && fv(f, "dl") !== "" ? Math.max(0, Math.round(num(fv(f, "dl")))) : null };
      if (isNew) await q(T("entry_types").insert({ ...row, event_id: S.eid, sort: d.types.length + 1 })); else await q(T("entry_types").update(row).eq("id", id));
      await loadDoor(); },
    { del: isNew ? null : async () => { await q(T("entry_types").delete().eq("id", id)); await loadDoor(); } });
  allowEditor(f, x.allowance.length ? x.allowance : [{ kind: "any", qty: 1 }]);
  f.elements.wd.onchange = () => { f.querySelector("#wbox").hidden = !f.elements.wd.checked; };
}
async function aDoorMulti() {
  const on = !S.door.log.multi_claim;
  await q(T("events").update({ multi_claim: on }).eq("id", S.eid)); haptic("success"); await loadDoor();
}
Object.assign(A, { liveRefresh: aLiveRefresh, settleHeld: aSettleHeld, settleDone: aSettleDone, fixPlan: aFixPlan, repTpl: aRepTpl, repFill: aRepFill, viewAs: aViewAs, viewAsOff: () => { S.viewAs = null; S.tab = null; S.door = null; render(); }, exportSmeta: aExportSmeta, flowAll: () => { S.flowAll = !S.flowAll; render(); }, exportSmetaPdf: aExportSmetaPdf, dqSend: () => dqFlush(true), dqErr: aDqErr, doorType: (id) => doorSet("sel", id), doorQty: (v) => { const d = S.door; d.qty = v[0] === "=" ? +v.slice(1) : Math.min(100, Math.max(1, d.qty + (v === "+1" ? 1 : -1))); d.custom = null; render(); },
  doorPay: (id) => doorSet("pay", id), doorGo: aDoorGo, doorEntry: aDoorEntry, doorSum: aDoorSum, editType: aEditType, doorMulti: aDoorMulti });

/* ============================ приглашения ============================ */
const tkLink = (code) => `https://t.me/${BOT_USERNAME}?start=tk_${code}`;
const invStat = (i) => `${i.claimed ? "принято" : "не принято"} · вошло ${i.used} из ${i.seats}${i.shared ? " · от гостя" : ""}`;
function eInvites(pm) {
  const d = S.door, xs = d.invs || [];
  return `<div class="box"><div class="bh"><h2>Приглашения</h2><span><button class="lnk" data-a="newInv">+ Создать</button> · <button class="lnk" data-a="editIType" data-id="new">+ Вариант</button></span></div>
  ${(d.itypes || []).map((t) => `<div class="it" data-a="editIType" data-id="${t.id}"><span class="l"><b>${esc(t.name)}</b>${t.active ? "" : ' <span class="pill">скрыт</span>'}<small>${t.seats} ${t.seats === 1 ? "место" : "мест"} · ${num(t.price) ? "по " + fmt(t.price) : "бесплатно"}${t.allowance.length ? " · 🍹 " + esc(allowText(t.allowance)) : ""}</small></span><span class="r">›</span></div>`).join("") || '<div class="empty">Создайте варианты приглашений: бесплатно, с дринком, со скидкой.</div>'}
  ${xs.length ? `<h3 style="padding:10px 0 0">Выданные · ${xs.length}</h3>${xs.map((i) => `<div class="it" data-a="invRow" data-id="${i.id}"><span class="l"><b>${esc(i.name || "Без имени")}</b><small>${esc(i.type)} · ${invStat(i)}</small></span><span class="r"><b>${i.seats - i.used}</b><small>мест</small></span></div>`).join("")}` : ""}</div>`;
}
function aEditIType(id) {
  const d = S.door, isNew = id === "new", x = isNew ? { name: "", seats: 1, price: 0, allowance: [], active: true } : d.itypes.find((t) => t.id === id); if (!x) return;
  const f = sheet(isNew ? "Новый вариант приглашения" : x.name, `${isNew ? "" : '<div class="row2"><button type="button" class="btn p" data-tg>Отправить в Telegram</button><button type="button" class="btn p" data-pdf>Скачать PDF</button></div>'}<label>Название<input name="n" required value="${esc(x.name)}" placeholder="Друзья + дринк"></label>
  <label>Сколько человек проходит по одному приглашению<input name="s" inputmode="numeric" value="${x.seats}"></label>
  <label>Цена с человека, ₸ (0 — бесплатно, иначе скидочная цена)<input name="p" inputmode="decimal" value="${num(x.price) || ""}" placeholder="0"></label>
  <label class="chk"><input type="checkbox" name="wd"${x.allowance.length ? " checked" : ""}> Welcome-дринк каждому вошедшему</label>
  <div id="wbox"${x.allowance.length ? "" : " hidden"}><h3>Что положено</h3><div id="rl" style="display:grid;gap:6px;margin-top:6px"></div><button type="button" class="btn s" id="ra" style="margin-top:6px">+ Правило</button></div>
  <label class="chk"><input type="checkbox" name="ac"${x.active ? " checked" : ""}> Можно выдавать</label>
  ${msgField(x.message)}`,
    async (f) => { const name = fv(f, "n"); if (!name) return false;
      const allow = f.elements.wd.checked ? readAllow(f) : [];
      if (f.elements.wd.checked && !allow.length) return toast("Добавьте, что положено"), false;
      const row = { name, seats: Math.min(50, Math.max(1, Math.round(num(fv(f, "s"))) || 1)), price: Math.max(0, num(fv(f, "p").replace(/\s/g, "").replace(",", ".")) || 0), allowance: allow, active: f.elements.ac.checked, message: (f.elements.msg.value.trim() && f.elements.msg.value.trim() !== DEF_MSG) ? f.elements.msg.value.trim() : null };
      if (isNew) await q(T("invite_types").insert({ ...row, event_id: S.eid })); else await q(T("invite_types").update(row).eq("id", id));
      await loadDoor(); },
    { del: isNew ? null : async () => { await q(T("invite_types").delete().eq("id", id)); await loadDoor(); } });
  allowEditor(f, x.allowance.length ? x.allowance : [{ kind: "any", qty: 1 }]);
  f.elements.wd.onchange = () => { f.querySelector("#wbox").hidden = !f.elements.wd.checked; };
  f.querySelector("[data-tg]")?.addEventListener("click", () => { closeSheet(); setTimeout(() => aSendTg(id), 100); });
  f.querySelector("[data-pdf]")?.addEventListener("click", () => { closeSheet(); setTimeout(() => aPdfBatch(id), 100); });
}
function aNewInv() {
  const ts = (S.door.itypes || []).filter((t) => t.active);
  if (!ts.length) return toast("Сначала создайте вариант приглашения");
  const nf = sheet("Новые приглашения", `<label>Вариант<select name="t">${opts(ts.map((t) => [t.id, `${t.name} · ${t.seats} мест`]), ts[0].id)}</select></label>
  <label>Кому — по одному в строке<textarea name="names" rows="5" placeholder="@nickname — отправлю в Telegram сам&#10;Айдана — просто имя, дам ссылку"></textarea></label>
  ${msgField(ts[0].message)}
  <p class="note">Если строка начинается с @ — это ник: бот сам пришлёт человеку PDF-приглашение с QR. Бот может написать только тому, кто хоть раз открывал @${esc(BOT_USERNAME)}; остальным приглашение появится в приложении, как только откроют бота, — для них покажу ссылку.</p><div class="note" id="st"></div>`,
    async (f) => { const t = ts.find((x) => x.id === fv(f, "t")), lines = f.elements.names.value.split("\n").map((s) => s.trim()).filter(Boolean).slice(0, 100);
      if (!t || !lines.length) return toast("Впишите хотя бы одного человека"), false; const st = f.querySelector("#st");
      const rows = await q(T("invitations").insert(lines.map((n) => { const nick = /^@/.test(n) ? n.replace(/^@+/, "").split(/\s+/)[0] : null;
        return { event_id: S.eid, type_id: t.id, type_name: t.name, price: t.price, allowance: t.allowance, seats: t.seats, holder_name: nick ? "@" + nick : n, holder_username: nick, created_by: meId() }; })).select());
      const nicks = rows.filter((r) => r.holder_username); let miss = rows.filter((r) => !r.holder_username), ok = 0;
      if (nicks.length) { try { const res = await sendTickets(nicks, "holder", (a, b) => (st.textContent = `Отправляю ${a} из ${b}…`), f.elements.msg.value); ok = cnt(res, "sent"); miss = miss.concat(nicks.filter((r) => res[r.id] !== "sent")); } catch (e) { toast(e.message || "Не получилось отправить"); miss = miss.concat(nicks); } }
      closeSheet(); await loadDoor();
      if (!miss.length) toast(`Отправлено в Telegram: ${ok}`);
      else setTimeout(() => sheet(`Ссылки · ${miss.length}`, `<p class="note">${ok ? `В Telegram отправлено: ${ok}. ` : ""}${miss.some((r) => r.holder_username) ? `Тем, кто с @, бот пока не может написать — они ещё не открывали @${esc(BOT_USERNAME)}. Приглашение появится у них в приложении само, как только откроют. ` : ""}Или отправьте ссылку сами:</p>${miss.map((x) => `<div><h3>${esc(x.holder_name)}</h3>${linkBlock(tkLink(x.code), `Приглашение на «${S.D.ev.name}»`)}</div>`).join("")}`, null), 400);
      return false; }, { saveText: "Создать и отправить" });
  nf.elements.t.onchange = () => { nf.elements.msg.value = ts.find((x) => x.id === nf.elements.t.value)?.message || DEF_MSG; };
}
function invLinks(rows) {
  sheet(`Ссылки · ${rows.length}`, `<p class="note">Отправьте каждому его ссылку. Позже она остаётся в списке «Выданные».</p>${rows.map((x) => `<div><h3>${esc(x.holder_name)}</h3>${linkBlock(tkLink(x.code), `Приглашение на «${S.D.ev.name}»`)}</div>`).join("")}`, null);
}
function aInvRow(id) {
  const i = (S.door.invs || []).find((x) => x.id === id); if (!i) return;
  const f = sheet(i.name || "Приглашение", `<p class="note">${esc(i.type)} · ${invStat(i)}${i.used ? ". Уже входили — записи в журнале входа останутся." : ""}</p>${linkBlock(tkLink(i.code), `Приглашение на «${S.D.ev.name}»`)}
  <div class="row2"><button type="button" class="btn" data-me>PDF мне в чат</button>${i.username ? '<button type="button" class="btn" data-hold>Отправить @' + esc(i.username) + "</button>" : ""}</div><div class="note" id="st"></div>`, null,
    { del: async () => { await q(T("invitations").delete().eq("id", id)); } });
  const go = (mode) => async (e) => { const b = e.target; b.disabled = true; try { const res = await sendTickets([{ ...i, holder_name: i.name, type_name: i.type, type_id: i.type_id }], mode, null, (S.door.itypes.find((t) => t.id === i.type_id) || {}).message);
    toast(res[i.id] === "sent" ? "Отправлено" : res[i.id] === "no_user" ? (mode === "holder" ? "Человек ещё не открывал бота — отправьте ссылку" : "Откройте бота и нажмите Start") : "Не получилось"); } catch (er) { toast(er.message || "Не получилось"); } b.disabled = false; };
  f.querySelector("[data-me]").onclick = go("me"); f.querySelector("[data-hold]")?.addEventListener("click", go("holder"));
}
async function aScanInv() {
  scanQR("Наведите на QR приглашения", async (v) => {
    let r, net = false;
    try { const x = await Promise.race([S.sb.rpc("door_invite_info", { p_code: v }), new Promise((_, no) => setTimeout(() => no(new Error("timeout")), 8000))]);
      if (x.error) { if (x.error.code) return toast(errText(x.error)); net = true; } else r = x.data; } catch { net = true; }
    if (net) {
      const c = invCode(v), ic = icGet(S.eid), x = ic?.m?.[c];
      if (!ic) return toast("Нет связи, а список приглашений на этот телефон не загружен — пропустить по QR нельзя");
      if (!x) return toast("Нет связи. Этого QR нет в списке приглашений мероприятия");
      r = { ok: true, code: c, event: S.eid, name: x.name, type: x.type, price: x.price, seats: x.seats, used: x.used, drink: x.drink, claimed: x.claimed, offline: true };
      r.left = x.seats - x.used - icPending(S.eid, c);
      return admitSheet(r);
    }
    if (!r?.ok) return toast(r?.error || "Это не приглашение");
    r.left -= icPending(S.eid, r.code);
    if (r.event !== S.eid) return toast("Приглашение на другое мероприятие");
    admitSheet(r);
  });
}
function admitSheet(r) {
  const d = S.door;
  if (r.left < 1) { haptic("error"); return sheet(r.name || "Приглашение", `<div class="empty">⛔ Все места по этому приглашению уже использованы.</div><p class="note">${esc(r.type)}${r.offline ? " · проверено по списку на телефоне (нет связи)" : ""}</p>`, null); }
  const f = sheet(r.name || "Приглашение", `${r.offline ? '<p class="note" style="color:#b07d00">📡 Нет связи — проверено по списку на телефоне. Проход отправится, когда появится интернет.</p>' : ""}<p class="note">${esc(r.type)} · осталось мест: <b>${r.left}</b> из ${r.seats}${r.drink ? " · 🍹 дринк каждому" : ""}${r.claimed ? "" : " · приглашение пока не принято в приложении"}</p>
  <div class="dq"><button type="button" class="btn" data-m="-1">−</button><b id="aq">${Math.min(r.left, 1)}</b><button type="button" class="btn" data-m="1">+</button></div>
  ${num(r.price) > 0 ? `<div class="dpay"><button type="button" class="btn p" data-pay="cash">Наличные</button><button type="button" class="btn" data-pay="card">Карта / Kaspi</button></div><div class="note" style="text-align:center">К оплате <b id="asum"></b></div>` : ""}`,
    async () => { const n = +f.querySelector("#aq").textContent, sum = num(r.price) * n, pay = f.dataset.pay || "cash";
      const op = { kind: "inv", cid: newId(), ev: S.eid, code: r.code, qty: n, cash: pay === "cash" ? sum : 0, card: pay === "card" ? sum : 0, at: new Date().toISOString(), tname: "Приглашение · " + (r.type || ""), drink: !!r.drink };
      const x = await doorCall(op);
      if (x.err) { toast(x.err); haptic("error"); return false; }
      if (x.net) { dqSet([...dqGet(), op]); closeSheet(); haptic("warning"); toast(`Нет связи — проход (${n}) записан на телефоне и отправится сам`); render(); return false; }
      const res = x.data; closeSheet(); haptic("success"); await loadDoor(); if (res.passes?.length && !r.claimed) doorQR(res.entry); else toast(`Пропущено: ${n}`); return false; }, { saveText: "Пропустить" });
  const upd = () => { const n = +f.querySelector("#aq").textContent, s = f.querySelector("#asum"); if (s) s.textContent = fmt(num(r.price) * n); };
  f.querySelectorAll("[data-m]").forEach((b) => (b.onclick = () => { const e = f.querySelector("#aq"); e.textContent = Math.min(r.left, Math.max(1, +e.textContent + +b.dataset.m)); upd(); }));
  f.querySelectorAll("[data-pay]").forEach((b) => (b.onclick = () => { f.dataset.pay = b.dataset.pay; f.querySelectorAll("[data-pay]").forEach((x) => x.classList.toggle("p", x === b)); }));
  upd();
}
/* ============================ PDF-приглашения и отправка в Telegram ============================ */
function jpegToPdf(jpeg, w, h, pw = 298, ph = 420) {
  const enc = new TextEncoder(), parts = [], offs = []; let len = 0;
  const push = (x) => { const b = typeof x === "string" ? enc.encode(x) : x; parts.push(b); len += b.length; };
  const obj = (n, body) => { offs[n] = len; push(`${n} 0 obj\n${body}\nendobj\n`); };
  push("%PDF-1.4\n");
  obj(1, "<< /Type /Catalog /Pages 2 0 R >>"); obj(2, "<< /Type /Pages /Kids [3 0 R] /Count 1 >>");
  obj(3, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pw} ${ph}] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>`);
  offs[4] = len; push(`4 0 obj\n<< /Type /XObject /Subtype /Image /Width ${w} /Height ${h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>\nstream\n`); push(jpeg); push("\nendstream\nendobj\n");
  const c = `q ${pw} 0 0 ${ph} 0 0 cm /Im0 Do Q`; obj(5, `<< /Length ${c.length} >>\nstream\n${c}\nendstream`);
  const xr = len; push("xref\n0 6\n0000000000 65535 f \n"); for (let n = 1; n <= 5; n++) push(String(offs[n]).padStart(10, "0") + " 00000 n \n");
  push(`trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xr}\n%%EOF`);
  const out = new Uint8Array(len); let p = 0; for (const b of parts) { out.set(b, p); p += b.length; } return out;
}
const bytesB64 = (u) => { let s = ""; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); return btoa(s); };
function wrapText(c, text, x, y, maxW, lh) {
  const words = String(text).split(/\s+/); let line = "";
  for (const w of words) { const t = line ? line + " " + w : w; if (c.measureText(t).width > maxW && line) { c.fillText(line, x, y); y += lh; line = w; } else line = t; }
  if (line) c.fillText(line, x, y); return y + lh;
}
async function ticketPdf(inv) {
  const W = 1050, H = 1500, cv = document.createElement("canvas"); cv.width = W; cv.height = H;
  const c = cv.getContext("2d"), FONT = "Inter, system-ui, -apple-system, 'Segoe UI', Arial, sans-serif";
  c.fillStyle = "#fff"; c.fillRect(0, 0, W, H); c.fillStyle = "#14110f"; c.fillRect(0, 0, W, 26);
  c.textAlign = "center"; c.fillStyle = "#14110f";
  c.font = `700 70px ${FONT}`; let y = wrapText(c, S.D.ev.name, W / 2, 140, W - 140, 80);
  c.font = `500 40px ${FONT}`; c.fillStyle = "#555"; if (S.D.ev.date) { c.fillText(fdate(S.D.ev.date), W / 2, y + 10); y += 70; }
  c.fillStyle = "#14110f"; c.font = `700 52px ${FONT}`; y = wrapText(c, inv.type, W / 2, y + 40, W - 140, 60);
  const name = inv.name || ""; if (name && !/^Приглашение №/.test(name)) { c.font = `500 42px ${FONT}`; c.fillStyle = "#333"; y = wrapText(c, name, W / 2, y + 6, W - 140, 52); }
  const svg = await (await qrLib()).toString("I:" + inv.code, { type: "svg", margin: 0, errorCorrectionLevel: "M", color: { dark: "#000000", light: "#ffffff" } });
  const img = new Image(); const url = URL.createObjectURL(new Blob([/xmlns=/.test(svg) ? svg : svg.replace("<svg", '<svg xmlns="http://www.w3.org/2000/svg" width="300" height="300"')], { type: "image/svg+xml" }));
  await new Promise((res, rej) => { img.onload = res; img.onerror = rej; img.src = url; }); URL.revokeObjectURL(url);
  const qs = 640, qy = Math.max(y + 20, 560); c.drawImage(img, (W - qs) / 2, qy, qs, qs);
  c.fillStyle = "#14110f"; c.font = `700 48px ${FONT}`; const seats = inv.seats || 1;
  c.fillText(seats === 1 ? "Проход на 1 человека" : `Проход на ${seats} чел.`, W / 2, qy + qs + 80);
  const cond = [num(inv.price) > 0 ? `Цена по приглашению: ${fmt(inv.price)} с человека` : "Вход свободный", (inv.allowance || []).length ? "🍹 Welcome-дринк при входе" : ""].filter(Boolean);
  c.font = `500 36px ${FONT}`; c.fillStyle = "#555"; cond.forEach((t, i) => c.fillText(t, W / 2, qy + qs + 140 + i * 50));
  c.font = `400 28px ${FONT}`; c.fillStyle = "#999"; c.fillText("№ " + inv.code + " · одно приглашение — один QR", W / 2, H - 50);
  const du = cv.toDataURL("image/jpeg", 0.92), bin = atob(du.slice(du.indexOf(",") + 1)), jpg = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) jpg[i] = bin.charCodeAt(i);
  return { b64: bytesB64(jpegToPdf(jpg, W, H)), file: ((n) => (/^Приглашение/.test(n) ? n : "Приглашение " + n) + ".pdf")((name || inv.code).replace(/[\\/:*?"<>|@]/g, "").trim() || inv.code) };
}
const invNorm = (r) => ({ id: r.id, code: r.code, name: r.holder_name ?? r.name, type: r.type_name ?? r.type, seats: r.seats, price: r.price, allowance: r.allowance || (S.door.itypes || []).find((t) => t.id === (r.type_id))?.allowance || [] });
const DEF_MSG = "Вас пригласили на «{событие}», {дата}.\nПокажите QR на входе.";
const msgField = (v) => `<label>Текст сообщения гостю<textarea name="msg" rows="3">${esc(v || DEF_MSG)}</textarea></label><p class="note">Можно использовать: {имя}, {событие}, {дата}. К сообщению прикладывается PDF и кнопка «Открыть приглашение».</p>`;
async function sendTickets(rows, mode, onProg, text) {
  const res = {}; const list = rows.map(invNorm);
  for (let i = 0; i < list.length; i += 3) {
    const chunk = list.slice(i, i + 3), items = [];
    for (const r of chunk) { const p = await ticketPdf(r); items.push({ id: r.id, pdf: p.b64, file: p.file }); }
    const r = await fetch(SUPABASE_URL + "/functions/v1/tickets", { method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + S.token, apikey: SUPABASE_ANON_KEY }, body: JSON.stringify({ mode, items, text }) });
    const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || "Не получилось отправить");
    Object.assign(res, j.results); onProg && onProg(Math.min(i + 3, list.length), list.length);
  }
  return res;
}
const cnt = (res, k) => Object.values(res).filter((v) => v === k).length;
function aPdfBatch(typeId) {
  const t = S.door.itypes.find((x) => x.id === typeId); if (!t) return;
  const f = sheet(`PDF · ${t.name}`, `<p class="note">Каждое приглашение — отдельный PDF с QR. Файлы придут вам в чат с ботом @${esc(BOT_USERNAME)}, оттуда их можно пересылать гостям. Один билет на ${t.seats} ${t.seats === 1 ? "человека" : "чел."}.</p>
  <label>Сколько приглашений<input name="n" inputmode="numeric" value="10"></label>
  <label>Имена по строке (необязательно — иначе «Приглашение №1…»)<textarea name="names" rows="4" placeholder="Айдана&#10;Тимур"></textarea></label><div class="note" id="st"></div>`,
    async (f) => { const names = f.elements.names.value.split("\n").map((s) => s.trim()).filter(Boolean);
      const n = names.length || Math.min(100, Math.max(1, Math.round(num(fv(f, "n"))) || 1)), st = f.querySelector("#st");
      const base = (S.door.invs || []).filter((i) => i.type_id === t.id).length;
      const rows = await q(T("invitations").insert(Array.from({ length: n }, (_, i) => ({ event_id: S.eid, type_id: t.id, type_name: t.name, price: t.price, allowance: t.allowance, seats: t.seats, holder_name: names[i] || `Приглашение №${base + i + 1}`, created_by: S.me.id }))).select());
      try { const res = await sendTickets(rows, "me", (a, b) => (st.textContent = `Готово ${a} из ${b}…`));
        closeSheet(); await loadDoor(); const ok = cnt(res, "sent");
        if (!ok) sheet("Не отправилось", `<p class="note">Приглашения созданы (${rows.length}), но PDF не ушли в чат. Откройте бота @${esc(BOT_USERNAME)}, нажмите «Start» и повторите: файлы можно отправить из списка «Выданные».</p>`, null);
        else toast(`PDF отправлены в чат с ботом: ${ok}`);
      } catch (e) { closeSheet(); await loadDoor(); toast(e.message || "Не получилось"); } return false; }, { saveText: "Создать и отправить PDF" });
}
function aSendTg(typeId) {
  const t = S.door.itypes.find((x) => x.id === typeId); if (!t) return;
  sheet(`В Telegram · ${t.name}`, `<p class="note">Впишите ники, по одному в строке. Приглашение с QR (PDF) придёт человеку в личку от бота @${esc(BOT_USERNAME)}. Если человек ещё не открывал бота — приглашение появится у него само, как только откроет, а вы получите ссылку.</p>
  <label>Ники в Telegram<textarea name="u" rows="4" placeholder="@nickname&#10;@another"></textarea></label>${msgField(t.message)}<div class="note" id="st"></div>`,
    async (f) => { const nicks = [...new Set(f.elements.u.value.split(/[\n,;\s]+/).map((s) => s.trim().replace(/^@+/, "")).filter(Boolean))].slice(0, 50);
      if (!nicks.length) return toast("Впишите хотя бы один ник"), false; const st = f.querySelector("#st");
      const rows = await q(T("invitations").insert(nicks.map((u) => ({ event_id: S.eid, type_id: t.id, type_name: t.name, price: t.price, allowance: t.allowance, seats: t.seats, holder_name: "@" + u, holder_username: u, created_by: S.me.id }))).select());
      try { const res = await sendTickets(rows, "holder", (a, b) => (st.textContent = `Отправляю ${a} из ${b}…`), f.elements.msg.value);
        closeSheet(); await loadDoor();
        const miss = rows.filter((r) => res[r.id] !== "sent");
        if (!miss.length) toast(`Отправлено: ${rows.length}`);
        else sheet(`Отправлено ${rows.length - miss.length} из ${rows.length}`, `<p class="note">Этим людям бот пока не может написать (они ещё не открывали @${esc(BOT_USERNAME)}). Приглашение появится у них в приложении само, как только откроют бота. Или отправьте ссылку сами:</p>${miss.map((x) => `<div><h3>${esc(x.holder_name)}</h3>${linkBlock(tkLink(x.code), `Приглашение на «${S.D.ev.name}»`)}</div>`).join("")}`, null);
      } catch (e) { closeSheet(); await loadDoor(); toast(e.message || "Не получилось"); } return false; }, { saveText: "Отправить" });
}
/* гость: мои приглашения */
async function openInviteSheet(id) {
  const i = (S.home?.invites || []).find((x) => x.id === id); if (!i) return;
  const svg = await (await qrLib()).toString("I:" + i.code, { type: "svg", margin: 1, errorCorrectionLevel: "M" });
  const f = sheet(i.name || "Приглашение", `<p class="note">${esc(i.event || "")}${i.date ? " · " + fdate(i.date) : ""}<br>${esc(i.type)} · ${i.left === 1 ? "проход на 1 человека" : `осталось мест: ${i.left} из ${i.seats}`}${num(i.price) ? ` · по ${fmt(i.price)}` : ""}${i.drink ? " · 🍹 дринк каждому" : ""}</p>
  <div class="qr">${svg}</div><p class="note" style="text-align:center">Покажите QR кассиру на входе.</p>
  ${i.left > 1 || (i.left === 1 && i.seats > 1) ? `<div><h3>Поделиться местами</h3><label>Сколько мест отдать<input name="n" inputmode="numeric" value="1"></label><label>Имя гостя (необязательно)<input name="g" placeholder="Например, Тимур"></label><p class="note">У вас останется на столько мест меньше. Гость получит свою ссылку и свой QR.</p></div>` : ""}`,
    i.left >= 1 && i.left > 0 && (i.left > 1 || i.seats > 1) ? async (f) => { const code = await rpc("invite_share", { p_id: i.id, p_qty: Math.max(1, Math.round(num(fv(f, "n"))) || 1), p_name: fv(f, "g") });
      setTimeout(() => sheet("Ссылка для гостя", linkBlock(tkLink(code), `Тебя пригласили на «${i.event}»`), null), 400); } : null, { saveText: "Создать ссылку для гостя" });
  return f;
}
/* ============================ заявки, склад мероприятия, раздача, отчёт баров ============================ */
const RQ_ST = { draft: "черновик", approved: "утверждена", received: "принята" };
const boxOf = (p) => (num(p?.box_qty) > 1 ? num(p.box_qty) : 0);
const unitsText = (n, p) => { const b = boxOf(p); return `${fq(n)} ${unitWord(p)}${b && n >= b ? ` (${Math.floor(n / b)} кор.${n % b ? " + " + fq(n % b) : ""})` : ""}`; };
const rqLines = (id) => (S.D.rl || []).filter((l) => l.request_id === id && !l.extra);
const rqOf = (id) => (S.D.reqs || []).find((r) => r.id === id);
const poolOf = (pid) => (S.D.pool || []).find((x) => x.product_id === pid);
const poolLeft = (x) => ({ wh: num(x.got_wh) - num(x.d_wh), buy: num(x.got_buy) - num(x.d_buy), free: num(x.got_free) - num(x.d_free) });
const poolRest = (x) => { const l = poolLeft(x); return l.wh + l.buy + l.free; };
const stockOf = (pid) => num((S.rqStock?.full || []).find((r) => r.product_id === pid)?.bottles);
const openOf = (pid) => (S.rqStock?.open || []).filter((o) => o.product_id === pid && o.status === "stock");
const openTxt = (pid) => { const o = openOf(pid); return o.length ? ` · открытых: ${o.map((x) => "№" + x.number + " " + fq(x.ml) + " мл").join(", ")}` : ""; };
const opNums = (l) => (l.open_nums || []).map(Number);
const opTxt = (l) => { const ns = opNums(l); if (!ns.length) return ""; const all = S.rqStock?.open || []; return "открытые " + ns.map((n) => { const o = all.find((x) => Number(x.number) === n); return "№" + n + (o ? " (" + fq(o.ml) + " мл)" : ""); }).join(", "); };
const whTxt = (l, p) => [num(l.take) > 0 ? unitsText(num(l.take), p) : "", opTxt(l)].filter(Boolean).join(" + ");
const openChips = (l) => { const sel = new Set(opNums(l)), av = openOf(l.product_id); sel.forEach((n) => { if (!av.some((o) => Number(o.number) === n)) av.push({ number: n, ml: "" }); });
  return av.length ? `<div class="note" style="margin-top:6px">Открытые бутылки со склада — отметьте, какие берём:</div><div class="chips" style="margin:4px 0 8px">${av.map((o) => `<button type="button" class="chip${sel.has(Number(o.number)) ? " on" : ""}" data-on="${o.number}">№${o.number}${o.ml !== "" ? " · " + fq(o.ml) + " мл" : ""}</button>`).join("")}</div>` : ""; };
const chipToggle = (f) => f.addEventListener("click", (e) => { const c = e.target.closest("[data-on]"); if (c) c.classList.toggle("on"); });
const readOpen = (row) => [...row.querySelectorAll("[data-on].on")].map((c) => num(c.dataset.on));
// ввод количества: число + (бутылки | коробки)
const qtyIn = (name, p, val) => `<div class="g3" style="grid-template-columns:1fr${boxOf(p) ? " 1fr" : ""}"><input data-f="${name}" inputmode="decimal" placeholder="0" value="${val ? esc(fq(val).replace(/\s/g, "")) : ""}" aria-label="Количество">${boxOf(p) ? `<select data-u="${name}" aria-label="Единица">${unitOpts(p, "u")}</select>` : ""}</div>`;
const readQty = (root, name, p) => { const inp = root.querySelector(`[data-f="${name}"]`); if (!inp) return 0; const n = num(inp.value), u = root.querySelector(`[data-u="${name}"]`)?.value; return u === "box" ? n * boxOf(p) : n; };
const rqSup = () => (S.view === "event" && S.rqId && rqOf(S.rqId)?.supplier_id) || null;
function reqRow() {
  return `<div class="ln" style="display:grid;gap:6px;padding:10px 0;border-top:1px solid var(--line)"><div class="g3" style="grid-template-columns:1fr auto"><select data-f="p" aria-label="Позиция"><option value="">— выберите позицию —</option>${prodOpts((p) => p.group_name !== "Коктейль" && (!rqSup() || p.supplier_id === rqSup()))}</select><button type="button" class="btn s d rm" aria-label="Убрать">✕</button></div><div data-f="qbox"></div></div>`;
}
function bindReqRows(f, onReady) {
  const box = f.querySelector("#lines");
  const setRow = (row) => { const p = prod(row.querySelector("[data-f=p]").value); row.querySelector("[data-f=qbox]").innerHTML = p ? qtyIn("q", p, 0) : ""; };
  const add = () => { box.insertAdjacentHTML("beforeend", reqRow()); return box.lastElementChild; };
  box.addEventListener("change", (e) => { const row = e.target.closest(".ln"); if (row && e.target.dataset.f === "p") setRow(row); });
  box.addEventListener("click", (e) => { if (e.target.classList.contains("rm")) { e.target.closest(".ln").remove(); if (!box.children.length) add(); } });
  f.querySelector("#addLine").onclick = add; add(); onReady?.(add, setRow);
}
const readReqRows = (f) => [...f.querySelectorAll("#lines .ln")].map((row) => { const p = prod(row.querySelector("[data-f=p]").value); const n = p ? readQty(row, "q", p) : 0; return p && n > 0 ? { p, n } : null; }).filter(Boolean);

/* ----- вкладка «Заявки» ----- */
function eReq(pm) {
  const D = S.D, r = S.rqId && rqOf(S.rqId);
  if (r) return eReqOne(pm, r);
  const open = (D.reqs || []).filter((x) => x.status !== "received"), done = (D.reqs || []).length - open.length;
  const list = open.map((x) => { const ls = rqLines(x.id); return swD("req", x.id, `<div class="it" data-a="reqOpen" data-id="${x.id}"><span class="l"><b>${esc(x.title)}</b><small>${ls.length} поз.${x.supplier_id ? " · " + esc(supName(x.supplier_id)) : ""} · ${esc(nm(x.created_by))} · ${ftime(x.created_at)}</small></span><span class="r"><span class="pill${x.status === "approved" ? " w" : ""}">${RQ_ST[x.status]}</span></span></div>`); }).join("");
  return `<div class="row2"><button class="btn p" data-a="newReq">+ Новая заявка</button><button class="btn" data-a="priceUp">📥 Прайс поставщика</button></div>
  <div class="box"><h2>Заявки в работе</h2>${list || '<div class="empty">Непринятых заявок нет. Составьте новую или возьмите за основу прошлую.</div>'}</div>
  ${done ? `<p class="note" style="padding:0 4px">Принятых заявок: ${done} — они во вкладке «Склад».</p>` : ""}`;
}
function eWhs(pm) {
  const D = S.D, r = S.rqId && rqOf(S.rqId); if (r?.status === "received") return eReqOne(pm, r);
  const pool = (D.pool || []).filter((x) => prod(x.product_id)), got = (D.reqs || []).filter((x) => x.status === "received");
  const dist = D.bars.map((b) => { const by = {}; for (const m of D.moves.filter((m) => m.bar_id === b.id && m.kind === "in" && !m.open_bottle_id)) by[m.product_id] = (by[m.product_id] || 0) + num(m.bottles || 0);
    const xs = Object.entries(by).filter(([, n]) => n > 0); return `<div class="it st"><span class="l"><b>${esc(b.name)}</b><small>${xs.length ? xs.map(([pid, n]) => `${esc(pShort(prod(pid)))} ${fq(n)}`).join(" · ") : "пока ничего не выдано"}</small></span></div>`; }).join("");
  return `<div class="box"><h2>Склад мероприятия</h2>${pool.length ? pool.map((x) => { const p = prod(x.product_id), l = poolLeft(x), g = num(x.got_wh) + num(x.got_buy) + num(x.got_free), d = num(x.d_wh) + num(x.d_buy) + num(x.d_free);
    return `<div class="it st"><span class="l">${esc(pShort(p))}<small>принято ${unitsText(g, p)} · роздано ${fq(d)} · фри ${fq(x.got_free)}</small></span><span class="r"><b>${fq(l.wh + l.buy + l.free)}</b> ${unitWord(p)}${l.free > 0 ? `<small>купл. ${fq(l.wh + l.buy)} · фри ${fq(l.free)}</small>` : ""}${poolRest(x) > 0 ? ` <button class="btn s" data-a="poolDist" data-id="${p.id}">На бар</button>` : ""}</span></div>`; }).join("")
    : '<div class="empty">Появится после приёмки заявки (вкладка «Заявки» → заявка → «Принять товар»).</div>'}</div>
  ${D.bars.length ? `<div class="box"><h2>Распределение по барам</h2>${dist}<p class="note">Выдать на бар — кнопка «На бар» у позиции склада.</p></div>` : ""}
  ${got.length ? `<div class="box"><h2>Принятые заявки</h2>${got.map((x) => `<div class="it" data-a="reqOpen" data-id="${x.id}"><span class="l"><b>${esc(x.title)}</b><small>принята ${ftime(x.received_at || x.created_at)}</small></span><span class="r"><span class="pill g">принята</span></span></div>`).join("")}</div>` : ""}`;
}
function eBMenu(pm) {
  const D = S.D;
  return `<div class="box"><div class="bh"><h2>Бары</h2><button class="lnk" data-a="editBar">+ Бар</button></div>${D.bars.map((b) => `<div class="it" data-a="editBar" data-id="${b.id}"><span class="l"><b>${esc(b.name)}</b><small>${barSt(b).t}</small></span><span class="r">›</span></div>`).join("") || '<div class="empty">Баров пока нет</div>'}</div>
  <h2 style="margin:16px 4px 6px">Меню</h2>${ePrices(pm)}`;
}
/* ----- работа: старт, закрытие баров, остатки ----- */
// мероприятие закрыто, когда по всем барам подтверждены остатки и внесена касса
const evClosed = () => { const D = S.D; return !!D?.bars.length && D.bars.every((b) => bcOf(b.id)?.confirmed_at && D.income.some((x) => x.kind === "bar" && x.bar_id === b.id)); };
const barClosed = (b) => !!b.closed_at || phaseOf("bars") === "done";
function barSt(b) { const bc = bcOf(b.id);
  return bc?.confirmed_at ? { t: "остатки подтверждены", c: "g" } : bc?.submitted_at ? { t: "остатки сданы, ждут подтверждения", c: "w" } : barClosed(b) ? { t: "закрыт — внесите остатки", c: "w" } : phaseOf("bars") === "live" ? { t: "работает", c: "g" } : { t: "не начат", c: "" }; }
function eWork(pm) {
  const D = S.D, ph = phaseOf("bars"), e = D.ev;
  const top = ph === "new" ? `<button class="btn p w" data-a="phase" data-id="bars:start">▶ Начать мероприятие</button><p class="note">Бармены смогут выдавать фри-дринки и вносить поступления.</p>`
    : ph === "live" ? `<div class="it st"><span class="l"><b>Мероприятие идёт</b><small>начато ${ftime(e.bars_started_at)}</small></span></div><button class="btn d w" data-a="phase" data-id="bars:end">■ Закончить мероприятие (закрыть все бары)</button>`
    : evClosed() ? `<div class="it st"><span class="l"><b>Мероприятие закрыто ✅</b><small>остатки подтверждены и кассы внесены по всем барам · финальный отчёт во вкладке «Отчёт»</small></span></div>`
    : `<div class="it st"><span class="l"><b>Мероприятие закончено</b><small>${ftime(e.bars_ended_at)} · внесите остатки и кассы по всем барам — тогда мероприятие закроется</small></span></div>`;
  return `<div class="box">${top}</div>
  <button class="btn w" data-a="scan" style="margin-bottom:12px">🎟 Фри-дринки / QR</button>
  ${D.bars.map((b) => { const st = barSt(b), bc = bcOf(b.id), R = barReport(b), cl = barClosed(b);
    return `<div class="box"><div class="bh"><h2>${esc(b.name)}</h2><span class="pill ${st.c}">${st.t}</span></div>
    <p class="note" style="margin-top:0">Принято ${fmt(R.inCost)} (себест.) · фри-дринков ${R.reds} · касса ${R.cash ? fmt(R.cash) : "не внесена"}</p>
    <div class="row2">${ph === "live" && !b.closed_at ? `<button class="btn" data-a="barClose" data-id="${b.id}">Закрыть бар</button>` : ""}
      ${cl && !bc?.confirmed_at ? `<button class="btn${bc?.submitted_at ? "" : " p"}" data-a="barLeft" data-id="${b.id}">Внести остатки</button>` : ""}
      ${cl && !bc?.confirmed_at ? `<button class="btn${bc?.submitted_at ? " p" : ""}" data-a="barConfirm" data-id="${b.id}">Подтвердить остатки</button>` : ""}
      ${bc?.confirmed_at ? `<button class="btn" data-a="barReopen" data-id="${b.id}">Вернуть на доработку</button>` : ""}
      ${b.closed_at && ph === "live" && !bc?.submitted_at ? `<button class="lnk" data-a="barOpen" data-id="${b.id}">Открыть снова</button>` : ""}</div>
    ${cl ? `<div style="margin-top:10px;border-top:1px solid var(--line);padding-top:8px"><div class="bh"><b>Касса бара</b><button class="lnk" data-a="addInc" data-id="bar:${b.id}">+ Касса</button></div>
      ${D.income.filter((x) => x.kind === "bar" && x.bar_id === b.id).map((x) => `<div class="it" data-a="editInc" data-id="${x.id}"><span class="l">${esc(x.title || "Касса")}<small>нал ${fmt(x.cash)} · безнал ${fmt(x.card)}</small></span><span class="r">${fmt(incVal(x))}</span></div>`).join("") || '<p class="note" style="margin:4px 0">Касса ещё не внесена — наличные и безнал.</p>'}</div>`
      : '<p class="note">Остатки и кассу можно внести после закрытия бара или окончания мероприятия.</p>'}</div>`; }).join("") || '<div class="box"><div class="empty">Добавьте бары во вкладке «Подготовка → Бары и меню»</div></div>'}`;
}
function aBarClose(id) { const b = S.D.bars.find((x) => x.id === id);
  sheet(`Закрыть «${b.name}»?`, "<p>Бар перестанет работать: дальше — пересчёт и внесение остатков. Остальные бары продолжают работу.</p>", async () => { await q(T("bars").update({ closed_at: new Date().toISOString() }).eq("id", id)); toast("Бар закрыт — внесите остатки"); }, { saveText: "Закрыть бар" }); }
async function aBarOpen(id) { await q(T("bars").update({ closed_at: null }).eq("id", id)); await reload(); }
function aBarLeft(id) { S.barId = id; aBarCount(); }
/* ----- отчёты ----- */
function eROnl(pm) {
  const D = S.D, reps = D.bars.map(barReport), tot = (k) => reps.reduce((s, R) => s + num(R[k]), 0);
  const byP = {}; for (const r of D.reds) byP[r.product_id] = (byP[r.product_id] || 0) + 1;
  return `${kpis([["Принято на бары (себест.)", fmt(tot("inCost"))], ["Фри-дринков выдано", String(D.reds.length)], ["Касса внесена", fmt(tot("cash"))], ["Бесплатно (себест.)", fmt(tot("freeCost"))]])}
  <div class="box"><h2>По барам</h2><table><thead><tr><th>Бар</th><th class="n">Принято</th><th class="n">Фри</th><th class="n">Касса</th></tr></thead><tbody>${reps.map((R) => `<tr><td>${esc(R.b.name)}<br><small class="mut">${barSt(R.b).t}</small></td><td class="n">${fmt(R.inCost)}</td><td class="n">${R.reds}</td><td class="n">${R.cash ? fmt(R.cash) : "—"}</td></tr>`).join("")}</tbody></table></div>
  <div class="box"><h2>Фри-дринки</h2>${Object.keys(byP).length ? Object.entries(byP).sort((a, b) => b[1] - a[1]).map(([pid, n]) => `<div class="it st"><span class="l">${esc(pShort(prod(pid)))}<small>${D.bars.map((b) => { const k = D.reds.filter((r) => r.product_id === pid && r.bar_id === b.id).length; return k ? `${esc(b.name)} ${k}` : ""; }).filter(Boolean).join(" · ")}</small></span><span class="r">${n}</span></div>`).join("") : '<div class="empty">Пока не выдавали</div>'}</div>`;
}
function eRFin(pm) {
  const D = S.D, sel = S.rfBar && D.bars.some((b) => b.id === S.rfBar) ? S.rfBar : "all", bars = sel === "all" ? D.bars : D.bars.filter((b) => b.id === sel);
  const reps = bars.map(barReport), ids = new Set(bars.map((b) => b.id)), inc = D.income.filter((x) => x.kind === "bar" && ids.has(x.bar_id));
  const cash = inc.reduce((s, x) => s + num(x.cash), 0), card = inc.reduce((s, x) => s + num(x.card), 0), fact = reps.reduce((s, R) => s + R.cash, 0);
  const all = reps.length && reps.every((R) => R.all && R.priced), exp = reps.reduce((s, R) => s + R.exp, 0), diff = fact - exp, pct = exp ? (diff / exp) * 100 : 0;
  const P = {}; for (const R of reps) for (const { r, p, pour } of R.lines) { const x = P[r.pid] || (P[r.pid] = { p, pour, sold: 0, left: 0, ret: 0, cnt: true }); if (!r.counted) x.cnt = false;
    const bt = (v) => (pour ? v / num(p.bottle_ml) : v); x.sold += num(r.portions); x.left += bt(r.toStock + r.open); x.ret += bt(r.ret); }
  const ps = Object.values(P).sort((a, b) => GROUPS.indexOf(a.p.group_name) - GROUPS.indexOf(b.p.group_name) || a.p.name.localeCompare(b.p.name));
  const cell = (x, k) => (x.cnt ? fq(Math.round(x[k] * 100) / 100) : "—");
  const tbl = ps.length ? `<div style="overflow-x:auto"><table style="min-width:${120 + ps.length * 86}px"><thead><tr><th></th>${ps.map((x) => `<th class="n" style="white-space:normal;min-width:80px">${esc(pShort(x.p))}</th>`).join("")}</tr></thead><tbody>
    <tr><td><b>Продано</b><br><small class="mut">порц. / шт</small></td>${ps.map((x) => `<td class="n">${cell(x, "sold")}</td>`).join("")}</tr>
    <tr><td><b>Остатки</b><br><small class="mut">бут. / шт</small></td>${ps.map((x) => `<td class="n">${cell(x, "left")}</td>`).join("")}</tr>
    <tr><td><b>Возврат</b><br><small class="mut">бут. / шт</small></td>${ps.map((x) => `<td class="n">${cell(x, "ret")}</td>`).join("")}</tr></tbody></table></div>` : '<div class="empty">Товар на бары ещё не выдавали</div>';
  return `<nav class="tabs"><button class="tab${sel === "all" ? " on" : ""}" data-a="rfBar" data-id="all">Общий</button>${D.bars.map((b) => `<button class="tab${sel === b.id ? " on" : ""}" data-a="rfBar" data-id="${b.id}">${esc(b.name)}</button>`).join("")}</nav>
  ${kpis([["Касса безнал", fmt(card)], ["Касса нал", fmt(cash)]])}
  <div class="box"><h2>Товар</h2>${tbl}<p class="note">Продано — порциями (разливное) или штуками. Остатки — что ушло на склад и в открытых бутылках, в бутылках.</p></div>
  ${payBox(D.moves.filter((m) => ids.has(m.bar_id)))}
  <div class="box"><h2>Выручка</h2><div class="it st"><span class="l">Ожидаемая (по продажам и меню)</span><span class="r">${all ? fmt(exp) : "—"}</span></div><div class="it st"><span class="l">Фактическая (касса)</span><span class="r">${fmt(fact)}</span></div>
    <div class="it st"><span class="l"><b>${!all ? "Недостача / избыток" : diff < 0 ? "Недостача" : "Избыток"}</b></span><span class="r" style="color:${!all ? "inherit" : Math.abs(pct) <= 3 ? "var(--ok)" : "var(--warn)"}"><b>${all ? `${diff < 0 ? "−" : "+"}${fmt(Math.abs(diff))} · ${fq(Math.round(Math.abs(pct) * 10) / 10)}%` : "—"}</b></span></div>
    ${all ? "" : '<p class="note rest">Посчитается, когда по всем позициям внесены остатки и у всех есть цена в меню.</p>'}</div>`;
}
function eReqOne(pm, r) {
  const D = S.D, ls = rqLines(r.id), st = r.status, sel = (S.rqSel ||= new Set());
  const head = `<div class="bh"><button class="lnk" data-a="reqBack">‹ Все заявки</button><span class="pill${st === "received" ? " g" : st === "approved" ? " w" : ""}">${RQ_ST[st]}</span></div><div class="head" style="padding-top:0"><h1 style="font-size:20px">${esc(r.title)}</h1></div>`;
  if (st === "draft") return `${head}<div class="box"><div class="bh"><h2>Позиции</h2><button class="lnk" data-a="reqAdd">+ Добавить</button></div>${ls.map((l) => { const p = prod(l.product_id); return `<div class="it" data-a="reqEditLine" data-id="${l.id}"><span class="l">${esc(pShort(p))}<small>${esc(p?.group_name || "")}</small></span><span class="r">${p ? unitsText(num(l.qty), p) : fq(l.qty)}</span></div>`; }).join("") || '<div class="empty">Добавьте позиции и количество (кейсами или штучно).</div>'}</div>
  <button class="btn p w" data-a="reqApprove"${ls.length ? "" : " disabled"}>Утвердить заявку</button><button class="lnk" data-a="reqDel" data-id="${r.id}">Удалить заявку</button>`;
  const whL = ls.filter((l) => num(l.take) > 0 || opNums(l).length), buyL = ls.filter((l) => num(l.qty) - num(l.take) > 0);
  const lst = (title, list, kind, qf) => `<div class="box"><div class="bh"><h2>${title}</h2><span class="note">${list.length} поз.</span></div>${list.map((l) => { const p = prod(l.product_id); return `<div class="it st"><label class="l" style="display:flex;gap:10px;align-items:center"><input type="checkbox" data-sel="${kind}:${l.id}"${sel.has(kind + ":" + l.id) ? " checked" : ""}><span>${esc(pShort(p))}</span></label><span class="r">${kind === "wh" ? whTxt(l, p) : unitsText(qf(l), p)}</span></div>`; }).join("") || '<div class="empty">Пусто</div>'}
    <div class="row2"><button class="btn s" data-a="reqSend" data-id="${kind}:text">Текст в Telegram</button><button class="btn s" data-a="reqSend" data-id="${kind}:pdf">PDF в Telegram</button></div><p class="note">Отметьте галочками нужное — уйдут только они. Без галочек уходит весь список.</p></div>`;
  const stk = ls.map((l) => { const p = prod(l.product_id), have = stockOf(l.product_id);
    return `<div class="it st"><span class="l">${esc(pShort(p))}<small>заказано ${unitsText(num(l.qty), p)} · на складе ${p ? unitsText(have, p) : fq(have)}${openTxt(l.product_id)}</small></span><span class="r">${st === "approved" ? `<button class="btn s" data-a="reqTake" data-id="${l.id}">${p ? whTxt(l, p) || "0" : fq(l.take)}</button>` : whTxt(l, p) || "0"}</span></div>`; }).join("");
  const rec = ls.concat((D.rl || []).filter((l) => l.request_id === r.id && l.extra));
  const hasWh = ls.some((l) => stockOf(l.product_id) > 0 || openOf(l.product_id).length || num(l.take) > 0);
  return `${head}${hasWh ? `<div class="box"><div class="bh"><h2>Остатки по складу</h2><span class="note">нажмите, чтобы изменить «со склада»</span></div>${stk}</div>` : '<p class="note" style="padding:0 4px 8px">На складе этих позиций нет — всё идёт в закуп.</p>'}
  ${hasWh ? lst("Заявка на склад", whL, "wh", (l) => num(l.take)) : ""}${lst("Заявка на закуп", buyL, "buy", (l) => num(l.qty) - num(l.take))}
  ${st === "received" ? `<div class="box"><h2>Принято</h2>${rec.map((l) => { const p = prod(l.product_id); return `<div class="it st"><span class="l">${esc(pShort(p))}${l.extra ? ' <span class="pill g">фри</span>' : ""}<small>со склада ${fq(l.got_wh)} · закуплено ${fq(l.got_buy)}${num(l.got_free) ? " · фри " + fq(l.got_free) : ""}</small></span></div>`; }).join("")}</div>` : ""}
  <button class="btn p w" data-a="reqReceive" data-id="${r.id}">${st === "received" ? "Исправить приёмку" : "Принять товар на мероприятие"}</button>
  ${st === "approved" ? `<button class="lnk" data-a="reqDraft" data-id="${r.id}">Вернуть в черновик</button>` : ""}<button class="lnk" data-a="reqDel" data-id="${r.id}">Удалить заявку</button>`;
}
async function reqOpen(id) {
  S.rqId = id; S.rqSel = new Set(); const r = rqOf(id);
  if (r && r.status !== "draft") S.rqStock = await rpc("warehouse_stock", { p_wh: await rpc("event_warehouse", { p_event: S.D.ev.id }) });
  render();
}
async function aNewReq() {
  const D = S.D, P = S.P; let old = [];
  try { old = await q(T("requests").select("id,title,event_id,created_at").in("event_id", P.events.map((e) => e.id)).order("created_at", { ascending: false }).limit(30)); } catch {}
  const evn = (id) => P.events.find((e) => e.id === id)?.name || "";
  sheet("Новая заявка", `<label>Название<input name="t" required value="Заявка · ${esc(D.ev.name)}"></label>
  <label>Поставщик<select name="s"><option value="">Все поставщики</option>${opts(S.cat.suppliers.filter((x) => !x.is_warehouse).map((x) => [x.id, x.name]))}</select></label>
  <label>Взять за основу<select name="from"><option value="">— с нуля —</option>${old.map((x) => `<option value="${x.id}">${esc(x.title)} · ${esc(evn(x.event_id))}</option>`).join("")}</select></label>
  <p class="note">Из прошлой заявки подтянутся позиции и количество — их можно поменять. Если выбран поставщик — только его позиции.</p>`, async (f) => {
    const t = fv(f, "t") || "Заявка", from = fv(f, "from"), sid = fv(f, "s") || null;
    const [r] = await q(T("requests").insert({ event_id: D.ev.id, title: t, created_by: S.me.id, supplier_id: sid }).select());
    if (from) { const src = await q(T("request_lines").select("product_id,qty").eq("request_id", from).eq("extra", false)), ok = (l) => num(l.qty) > 0 && (!sid || prod(l.product_id)?.supplier_id === sid);
      if (src.some(ok)) await q(T("request_lines").insert(src.filter(ok).map((l) => ({ request_id: r.id, product_id: l.product_id, qty: l.qty })))); }
    S.rqId = r.id; S.rqSel = new Set();
  }, { saveText: "Создать" });
}
function aReqAdd() {
  const r = rqOf(S.rqId); if (!r) return;
  const f = sheet("Позиции заявки", `<p class="note">Выберите позицию и количество — бутылками (штуками) или коробками. Нет в списке? Создайте позицию в каталоге и вернитесь.</p><div id="lines"></div><button type="button" class="btn s" id="addLine">+ Ещё позиция</button>
  <button type="button" class="lnk" id="newProd">+ Новая позиция в каталоге</button>`, async (f) => {
    const rows = readReqRows(f); if (!rows.length) return toast("Ничего не выбрано"), false;
    const have = rqLines(r.id);
    for (const { p, n } of rows) { const ex = have.find((l) => l.product_id === p.id);
      if (ex) await q(T("request_lines").update({ qty: num(ex.qty) + n }).eq("id", ex.id)); else await q(T("request_lines").insert({ request_id: r.id, product_id: p.id, qty: n })); }
  }, { saveText: "Добавить" });
  bindReqRows(f);
  f.querySelector("#newProd").onclick = () => { closeSheet(); aEditProduct(); };
}
function aReqEditLine(id) {
  const l = (S.D.rl || []).find((x) => x.id === id), p = l && prod(l.product_id); if (!p) return;
  const f = sheet(pShort(p), `<label>Количество, ${unitWord(p)}<input name="q" inputmode="decimal" value="${esc(l.qty)}"></label>${boxOf(p) ? `<p class="note">В коробке ${boxOf(p)} ${unitWord(p)}. Сейчас: ${unitsText(num(l.qty), p)}</p>` : ""}`,
    async (f) => { const n = num(fv(f, "q")); if (n <= 0) return toast("Укажите количество"), false; await q(T("request_lines").update({ qty: n, take: Math.min(num(l.take), n) }).eq("id", id)); },
    { del: async () => q(T("request_lines").delete().eq("id", id)) });
}
async function aReqApprove() {
  const r = rqOf(S.rqId), ls = rqLines(r.id); if (!ls.length) return;
  const st = await rpc("warehouse_stock", { p_wh: await rpc("event_warehouse", { p_event: S.D.ev.id }) });
  for (const l of ls) { const have = num(st.full.find((x) => x.product_id === l.product_id)?.bottles); await q(T("request_lines").update({ take: Math.max(0, Math.min(have, num(l.qty))) }).eq("id", l.id)); }
  await q(T("requests").update({ status: "approved", approved_at: new Date().toISOString() }).eq("id", r.id));
  S.rqStock = st; const any = ls.some((l) => num(st.full.find((x) => x.product_id === l.product_id)?.bottles) > 0);
  toast(any ? "Заявка утверждена" : "Заявка утверждена — на складе этого нет, всё на закуп"); await reload(); if (any) aReqWh(r.id);
}
// отдельное окно «что берём со склада» — только если на складе что-то есть
function aReqWh(id) {
  const ls = rqLines(id).filter((l) => (stockOf(l.product_id) > 0 || openOf(l.product_id).length) && prod(l.product_id)); if (!ls.length) return;
  const wf = sheet("Что берём со склада", `<p class="note">Из вашей заявки на складе есть эти позиции. Укажите, сколько забираем — остальное пойдёт в закуп.</p>${ls.map((l) => { const p = prod(l.product_id); return `<div data-l="${l.id}"><label>${esc(pShort(p))} <span class="note">· заказано ${unitsText(num(l.qty), p)} · на складе ${unitsText(stockOf(l.product_id), p)}</span>${qtyIn("q", p, num(l.take))}</label>${openChips(l)}</div>`; }).join("")}`, async (f) => {
    for (const row of f.querySelectorAll("[data-l]")) { const l = ls.find((x) => x.id === row.dataset.l), n = readQty(row, "q", prod(l.product_id));
      if (n > num(l.qty)) return toast("Больше, чем заказано"), false; await q(T("request_lines").update({ take: n, open_nums: readOpen(row) }).eq("id", l.id)); }
  }, { saveText: "Готово" }); chipToggle(wf);
}
function aReqTake(id) {
  const l = (S.D.rl || []).find((x) => x.id === id), p = l && prod(l.product_id); if (!p) return; const have = stockOf(l.product_id);
  const f = sheet(pShort(p), `<p class="note">Заказано ${unitsText(num(l.qty), p)} · на складе ${unitsText(have, p)}</p><label>Берём со склада<div id="qb">${qtyIn("q", p, num(l.take))}</div></label><p class="note">Остальное уйдёт в заявку на закуп.</p>${openChips(l)}`,
    async (f) => { const n = readQty(f, "q", p); if (n > num(l.qty)) return toast("Больше, чем заказано"), false; await q(T("request_lines").update({ take: n, open_nums: readOpen(f) }).eq("id", id)); toast(`На закуп: ${fq(num(l.qty) - n)} ${unitWord(p)}`); });
  const all = document.createElement("div"); all.className = "row2"; all.innerHTML = `<button type="button" class="btn s" data-set="${Math.min(have, num(l.qty))}">Сколько есть</button><button type="button" class="btn s" data-set="0">Всё на закуп</button><button type="button" class="btn s" data-set="${num(l.qty)}">Всё со склада</button>`;
  chipToggle(f); f.querySelector("#qb").after(all); all.onclick = (e) => { const b = e.target.closest("[data-set]"); if (!b) return; f.querySelector("[data-f=q]").value = b.dataset.set; const u = f.querySelector("[data-u=q]"); if (u) u.value = "u"; };
}
const reqDraft = async (id) => { await q(T("requests").update({ status: "draft" }).eq("id", id)); await reload(); };
const reqDel = (id) => sheet("Удалить заявку?", "<p>Позиции заявки удалятся. То, что уже роздано барам, останется.</p>", async () => { await q(T("requests").delete().eq("id", id)); S.rqId = null; }, { saveText: "Удалить" });

/* ----- текст и PDF заявки ----- */
function reqLinesFor(kind) {
  const r = rqOf(S.rqId), sel = S.rqSel || new Set(), all = rqLines(r.id);
  const qf = kind === "wh" ? (l) => num(l.take) : (l) => num(l.qty) - num(l.take);
  let list = all.filter((l) => qf(l) > 0 || (kind === "wh" && opNums(l).length)); const chosen = list.filter((l) => sel.has(kind + ":" + l.id)); if (chosen.length) list = chosen;
  return { r, rows: list.map((l) => ({ p: prod(l.product_id), n: qf(l), t: kind === "wh" ? whTxt(l, prod(l.product_id)) : "" })).filter((x) => x.p) };
}
const reqTitle = (kind) => (kind === "wh" ? "Заявка на склад" : "Заявка на закуп");
function reqText(kind) {
  const { r, rows } = reqLinesFor(kind), D = S.D;
  return `${reqTitle(kind)} · ${D.ev.name}${D.ev.date ? " · " + fdate(D.ev.date) : ""}\n${r.title}\n\n` + rows.map(({ p, n, t }) => `• ${pShort(p)} — ${t || unitsText(n, p)}`).join("\n");
}
async function listPdf(title, sub, rows) {
  const W = 1240, H = 1754, cv = document.createElement("canvas"); cv.width = W; cv.height = H; const c = cv.getContext("2d"), FONT = "Inter, system-ui, -apple-system, 'Segoe UI', Arial, sans-serif";
  c.fillStyle = "#fff"; c.fillRect(0, 0, W, H); c.fillStyle = "#14110f"; c.textAlign = "left";
  c.font = `700 56px ${FONT}`; let y = wrapText(c, title, 80, 120, W - 160, 66);
  c.font = `400 30px ${FONT}`; c.fillStyle = "#666"; y = wrapText(c, sub, 80, y + 4, W - 160, 40) + 20; c.fillStyle = "#14110f";
  c.fillRect(80, y - 20, W - 160, 3); y += 30;
  for (const [a, b] of rows) { if (y > H - 100) break; c.font = `500 34px ${FONT}`; c.textAlign = "left"; const nameEnd = y; c.fillText(String(a).slice(0, 48), 80, y); c.textAlign = "right"; c.font = `700 34px ${FONT}`; c.fillText(b, W - 80, nameEnd); y += 58; c.fillStyle = "#ddd"; c.fillRect(80, y - 38, W - 160, 1); c.fillStyle = "#14110f"; }
  const jpeg = await new Promise((res) => cv.toBlob(res, "image/jpeg", 0.9)), buf = new Uint8Array(await jpeg.arrayBuffer());
  return bytesB64(jpegToPdf(buf, W, H, 595, 842));
}
async function tgPost(body) {
  const r = await fetch(SUPABASE_URL + "/functions/v1/tickets", { method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + S.token, apikey: SUPABASE_ANON_KEY }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || "Не получилось отправить"); return j.results?.me;
}
const tgFail = () => sheet("Не отправилось", `<p class="note">Бот не может написать вам в личку. Откройте @${esc(BOT_USERNAME)}, нажмите «Start» и повторите.</p>`, null);
async function aReqSend(arg) {
  const [kind, how] = String(arg).split(":"), { rows } = reqLinesFor(kind), D = S.D;
  if (!rows.length) return toast("В списке нет позиций");
  try {
    let res;
    if (how === "text") res = await tgPost({ mode: "text", text: reqText(kind) });
    else res = await tgPost({ mode: "doc", pdf: await listPdf(reqTitle(kind), `${D.ev.name}${D.ev.date ? " · " + fdate(D.ev.date) : ""}`, rows.map(({ p, n, t }) => [pShort(p), t || unitsText(n, p)])), file: `${reqTitle(kind)} ${D.ev.name}.pdf`, text: `${reqTitle(kind)} · ${D.ev.name}` });
    if (res === "sent") { haptic("success"); toast("Отправлено в Telegram"); } else tgFail();
  } catch (e) { toast(e.message || "Не получилось"); }
}

/* ----- приёмка ----- */
async function aReqReceive(id) {
  const r = rqOf(id), ls = rqLines(id), D = S.D;
  const st = await rpc("warehouse_stock", { p_wh: await rpc("event_warehouse", { p_event: D.ev.id }) }); S.rqStock = st;
  const extras = (D.rl || []).filter((l) => l.request_id === id && l.extra);
  const f = sheet("Приёмка товара", `<p class="note">Внесите, сколько реально поступило. Если пришло больше или меньше — поправьте. Фри продукцию внесите внизу.</p>
  ${ls.map((l) => { const p = prod(l.product_id), got = r.status === "received", showW = num(l.take) > 0 || (got && num(l.got_wh) > 0); return `<div class="ln" data-l="${l.id}" style="display:grid;gap:6px;padding:10px 0;border-top:1px solid var(--line)"><b>${esc(pShort(p))}</b><span class="note">заказано ${unitsText(num(l.qty), p)}${showW ? ` · со склада ${fq(l.take)}` : ""} · закуп ${fq(num(l.qty) - num(l.take))}</span>
    <div class="${showW ? "g2" : ""}">${showW ? `<label>Со склада<input data-f="w" inputmode="decimal" value="${esc(fq(got ? l.got_wh : l.take).replace(/\s/g, ""))}"></label>` : ""}<label>Закуплено<input data-f="b" inputmode="decimal" value="${esc(fq(got ? l.got_buy : num(l.qty) - num(l.take)).replace(/\s/g, ""))}"></label></div>${boxOf(p) ? `<label>Вношу в<select data-u="all">${unitOpts(p, "u")}</select></label>` : ""}</div>`; }).join("")}
  <h3 style="margin-top:12px">Фри продукция</h3><p class="note">Подарки и бонусы от поставщиков — идут на склад мероприятия по нулевой цене.</p>
  <div id="lines"></div><button type="button" class="btn s" id="addLine">+ Фри позиция</button>`, async (f) => {
      const now = new Date().toISOString();
      for (const row of f.querySelectorAll("[data-l]")) { const l = ls.find((x) => x.id === row.dataset.l), p = prod(l.product_id), k = row.querySelector("[data-u=all]")?.value === "box" ? boxOf(p) : 1;
        const w = num(row.querySelector("[data-f=w]")?.value) * k, b = num(row.querySelector("[data-f=b]").value) * k;
        const whc = num(st.full.find((x) => x.product_id === l.product_id)?.cost) || num(p.bottle_cost);
        await q(T("request_lines").update({ got_wh: w, got_buy: b, wh_cost: whc, buy_cost: num(p.bottle_cost) }).eq("id", l.id)); }
      if (extras.length) await q(T("request_lines").delete().in("id", extras.map((x) => x.id)));
      const fr = readReqRows(f);
      if (fr.length) await q(T("request_lines").insert(fr.map(({ p, n }) => ({ request_id: id, product_id: p.id, qty: 0, got_free: n, extra: true }))));
      await q(T("requests").update({ status: "received", received_at: now }).eq("id", id));
      toast("Приёмка сохранена — склад мероприятия обновлён");
    }, { saveText: "Подтвердить приёмку" });
  bindReqRows(f, (add, setRow) => { f.querySelector("#lines").innerHTML = ""; for (const x of extras) { const row = add(); row.querySelector("[data-f=p]").value = x.product_id; setRow(row); row.querySelector("[data-f=q]").value = fq(x.got_free).replace(/\s/g, ""); } add(); });
}

/* ----- раздача по барам ----- */
const poolSplit = (x) => { const l = poolLeft(x); return { paid: Math.max(0, l.wh) + Math.max(0, l.buy), free: Math.max(0, l.free) }; };
const poolTxt = (x, p) => { const l = poolSplit(x); return `куплено ${unitsText(l.paid, p)}${l.free ? ` · фри ${unitsText(l.free, p)}` : ""}`; };
const distIn = (p, x) => { const l = poolSplit(x); return `<div class="g2" style="margin-top:4px"><label>Куплено${qtyIn("q", p, 0)}</label>${l.free > 0 ? `<label>Фри${qtyIn("f", p, 0)}</label>` : ""}</div>`; };
function aPoolDist(pid) {
  const p = prod(pid), x = poolOf(pid); if (!p || !x) return; const pm = perms(), l = poolSplit(x);
  sheet(`Раздать · ${pShort(p)}`, `<p class="note">На складе мероприятия: ${poolTxt(x, p)}. Выберите, сколько уходит на каждый бар — купленного и фри отдельно.</p>${pm.bars.map((b) => `<div data-bar="${b.id}" style="padding:8px 0;border-top:1px solid var(--line)"><b>${esc(b.name)}</b>${distIn(p, x)}</div>`).join("")}`, async (f) => {
    const jobs = [...f.querySelectorAll("[data-bar]")].map((d) => ({ bar: d.dataset.bar, n: readQty(d, "q", p), fr: readQty(d, "f", p) })).filter((j) => j.n > 0 || j.fr > 0);
    if (!jobs.length) return toast("Ничего не внесено"), false;
    if (jobs.reduce((s, j) => s + j.n, 0) > l.paid) return toast("Купленного больше, чем есть"), false;
    if (jobs.reduce((s, j) => s + j.fr, 0) > l.free) return toast("Фри больше, чем есть"), false;
    for (const j of jobs) await rpc("dist_bar2", { p_bar: j.bar, p_product: pid, p_units: j.n, p_free: j.fr }); toast("Роздано по барам");
  }, { saveText: "Раздать" });
}
function aPoolTake() {
  const D = S.D, bar = D.bars.find((b) => b.id === S.barId); if (!bar) return;
  const items = (D.pool || []).filter((x) => prod(x.product_id) && poolRest(x) > 0);
  if (!items.length) return sheet("Со склада мероприятия", "<p>На складе мероприятия ничего нет. Шеф бар принимает заявку во вкладке «Заявки».</p>", null);
  sheet("Принять на бар · " + bar.name, `<p class="note">Отметьте, сколько товара вы приняли на этот бар. Если есть фри — вносится отдельно.</p>${items.map((x) => { const p = prod(x.product_id); return `<div data-pid="${p.id}" style="padding:8px 0;border-top:1px solid var(--line)"><b>${esc(pShort(p))}</b> <span class="note">· осталось: ${poolTxt(x, p)}</span>${distIn(p, x)}</div>`; }).join("")}`, async (f) => {
    const jobs = [...f.querySelectorAll("[data-pid]")].map((d) => ({ pid: d.dataset.pid, n: readQty(d, "q", prod(d.dataset.pid)), fr: readQty(d, "f", prod(d.dataset.pid)) })).filter((j) => j.n > 0 || j.fr > 0);
    if (!jobs.length) return toast("Ничего не внесено"), false;
    for (const j of jobs) await rpc("dist_bar2", { p_bar: bar.id, p_product: j.pid, p_units: j.n, p_free: j.fr }); toast(`Принято позиций: ${jobs.length}`);
  }, { saveText: "Принять" });
}
const bcOf = (id) => (S.D.bc || []).find((x) => x.bar_id === id);
const aBarSubmit = () => { const bar = S.D.bars.find((b) => b.id === S.barId); sheet("Сдать остатки?", `<p>Вы внесли остатки по всем позициям бара «${esc(bar.name)}»? Шеф бар увидит их и подтвердит — после этого товар вернётся на склад.</p>`, async () => { await rpc("bar_submit", { p_bar: bar.id }); toast("Остатки сданы шефу"); }, { saveText: "Сдать остатки" }); };
function barCloseBox(pm, bar) {
  const bc = bcOf(bar.id), pend = (S.D.pool || []).some((x) => poolRest(x) > 0);
  const state = bc?.confirmed_at ? `<span class="pill g">подтверждено ${ftime(bc.confirmed_at)}</span>` : bc?.submitted_at ? `<span class="pill w">сдано ${ftime(bc.submitted_at)}, ждёт шефа</span>` : '<span class="pill">не сдано</span>';
  return `<div class="box"><div class="bh"><h2>Склад мероприятия и сдача</h2>${state}</div><div class="row2">${pend ? '<button class="btn p" data-a="poolTake">+ Принять со склада мероприятия</button>' : ""}${bc?.confirmed_at ? "" : '<button class="btn" data-a="barSubmit">Сдать остатки</button>'}</div></div>`;
}

/* ----- отчёт по барам ----- */
/* ----- к оплате поставщикам: принято от партнёров (фри не считаем) минус возврат; уход на склад не считаем ----- */
const payName = (id) => (id === "none" ? "Без поставщика" : S.cat.suppliers.find((x) => x.id === id)?.name || "?");
function payCalc(moves) {
  const wh = new Set(S.cat.suppliers.filter((s) => s.is_warehouse).map((s) => s.id)), sup = {}, pr = {}; let total = 0;
  for (const m of moves) {
    if ((m.kind !== "in" && m.kind !== "return") || (m.supplier_id && wh.has(m.supplier_id))) continue;
    const c = moveCost(m), sg = m.kind === "in" ? 1 : -1, sk = m.supplier_id || "none";
    const a = sup[sk] || (sup[sk] = { id: sk, in: 0, ret: 0, owe: 0 }), b = pr[m.product_id] || (pr[m.product_id] = { pid: m.product_id, in: 0, ret: 0, owe: 0, sups: new Set() });
    if (sg > 0) { a.in += c; b.in += c; } else { a.ret += c; b.ret += c; }
    a.owe += sg * c; b.owe += sg * c; b.sups.add(sk); total += sg * c;
  }
  return { sup: Object.values(sup), prod: Object.values(pr), total };
}
function payBox(moves) {
  const c = payCalc(moves), mode = S.payMode || "sup", sel = (S.paySel ||= new Set());
  const rows = (mode === "sup" ? c.sup.map((r) => ({ k: "s:" + r.id, name: payName(r.id), sub: `принято ${fmt(r.in)}${r.ret ? ` · возврат −${fmt(r.ret)}` : ""}`, owe: r.owe }))
    : c.prod.map((r) => ({ k: "p:" + r.pid, name: pShort(prod(r.pid)) || "?", sub: [...r.sups].map(payName).join(", ") + ` · принято ${fmt(r.in)}${r.ret ? ` · возврат −${fmt(r.ret)}` : ""}`, owe: r.owe }))).sort((a, b) => b.owe - a.owe);
  const chosen = rows.filter((r) => sel.has(r.k)), sum = (chosen.length ? chosen : rows).reduce((s, r) => s + r.owe, 0);
  return `<div class="box"><div class="bh"><h2>Сколько должны оплатить</h2></div>
  <div class="chips" style="margin-bottom:8px"><button class="chip${mode === "sup" ? " on" : ""}" data-a="payMode" data-id="sup">По поставщикам</button><button class="chip${mode === "prod" ? " on" : ""}" data-a="payMode" data-id="prod">По продукции</button></div>
  ${rows.map((r) => `<label class="it st" style="display:flex;gap:10px;align-items:center"><input type="checkbox" data-pay="${esc(r.k)}" data-owe="${r.owe}"${sel.has(r.k) ? " checked" : ""}><span class="l" style="flex:1"><b>${esc(r.name)}</b><small>${esc(r.sub)}</small></span><span class="r"><b>${fmt(r.owe)}</b></span></label>`).join("") || '<div class="empty">Закупленного товара пока нет</div>'}
  <div class="it st"><span class="l"><b id="paySumL">${chosen.length ? "Выбрано" : "Всего"}</b></span><span class="r"><b id="paySum">${fmt(sum)}</b></span></div>
  <p class="note">Принято от партнёров по цене закупа, без фри, минус возврат поставщику. Остатки, ушедшие на ваш склад, не вычитаются. Отметьте галочками, чтобы посчитать по конкретным поставщикам или позициям.</p></div>`;
}
const missOf = (R) => R.miss == null ? { label: "Недостача / избыток", val: "—", pct: null, color: "" }
  : R.miss > 0.5 ? { label: "Недостача", val: fmt(R.miss), pct: R.missPct, color: "var(--warn)" }
  : R.miss < -0.5 ? { label: "Избыток", val: fmt(-R.miss), pct: -R.missPct, color: "var(--ok)" } : { label: "Сошлось", val: fmt(0), pct: 0, color: "var(--ok)" };
function barReport(b) {
  const D = S.D, rows = stock(b.id), bc = bcOf(b.id);
  const cash = D.income.filter((x) => x.kind === "bar" && x.bar_id === b.id).reduce((s, x) => s + incVal(x), 0);
  const all = rows.length && rows.every((r) => r.counted), priced = rows.every((r) => !r.noPrice);
  let inCost = 0, soldCost = 0, exp = 0, freeCost = 0, freePort = 0, soldPort = 0;
  const lines = rows.map((r) => { const p = r.p || {}, pour = isPour(p), per = r.in ? r.inCost / r.in : 0;
    const cg = r.sold != null ? per * r.sold : 0; inCost += r.inCost; soldCost += cg; freeCost += r.freeCost; if (r.exp != null) exp += r.exp;
    const fp = pour ? r.free / num(p.portion_ml) : r.free; freePort += fp; if (r.portions != null) soldPort += r.portions; return { r, p, pour, fp, cg }; });
  const miss = all && priced ? exp - cash : null, missPct = miss != null && exp ? (miss / exp) * 100 : null;
  const reds = D.reds.filter((x) => x.bar_id === b.id).length;
  return { b, lines, bc, cash, all, priced, inCost, soldCost, exp, freeCost, freePort, soldPort, miss, missPct, reds, profit: cash - soldCost, owe: payCalc(D.moves.filter((m) => m.bar_id === b.id)).total };
}
const repText = (R) => {
  const D = S.D;
  return `Отчёт бара «${R.b.name}» · ${D.ev.name}${D.ev.date ? " · " + fdate(D.ev.date) : ""}\n\n` + R.lines.map(({ r, p, pour }) => { const u = (x) => (pour ? `${fq(x / num(p.bottle_ml))} бут` : `${fq(x)} шт`);
    return `• ${pShort(p)}: принято ${u(r.in)}, остаток ${r.counted ? u(r.left) : "—"}, продано ${r.portions == null ? "—" : fq(r.portions) + " порц."}${r.free ? `, фри ${fq(pour ? r.free / num(p.portion_ml) : r.free)}` : ""}`; }).join("\n")
    + `\n\nПринято на ${fmt(R.inCost)} (по закупу)\nПродано порций: ${fq(R.soldPort)}\nФри: ${fq(R.freePort)} порц. (${fmt(R.freeCost)}) · выдач по QR: ${R.reds}\nОжидаемая выручка: ${R.all && R.priced ? fmt(R.exp) : "—"}\nКасса: ${fmt(R.cash)}\n${missOf(R).label}: ${R.miss == null ? "—" : `${missOf(R).val} (${fq(missOf(R).pct)}%)`}\nПрибыль: ${R.all ? fmt(R.profit) : "—"}\nК оплате поставщикам: ${fmt(R.owe)}`;
};
function eRep(pm) {
  const D = S.D, reps = pm.bars.map(barReport);
  if (!reps.length) return '<div class="empty">Нет баров</div>';
  const ids = new Set(pm.bars.map((b) => b.id)), top = payBox(D.moves.filter((m) => ids.has(m.bar_id)));
  return top + reps.map((R) => { const ms = missOf(R); const st = R.bc?.confirmed_at ? `<span class="pill g">подтверждено</span>` : R.bc?.submitted_at ? `<span class="pill w">сдано, ждёт подтверждения</span>` : '<span class="pill">не сдано</span>';
    return `<div class="box"><div class="bh"><h2>${esc(R.b.name)}</h2>${st}</div>
    ${kpis([["Принято (закуп)", fmt(R.inCost)], ["Ожидаемая выручка", R.all && R.priced ? fmt(R.exp) : "—"], ["Касса бара", fmt(R.cash)], [ms.label, ms.val, ms.color], ["К оплате", fmt(R.owe)], ["Прибыль", R.all ? fmt(R.profit) : "—"]])}
    <p class="note" style="padding:0 4px">Продано ${fq(R.soldPort)} порц. · ожидаемая выручка ${R.all && R.priced ? fmt(R.exp) : "—"}${ms.pct != null ? ` · ${ms.label.toLowerCase()} ${fq(ms.pct)}%` : ""} · фри ${fq(R.freePort)} порц. (${fmt(R.freeCost)}) · выдач по QR ${R.reds}</p>
    ${R.all || !R.lines.length ? "" : '<p class="note rest" style="padding:0 4px">Остатки внесены не по всем позициям — продажи и недостача посчитаются, когда будут все.</p>'}${R.priced ? "" : '<p class="note rest" style="padding:0 4px">Нет цены продажи у части позиций — укажите во вкладке «Цены».</p>'}
    <table><thead><tr><th>Позиция</th><th class="n">Принято</th><th class="n">Продано</th><th class="n">Остаток</th></tr></thead><tbody>${R.lines.map(({ r, p, pour }) => { const u = (x) => (pour ? fq(x / num(p.bottle_ml)) + " бут" : fq(x) + " шт");
      return `<tr><td>${esc(pShort(p))}</td><td class="n">${u(r.in)}</td><td class="n">${r.portions == null ? "—" : fq(r.portions) + " п."}</td><td class="n">${r.counted ? u(r.left) : "—"}</td></tr>`; }).join("")}</tbody></table>
    <div class="row2">${R.bc?.confirmed_at ? `<button class="btn" data-a="barReopen" data-id="${R.b.id}">Вернуть на доработку</button>` : `<button class="btn p" data-a="barConfirm" data-id="${R.b.id}">Подтвердить остатки</button>`}<button class="btn" data-a="repSend" data-id="${R.b.id}">Отправить отчёт в Telegram</button></div></div>`; }).join("");
}
function aBarConfirm(id) {
  const b = S.D.bars.find((x) => x.id === id), R = barReport(b);
  sheet("Подтвердить остатки · " + b.name, `<p class="note">Остатки посчитаны: ${R.all ? "по всем позициям" : "<b>не по всем позициям</b>"}. После подтверждения полные бутылки вернутся на мой склад, а отчёт уйдёт владельцу в Telegram.</p>
  <p class="big" style="font-size:16px">Касса бара сейчас: ${fmt(R.cash)}</p>
  <p class="note">Если кассу ещё не вносили — впишите, она появится в доходах мероприятия. Если уже есть во вкладке «Доходы» — оставьте пустым.</p>
  <div class="g2"><label>Наличные<input name="c" inputmode="decimal" placeholder="0"></label><label>Безнал / Каспи<input name="k" inputmode="decimal" placeholder="0"></label></div>`, async (f) => {
    const c = num(fv(f, "c")), k = num(fv(f, "k"));
    if (c || k) await q(T("income").insert({ event_id: S.D.ev.id, kind: "bar", bar_id: id, title: "Касса " + b.name, cash: c, card: k, created_by: S.me.id }));
    await rpc("bar_confirm", { p_bar: id, p_cash: R.cash + c + k });
    await reload(); const R2 = barReport(S.D.bars.find((x) => x.id === id) || b);
    try { await tgPost({ mode: "text", owner_event: S.D.ev.id, text: repText(R2) }); } catch {}
    toast("Остатки подтверждены, отчёт отправлен"); return;
  }, { saveText: "Подтвердить" });
}
const barReopen = async (id) => { await rpc("bar_reopen", { p_bar: id }); await reload(); };
async function aRepSend(id) {
  const b = S.D.bars.find((x) => x.id === id); if (!b) return;
  try { const res = await tgPost({ mode: "text", text: repText(barReport(b)) }); if (res === "sent") toast("Отчёт отправлен в Telegram"); else tgFail(); } catch (e) { toast(e.message || "Не получилось"); }
}
Object.assign(A, { phase: aPhase, fold: (k) => { foldSet(k, !foldGet(k)); render(); }, restore: aRestore, payMode: (m) => { S.payMode = m; render(); }, reqOpen, newReq: aNewReq, reqBack: () => { S.rqId = null; render(); }, reqAdd: aReqAdd, reqEditLine: aReqEditLine, reqApprove: aReqApprove, reqTake: aReqTake, reqDraft, reqDel, reqSend: aReqSend, reqReceive: aReqReceive,
  poolDist: aPoolDist, poolTake: aPoolTake, barSubmit: aBarSubmit, barConfirm: aBarConfirm, barReopen, barClose: aBarClose, barOpen: aBarOpen, barLeft: aBarLeft, rfBar: (id) => { S.rfBar = id; render(); }, repSend: aRepSend });
app.addEventListener("change", (e) => { const pc = e.target.closest("[data-pay]");
  if (pc) { const s = (S.paySel ||= new Set()); pc.checked ? s.add(pc.dataset.pay) : s.delete(pc.dataset.pay);
    const all = [...app.querySelectorAll("[data-pay]")], on = all.filter((x) => x.checked), use = on.length ? on : all;
    app.querySelector("#paySum").textContent = fmt(use.reduce((t, x) => t + num(x.dataset.owe), 0)); app.querySelector("#paySumL").textContent = on.length ? "Выбрано" : "Всего"; return; }
  const xc = e.target.closest("[data-xp]"); if (xc) { const s = (S.xpSel ||= new Set()); xc.checked ? s.add(xc.dataset.xp) : s.delete(xc.dataset.xp);
    const ch = S.D.expenses.filter((x) => s.has(x.id)), b = document.getElementById("xpb"); if (b) { const t = ch.reduce((a, x) => a + cost(x) - paidOf(x.id), 0); b.disabled = !ch.length; b.textContent = ch.length ? `Оплатить выбранные: ${ch.length} · ${fmt(t)}` : "Отметьте статьи галочками для общей оплаты"; } return; }
  if (e.target.id === "xpc") { S.xpCat = e.target.value; return render(); }
  const c = e.target.closest("[data-sel]"); if (!c) return; const s = (S.rqSel ||= new Set()); c.checked ? s.add(c.dataset.sel) : s.delete(c.dataset.sel); });

Object.assign(A, { delProject: aDelProject, newInv: aNewInv, editIType: aEditIType, invRow: aInvRow, scanInv: aScanInv, myInv: (id) => openInviteSheet(id) });

Object.assign(A, { settings: aSettings, recog: aRecog, passBack });
