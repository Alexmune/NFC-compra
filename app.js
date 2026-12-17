"use strict";
// Misma app de siempre; los datos viven ahora en el propio servidor (API /api).
let commonItems = [];
const elements = {
  form: document.querySelector("#item-form"),
  input: document.querySelector("#item-input"),
  list: document.querySelector("#shopping-list"),
  quickPicks: document.querySelector("#quick-picks-list"),
  status: document.querySelector("#status"),
  clearButton: document.querySelector("#clear-button"),
  weekLabel: document.querySelector("#week-label"),
};
const nextWeekStart = getNextWeekStart();
elements.weekLabel.textContent = formatWeekLabel(nextWeekStart);
elements.form.addEventListener("submit", handleAddItem);
elements.clearButton.addEventListener("click", handleClearWeek);
document.addEventListener("visibilitychange", () => { if (!document.hidden) refresh(); });
window.addEventListener("focus", refresh);
refresh();

function refresh() { loadQuickPicks(); loadItems(); }

async function api(pathname, options = {}, retry = true) {
  const res = await fetch(pathname, {
    ...options,
    headers: { "Content-Type": "application/json", ...(options.headers || {}) },
  });
  if (res.status === 401 && retry) {
    const key = await customPrompt("Clave de acceso:", "password");
    if (!key) throw new Error("unauthorized");
    const login = await fetch("/api/login", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ key }),
    });
    if (!login.ok) throw new Error("unauthorized");
    return api(pathname, options, false);
  }
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

async function loadQuickPicks() {
  try {
    const { items } = await api("/api/quick-picks");
    commonItems = items ?? [];
    renderQuickPicks();
  } catch (e) { renderError(e); }
}
async function handleAddQuickPick() {
  const name = await customPrompt("Nombre del nuevo producto:");
  if (!name || !name.trim()) return;
  try {
    await api("/api/quick-picks", { method: "POST", body: JSON.stringify({ name: name.trim(), emoji: "", color: "#d4edda" }) });
    await loadQuickPicks();
  } catch (e) { renderError(e); }
}
async function deleteQuickPick(id) {
  try { await api(`/api/quick-picks/${id}`, { method: "DELETE" }); await loadQuickPicks(); }
  catch (e) { renderError(e); }
}

async function loadItems() {
  try {
    const { items } = await api(`/api/items?week=${nextWeekStart}`);
    renderList(items ?? []);
    setStatus("");
  } catch (e) { renderError(e); }
}
async function handleAddItem(event) {
  event.preventDefault();
  await addItem(elements.input.value.trim());
  elements.input.value = "";
}
async function addItem(name) {
  if (!name) return;
  setControlsDisabled(true);
  try { await api("/api/items", { method: "POST", body: JSON.stringify({ name, week_start: nextWeekStart }) }); }
  catch (e) { renderError(e); }
  setControlsDisabled(false);
  await loadItems();
}
async function handleDeleteItem(ids) {
  try { await api("/api/items/delete", { method: "POST", body: JSON.stringify({ ids }) }); }
  catch (e) { renderError(e); }
  await loadItems();
}
async function handleDecreaseItem(id) {
  try { await api(`/api/items/${id}`, { method: "DELETE" }); }
  catch (e) { renderError(e); }
  await loadItems();
}
async function handleClearWeek() {
  if (!(await customConfirm("¿Seguro que quieres vaciar toda la lista de la compra?"))) return;
  elements.clearButton.disabled = true;
  try { await api(`/api/items?week=${nextWeekStart}`, { method: "DELETE" }); }
  catch (e) { renderError(e); }
  elements.clearButton.disabled = false;
  await loadItems();
}

function renderList(items) {
  elements.list.innerHTML = "";
  if (!items.length) {
    const empty = document.createElement("li");
    empty.className = "empty-state";
    empty.textContent = "La lista está vacía. Añade lo primero nada más entrar.";
    elements.list.append(empty);
    return;
  }
  for (const item of groupItems(items)) {
    const li = document.createElement("li"); li.className = "shopping-item";
    const label = document.createElement("div");
    label.className = "shopping-item-label"; label.textContent = item.name;
    const actions = document.createElement("div"); actions.className = "shopping-item-actions";
    const dec = document.createElement("button");
    dec.className = "item-stepper"; dec.type = "button"; dec.textContent = "−";
    dec.addEventListener("click", () => handleDecreaseItem(item.ids[item.ids.length - 1]));
    const qty = document.createElement("span");
    qty.className = "item-quantity"; qty.textContent = item.quantity;
    const inc = document.createElement("button");
    inc.className = "item-stepper item-stepper-add"; inc.type = "button"; inc.textContent = "+";
    inc.addEventListener("click", () => addItem(item.name));
    const del = document.createElement("button");
    del.className = "item-delete"; del.type = "button"; del.textContent = "X";
    del.addEventListener("click", () => handleDeleteItem(item.ids));
    actions.append(dec, qty, inc, del);
    li.append(label, actions);
    elements.list.append(li);
  }
}

function renderQuickPicks() {
  elements.quickPicks.innerHTML = "";
  if (!document.getElementById("quick-picks-help")) {
    const help = document.createElement("p");
    help.id = "quick-picks-help"; help.className = "help";
    help.textContent = "💡 Mantén pulsado un favorito para borrarlo.";
    elements.quickPicks.parentNode.insertBefore(help, elements.quickPicks);
  }
  for (const item of commonItems) {
    const button = document.createElement("button");
    button.className = "quick-pick"; button.type = "button";
    const name = document.createElement("span");
    name.className = "quick-pick-name"; name.textContent = item.name;
    const badge = document.createElement("span");
    badge.className = "quick-pick-add"; badge.textContent = "+";
    button.append(name, badge);
    let suppressClick = false, timer = null;
    const askDelete = async () => {
      suppressClick = true;
      if (await customConfirm(`¿Quieres borrar "${item.name}" de tus favoritos rápidos?`)) {
        await deleteQuickPick(item.id);
      }
    };
    button.addEventListener("click", () => { if (!suppressClick) addItem(item.name); suppressClick = false; });
    button.addEventListener("contextmenu", (e) => { e.preventDefault(); askDelete(); });
    button.addEventListener("pointerdown", () => { timer = setTimeout(askDelete, 650); });
    for (const ev of ["pointerup", "pointerleave", "pointercancel"]) {
      button.addEventListener(ev, () => clearTimeout(timer));
    }
    elements.quickPicks.append(button);
  }
  const addNew = document.createElement("button");
  addNew.className = "quick-pick quick-pick-new"; addNew.type = "button";
  const t = document.createElement("span");
  t.className = "quick-pick-name"; t.textContent = "➕ Nuevo";
  addNew.append(t);
  addNew.addEventListener("click", handleAddQuickPick);
  elements.quickPicks.append(addNew);
}

function setControlsDisabled(disabled) {
  elements.input.disabled = disabled;
  elements.form.querySelector("button").disabled = disabled;
  for (const b of elements.quickPicks.querySelectorAll("button")) b.disabled = disabled;
}
function setStatus(m) { elements.status.textContent = m; }
function renderError(error) {
  console.error(error);
  setStatus("No se pudo conectar con el servidor. Inténtalo de nuevo.");
}
function getNextWeekStart() {
  const today = new Date();
  const day = today.getDay();
  const mondayOffset = day === 0 ? 1 : 8 - day;
  const nextMonday = new Date(today);
  nextMonday.setDate(today.getDate() + mondayOffset);
  nextMonday.setHours(0, 0, 0, 0);
  const y = nextMonday.getFullYear();
  const m = String(nextMonday.getMonth() + 1).padStart(2, "0");
  const d = String(nextMonday.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}
function formatWeekLabel(weekStart) {
  const [y, m, d] = weekStart.split("-").map(Number);
  const start = new Date(y, m - 1, d, 12), end = new Date(y, m - 1, d + 6, 12);
  const fmt = new Intl.DateTimeFormat("es-ES", { day: "numeric", month: "long" });
  return `Semana del ${fmt.format(start)} al ${fmt.format(end)}`;
}
function groupItems(items) {
  const grouped = new Map();
  for (const item of items) {
    const key = item.name.trim().toLowerCase();
    if (!grouped.has(key)) grouped.set(key, { name: item.name, ids: [item.id], quantity: 1 });
    else { const g = grouped.get(key); g.ids.push(item.id); g.quantity += 1; }
  }
  return [...grouped.values()];
}
function dialogBase(message) {
  const dialog = document.createElement("dialog");
  const text = document.createElement("p"); text.textContent = message;
  dialog.append(text);
  return dialog;
}
function customConfirm(message) {
  return new Promise((resolve) => {
    const dialog = dialogBase(message);
    const row = document.createElement("div"); row.className = "dialog-buttons";
    const cancel = document.createElement("button"); cancel.textContent = "Cancelar";
    cancel.onclick = () => { resolve(false); dialog.remove(); };
    const ok = document.createElement("button"); ok.textContent = "Confirmar"; ok.className = "danger";
    ok.onclick = () => { resolve(true); dialog.remove(); };
    row.append(cancel, ok); dialog.append(row);
    document.body.append(dialog); dialog.showModal();
  });
}
function customPrompt(message, type = "text") {
  return new Promise((resolve) => {
    const dialog = dialogBase(message);
    const input = document.createElement("input"); input.type = type;
    const row = document.createElement("div"); row.className = "dialog-buttons";
    const cancel = document.createElement("button"); cancel.textContent = "Cancelar";
    cancel.onclick = () => { resolve(null); dialog.remove(); };
    const ok = document.createElement("button"); ok.textContent = "Guardar"; ok.className = "ok";
    ok.onclick = () => { resolve(input.value); dialog.remove(); };
    input.addEventListener("keydown", (e) => { if (e.key === "Enter") ok.click(); });
    row.append(cancel, ok); dialog.append(input, row);
    document.body.append(dialog); dialog.showModal(); input.focus();
  });
}
