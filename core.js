// 共用計算與工具（不依賴 Firebase，前台後台都會用）

export const uid = (p = "") => p + Math.random().toString(36).slice(2, 9);
export const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
export const money = (n) => "$" + Math.round(n || 0).toLocaleString("zh-TW");
export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

export function emptyMenu() {
  return { name: "", phone: "", note: "", categories: [], optionGroups: [], items: [] };
}

/* ---------- 價格計算（一律以菜單內容重算，不相信訂單上寫的價格） ---------- */
export function priceLine(menu, line) {
  const item = (menu.items || []).find((i) => i.id === line.itemId);
  if (!item) return { ok: false, unit: 0, subtotal: 0, label: line.name || "（品項已不存在）", opts: [] };
  let unit = Number(item.price) || 0;
  const opts = [];
  for (const sel of line.options || []) {
    const g = (menu.optionGroups || []).find((x) => x.id === sel.groupId);
    const o = g && (g.options || []).find((x) => x.id === sel.optionId);
    if (!o) continue;
    unit += Number(o.price) || 0;
    opts.push({ group: g.name, name: o.name, price: Number(o.price) || 0 });
  }
  const qty = Math.max(1, parseInt(line.qty, 10) || 1);
  return { ok: true, unit, qty, subtotal: unit * qty, label: item.name, opts, note: line.note || "" };
}

export function optText(opts) {
  return opts.map((o) => o.name + (o.price ? `(+${o.price})` : "")).join("、");
}

export function orderTotal(menu, order) {
  return (order.items || []).reduce((s, l) => s + priceLine(menu, l).subtotal, 0);
}

/* ---------- 驗證客製化選擇 ---------- */
export function validateSelection(menu, item, selected) {
  // selected: { [groupId]: [optionId, ...] }
  for (const gid of item.optionGroupIds || []) {
    const g = (menu.optionGroups || []).find((x) => x.id === gid);
    if (!g) continue;
    const n = (selected[gid] || []).length;
    if (g.required && n === 0) return `請選擇「${g.name}」`;
    if (g.type === "multi" && g.max && n > g.max) return `「${g.name}」最多選 ${g.max} 項`;
  }
  return "";
}

/* ---------- 分錢 ---------- */
// orders: [{name, subtotal}]；fee 運費、discount 折扣（正數）；mode: equal 平均 / ratio 依金額比例
export function splitBill(rows, fee = 0, discount = 0, mode = "equal") {
  const list = rows.filter((r) => r.subtotal > 0);
  const S = list.reduce((s, r) => s + r.subtotal, 0);
  const N = list.length;
  const adjTotal = (Number(fee) || 0) - (Number(discount) || 0);
  const out = rows.map((r) => ({ ...r, adj: 0, pay: Math.round(r.subtotal) }));
  if (!N || !adjTotal) return { rows: out, total: S + adjTotal, subtotal: S, adjTotal };
  let assigned = 0;
  const active = out.filter((r) => r.subtotal > 0);
  active.forEach((r) => {
    const raw = mode === "ratio" ? (adjTotal * r.subtotal) / S : adjTotal / N;
    r.adj = Math.round(raw);
    assigned += r.adj;
  });
  // 四捨五入的差額，補給金額最高的人，確保加總剛好等於總額
  const diff = adjTotal - assigned;
  if (diff && active.length) {
    const top = active.reduce((a, b) => (b.subtotal > a.subtotal ? b : a));
    top.adj += diff;
  }
  active.forEach((r) => (r.pay = Math.round(r.subtotal + r.adj)));
  return { rows: out, total: S + adjTotal, subtotal: S, adjTotal };
}

/* ---------- 叫餐彙總：相同品項＋相同選項合併 ---------- */
export function kitchenSummary(menu, orders) {
  const map = new Map();
  for (const o of orders) {
    for (const l of o.items || []) {
      const p = priceLine(menu, l);
      const key = p.label + "｜" + optText(p.opts) + "｜" + (p.note || "");
      const cur = map.get(key) || { label: p.label, opts: optText(p.opts), note: p.note, qty: 0, amount: 0, who: [] };
      cur.qty += p.qty;
      cur.amount += p.subtotal;
      cur.who.push(o.name + (p.qty > 1 ? `×${p.qty}` : ""));
      map.set(key, cur);
    }
  }
  return [...map.values()].sort((a, b) => a.label.localeCompare(b.label, "zh-Hant"));
}

/* ---------- 時間 ---------- */
export function fmtTime(ms) {
  if (!ms) return "";
  const d = new Date(ms);
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getMonth() + 1}/${d.getDate()} ${p(d.getHours())}:${p(d.getMinutes())}`;
}
export function toLocalInput(ms) {
  const d = new Date(ms);
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}
export function isOpen(g, now = Date.now()) {
  return g && g.status === "open" && (!g.deadline || now < g.deadline);
}

/* ---------- AI / 貼上的菜單 JSON 整理成系統格式 ---------- */
export function normalizeMenu(raw) {
  const m = emptyMenu();
  if (!raw || typeof raw !== "object") return m;
  m.name = String(raw.name || raw.store || "").trim();
  m.phone = String(raw.phone || "").trim();
  m.note = String(raw.note || "").trim();
  const catByName = new Map();
  const groupByName = new Map();
  const addCat = (name) => {
    name = String(name || "其他").trim() || "其他";
    if (!catByName.has(name)) { const c = { id: uid("c"), name }; catByName.set(name, c); m.categories.push(c); }
    return catByName.get(name).id;
  };
  const addGroup = (g) => {
    const name = String(g.name || "").trim();
    if (!name) return null;
    const sig = name + "|" + (g.options || []).map((o) => (o.name || "") + (o.price || 0)).join(",");
    if (groupByName.has(sig)) return groupByName.get(sig).id;
    const ng = {
      id: uid("g"), name,
      type: g.type === "multi" ? "multi" : "single",
      required: !!g.required,
      max: g.type === "multi" ? (parseInt(g.max, 10) || 0) : 1,
      options: (g.options || []).map((o) => ({ id: uid("o"), name: String(o.name || "").trim(), price: Number(o.price) || 0 })).filter((o) => o.name),
    };
    if (!ng.options.length) return null;
    groupByName.set(sig, ng); m.optionGroups.push(ng);
    return ng.id;
  };
  const sharedGroups = new Map();
  for (const g of raw.optionGroups || []) { const id = addGroup(g); if (id) sharedGroups.set(String(g.name).trim(), id); }
  for (const c of raw.categories || []) addCat(c.name || c);
  for (const it of raw.items || []) {
    const name = String(it.name || "").trim();
    if (!name) continue;
    const ids = [];
    for (const g of it.optionGroups || []) {
      if (typeof g === "string") { if (sharedGroups.has(g)) ids.push(sharedGroups.get(g)); }
      else { const id = addGroup(g); if (id) ids.push(id); }
    }
    // 尺寸不同價：拆成多個品項，例如「紅茶（中）」「紅茶（大）」
    if (Array.isArray(it.sizes) && it.sizes.length) {
      for (const s of it.sizes) {
        m.items.push({ id: uid("i"), name: `${name}（${s.name}）`, price: Number(s.price) || 0, categoryId: addCat(it.category), desc: String(it.desc || ""), optionGroupIds: [...ids], soldOut: false });
      }
    } else {
      m.items.push({ id: uid("i"), name, price: Number(it.price) || 0, categoryId: addCat(it.category), desc: String(it.desc || ""), optionGroupIds: ids, soldOut: false });
    }
  }
  return m;
}

export const AI_PROMPT = `你是菜單整理助手。請閱讀這份店家菜單（圖片或 PDF），輸出「只有 JSON」的結果，不要任何說明文字。格式如下：
{
  "name": "店名（看不到就留空字串）",
  "phone": "電話（沒有就留空）",
  "optionGroups": [
    {"name": "甜度", "type": "single", "required": true, "options": [{"name": "正常", "price": 0}, {"name": "半糖", "price": 0}]},
    {"name": "加料", "type": "multi", "required": false, "max": 3, "options": [{"name": "珍珠", "price": 10}]}
  ],
  "items": [
    {"name": "紅茶", "category": "茶類", "price": 30, "optionGroups": ["甜度", "冰塊", "加料"]},
    {"name": "珍珠奶茶", "category": "奶茶", "sizes": [{"name": "中", "price": 50}, {"name": "大", "price": 60}], "optionGroups": ["甜度", "冰塊"]}
  ]
}
規則：
1. 價格一律是數字，單位新台幣，不要加「元」或「$」。
2. 同一品項有不同尺寸不同價格時，用 sizes 列出；只有一個價格就用 price。
3. 菜單上寫的通用選項（甜度、冰塊、加料、辣度、套餐升級等）放在 optionGroups，並在適用的品項 optionGroups 裡寫上名稱。單選用 single、可複選用 multi。必選的（例如甜度、冰塊）required 設 true。
4. 套餐升級（例如「+40 升級套餐」）當作 single、required=false 的選項群組，價格寫加價金額。
5. category 用菜單上的分類標題；沒有分類就用「其他」。
6. 看不清楚的品項不要自己猜，直接略過。`;
