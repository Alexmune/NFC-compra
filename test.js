"use strict";
const { spawn } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const assert = require("node:assert");

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "nfc-compra-test-"));
const PORT = 18741;
const base = `http://127.0.0.1:${PORT}`;
let child = null, cookie = "";

function start() {
  child = spawn(process.execPath, [path.join(__dirname, "server.js")], {
    env: { ...process.env, PORT: String(PORT), DATA_DIR: dataDir, APP_KEY: "clave-de-prueba" },
    stdio: ["ignore", "pipe", "pipe"],
  });
  child.stderr.on("data", d => process.stderr.write(d));
  return waitHealth();
}
async function waitHealth() {
  for (let i = 0; i < 50; i++) {
    try { const r = await fetch(`${base}/health`); if (r.ok) return; } catch {}
    await new Promise(r => setTimeout(r, 100));
  }
  throw new Error("el servidor no arrancó");
}
function stop() {
  return new Promise(resolve => { child.once("exit", resolve); child.kill(); });
}
async function api(p, options = {}) {
  const res = await fetch(base + p, {
    ...options,
    headers: { "Content-Type": "application/json", ...(cookie ? { Cookie: cookie } : {}), ...(options.headers || {}) },
  });
  const setCookie = res.headers.get("set-cookie");
  if (setCookie) cookie = setCookie.split(";")[0];
  const body = await res.json().catch(() => ({}));
  return { status: res.status, body };
}

(async () => {
  const week = "2026-12-21", otherWeek = "2026-12-28";
  await start();
  // Sin clave: 401. Con clave: cookie.
  assert.equal((await api(`/api/items?week=${week}`)).status, 401);
  assert.equal((await api("/api/login", { method: "POST", body: JSON.stringify({ key: "mal" }) })).status, 401);
  assert.equal((await api("/api/login", { method: "POST", body: JSON.stringify({ key: "clave-de-prueba" }) })).status, 200);
  // Añadir y listar por semana
  const a = await api("/api/items", { method: "POST", body: JSON.stringify({ name: "Leche", week_start: week }) });
  assert.equal(a.status, 201);
  await api("/api/items", { method: "POST", body: JSON.stringify({ name: "Leche", week_start: week }) });
  await api("/api/items", { method: "POST", body: JSON.stringify({ name: "Pan", week_start: otherWeek }) });
  let list = (await api(`/api/items?week=${week}`)).body.items;
  assert.equal(list.length, 2);
  assert.equal((await api(`/api/items?week=${otherWeek}`)).body.items.length, 1);
  // Borrar uno
  await api(`/api/items/${list[0].id}`, { method: "DELETE" });
  list = (await api(`/api/items?week=${week}`)).body.items;
  assert.equal(list.length, 1);
  // Favoritos: añadir, listar, borrar
  const qp = await api("/api/quick-picks", { method: "POST", body: JSON.stringify({ name: "Huevos" }) });
  assert.equal(qp.status, 201);
  assert.equal((await api("/api/quick-picks")).body.items.length, 1);
  // Persistencia tras reiniciar
  await stop();
  await start();
  assert.equal((await api(`/api/items?week=${week}`)).body.items.length, 1);
  assert.equal((await api("/api/quick-picks")).body.items.length, 1);
  // Vaciar semana y borrar favorito
  await api(`/api/items?week=${week}`, { method: "DELETE" });
  assert.equal((await api(`/api/items?week=${week}`)).body.items.length, 0);
  assert.equal((await api(`/api/items?week=${otherWeek}`)).body.items.length, 1);
  await api(`/api/quick-picks/${qp.body.item.id}`, { method: "DELETE" });
  assert.equal((await api("/api/quick-picks")).body.items.length, 0);
  // Estáticos
  const home = await fetch(`${base}/`);
  assert.equal(home.status, 200);
  assert.match(await home.text(), /Compra realizada/);
  await stop();
  fs.rmSync(dataDir, { recursive: true, force: true });
  console.log("OK: auth, añadir, listar por semana, borrar uno, vaciar semana, favoritos y persistencia tras reinicio");
})().catch(async (e) => { console.error(e); if (child) await stop().catch(() => {}); process.exit(1); });
