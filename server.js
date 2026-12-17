"use strict";
const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { DatabaseSync } = require("node:sqlite");

const PORT = Number(process.env.PORT || 8080);
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, "data");
const APP_KEY = process.env.APP_KEY || "";
fs.mkdirSync(DATA_DIR, { recursive: true });
const db = new DatabaseSync(path.join(DATA_DIR, "lista.db"));
db.exec(`
  PRAGMA journal_mode = WAL;
  CREATE TABLE IF NOT EXISTS shopping_list_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    week_start TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS idx_items_week ON shopping_list_items(week_start, id);
  CREATE TABLE IF NOT EXISTS shopping_quick_picks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    emoji TEXT NOT NULL DEFAULT '',
    color TEXT NOT NULL DEFAULT '#d4edda'
  );
`);

const STATIC = {
  "/": ["index.html", "text/html; charset=utf-8"],
  "/index.html": ["index.html", "text/html; charset=utf-8"],
  "/styles.css": ["styles.css", "text/css; charset=utf-8"],
  "/app.js": ["app.js", "text/javascript; charset=utf-8"],
  "/icon.png": ["icon.png", "image/png"],
};

function sendJson(res, status, data, extraHeaders = {}) {
  const body = JSON.stringify(data);
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...extraHeaders });
  res.end(body);
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on("data", (c) => { size += c.length; if (size > 16384) { reject(new Error("too large")); req.destroy(); } else chunks.push(c); });
    req.on("end", () => {
      if (!chunks.length) return resolve({});
      try { resolve(JSON.parse(Buffer.concat(chunks).toString("utf8"))); } catch { reject(new Error("bad json")); }
    });
    req.on("error", reject);
  });
}
function safeEqual(a, b) {
  const ba = Buffer.from(String(a || "")), bb = Buffer.from(String(b || ""));
  return ba.length === bb.length && crypto.timingSafeEqual(ba, bb);
}
function cookieToken() {
  return crypto.createHmac("sha256", APP_KEY).update("nfc-compra-v2").digest("hex");
}
function authorized(req) {
  if (!APP_KEY) return true;
  if (safeEqual(req.headers["x-app-key"], APP_KEY)) return true;
  const cookies = Object.fromEntries(String(req.headers.cookie || "").split(";").map(s => {
    const i = s.indexOf("="); return i < 0 ? [s.trim(), ""] : [s.slice(0, i).trim(), s.slice(i + 1).trim()];
  }));
  return safeEqual(cookies.app_key, cookieToken());
}
function validWeek(w) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(w || "")) return false;
  const d = new Date(`${w}T12:00:00Z`);
  return !Number.isNaN(d) && d.toISOString().slice(0, 10) === w;
}
function cleanName(v) {
  const name = typeof v === "string" ? v.trim() : "";
  return name.length >= 1 && name.length <= 120 ? name : null;
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, "http://localhost");
    const p = url.pathname;
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "no-referrer");

    if (p === "/health") return sendJson(res, 200, { ok: true });

    if (p.startsWith("/api/")) {
      if (p === "/api/login" && req.method === "POST") {
        if (!APP_KEY) return sendJson(res, 200, { ok: true });
        const body = await readBody(req);
        if (!safeEqual(body.key, APP_KEY)) return sendJson(res, 401, { error: "Clave incorrecta" });
        return sendJson(res, 200, { ok: true }, {
          "Set-Cookie": `app_key=${cookieToken()}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${60 * 60 * 24 * 365}${req.headers["x-forwarded-proto"] === "https" ? "; Secure" : ""}`,
        });
      }
      if (!authorized(req)) return sendJson(res, 401, { error: "No autorizado" });

      if (p === "/api/items" && req.method === "GET") {
        const week = url.searchParams.get("week");
        if (!validWeek(week)) return sendJson(res, 400, { error: "Semana no válida" });
        const items = db.prepare("SELECT id, name FROM shopping_list_items WHERE week_start = ? ORDER BY id").all(week);
        return sendJson(res, 200, { items });
      }
      if (p === "/api/items" && req.method === "POST") {
        const body = await readBody(req);
        const name = cleanName(body.name);
        if (!name || !validWeek(body.week_start)) return sendJson(res, 400, { error: "Datos no válidos" });
        const r = db.prepare("INSERT INTO shopping_list_items (name, week_start) VALUES (?, ?)").run(name, body.week_start);
        return sendJson(res, 201, { item: { id: Number(r.lastInsertRowid), name } });
      }
      if (p === "/api/items/delete" && req.method === "POST") {
        const body = await readBody(req);
        const ids = Array.isArray(body.ids) ? body.ids.filter(Number.isInteger) : [];
        if (!ids.length || ids.length > 500) return sendJson(res, 400, { error: "Datos no válidos" });
        const stmt = db.prepare("DELETE FROM shopping_list_items WHERE id = ?");
        let deleted = 0;
        db.exec("BEGIN");
        try { for (const id of ids) deleted += Number(stmt.run(id).changes); db.exec("COMMIT"); }
        catch (e) { db.exec("ROLLBACK"); throw e; }
        return sendJson(res, 200, { deleted });
      }
      if (p === "/api/items" && req.method === "DELETE") {
        const week = url.searchParams.get("week");
        if (!validWeek(week)) return sendJson(res, 400, { error: "Semana no válida" });
        const r = db.prepare("DELETE FROM shopping_list_items WHERE week_start = ?").run(week);
        return sendJson(res, 200, { deleted: Number(r.changes) });
      }
      const itemMatch = p.match(/^\/api\/items\/(\d+)$/);
      if (itemMatch && req.method === "DELETE") {
        const r = db.prepare("DELETE FROM shopping_list_items WHERE id = ?").run(Number(itemMatch[1]));
        return sendJson(res, 200, { deleted: Number(r.changes) });
      }

      if (p === "/api/quick-picks" && req.method === "GET") {
        const items = db.prepare("SELECT id, name, emoji, color FROM shopping_quick_picks ORDER BY name COLLATE NOCASE").all();
        return sendJson(res, 200, { items });
      }
      if (p === "/api/quick-picks" && req.method === "POST") {
        const body = await readBody(req);
        const name = cleanName(body.name);
        const emoji = typeof body.emoji === "string" && body.emoji.length <= 16 ? body.emoji : "";
        const color = /^#[0-9a-fA-F]{6}$/.test(body.color || "") ? body.color : "#d4edda";
        if (!name) return sendJson(res, 400, { error: "Datos no válidos" });
        const r = db.prepare("INSERT INTO shopping_quick_picks (name, emoji, color) VALUES (?, ?, ?)").run(name, emoji, color);
        return sendJson(res, 201, { item: { id: Number(r.lastInsertRowid), name, emoji, color } });
      }
      const qpMatch = p.match(/^\/api\/quick-picks\/(\d+)$/);
      if (qpMatch && req.method === "DELETE") {
        const r = db.prepare("DELETE FROM shopping_quick_picks WHERE id = ?").run(Number(qpMatch[1]));
        return sendJson(res, 200, { deleted: Number(r.changes) });
      }
      return sendJson(res, 404, { error: "No encontrado" });
    }

    const entry = STATIC[p];
    if (!entry || req.method !== "GET") { res.writeHead(404); return res.end("No encontrado"); }
    const file = path.join(__dirname, entry[0]);
    if (!fs.existsSync(file)) { res.writeHead(404); return res.end("No encontrado"); }
    res.writeHead(200, { "Content-Type": entry[1], "Cache-Control": "no-cache" });
    fs.createReadStream(file).pipe(res);
  } catch (err) {
    console.error(err);
    if (!res.headersSent) sendJson(res, 500, { error: "Error del servidor" });
  }
});

server.listen(PORT, () => console.log(`NFC-compra escuchando en ${PORT}, datos en ${DATA_DIR}`));
