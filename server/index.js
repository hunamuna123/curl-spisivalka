import express from "express";
import multer from "multer";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const PORT = process.env.PORT || 8090;
const PUBLIC_BASE = (process.env.PUBLIC_BASE || "http://hunadev.ru").replace(/\/+$/, "");

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, "data");
const UPLOAD_DIR = path.join(DATA_DIR, "uploads");
const DB_FILE = path.join(DATA_DIR, "db.json");

fs.mkdirSync(UPLOAD_DIR, { recursive: true });

function loadDb() {
  try {
    return JSON.parse(fs.readFileSync(DB_FILE, "utf8"));
  } catch {
    return {};
  }
}
function saveDb(db) {
  fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2));
}
let db = loadDb();

function clientIp(req) {
  const xff = req.headers["x-forwarded-for"];
  if (xff) return String(xff).split(",")[0].trim();
  return (req.socket?.remoteAddress || "").replace("::ffff:", "");
}

function fmtSize(n) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / 1024 / 1024).toFixed(1)} MB`;
  return `${(n / 1024 / 1024 / 1024).toFixed(2)} GB`;
}

function fmtDate(ts) {
  const d = new Date(ts);
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

const NAME_RE = /^[A-Za-z0-9_-]{1,40}$/;
const RESERVED = new Set(["admin", "api", "ls", "healthz", "favicon.ico", ""]);
function validateName(name, { allowSelf } = {}) {
  if (!NAME_RE.test(name))
    return "Только латиница, цифры, дефис и _ (1–40 символов)";
  if (RESERVED.has(name)) return "Это слово зарезервировано";
  if (db[name] && name !== allowSelf) return "Такое название уже занято";
  return null;
}

function withUrl(r) {
  return {
    ...r,
    url: `${PUBLIC_BASE}/${r.name}`,
    cmd: `curl -OJ ${PUBLIC_BASE}/${r.name}`,
  };
}
function allFiles() {
  return Object.values(db).sort((a, b) => b.createdAt - a.createdAt);
}

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, UPLOAD_DIR),
  filename: (_req, _file, cb) => cb(null, `${Date.now()}-${Math.random().toString(36).slice(2)}`),
});
const upload = multer({ storage, limits: { fileSize: 5 * 1024 * 1024 * 1024 } });

const app = express();
app.disable("x-powered-by");
app.set("trust proxy", true);
app.use(express.json());

app.post("/api/upload", upload.single("file"), (req, res) => {
  const file = req.file;
  if (!file) return res.status(400).json({ error: "Файл не выбран" });

  const name = String(req.body.name || "").trim();
  const err = validateName(name);
  if (err) {
    try { fs.unlinkSync(path.join(UPLOAD_DIR, file.filename)); } catch {}
    return res.status(err.includes("занято") ? 409 : 400).json({ error: err });
  }

  const rec = {
    name,
    filename: Buffer.from(file.originalname, "latin1").toString("utf8"),
    uploader: (req.body.uploader || "").trim(),
    group: (req.body.group || "").trim(),
    ip: clientIp(req),
    size: file.size,
    type: file.mimetype,
    stored: file.filename,
    createdAt: Date.now(),
  };
  db[name] = rec;
  saveDb(db);
  res.json({ file: withUrl(rec) });
});

app.get("/api/files", (_req, res) => {
  res.json({ base: PUBLIC_BASE, files: allFiles().map(withUrl) });
});

app.patch("/api/files/:name", (req, res) => {
  const rec = db[req.params.name];
  if (!rec) return res.status(404).json({ error: "not found" });

  if (typeof req.body.uploader === "string") rec.uploader = req.body.uploader.trim();
  if (typeof req.body.group === "string") rec.group = req.body.group.trim();

  if (typeof req.body.name === "string") {
    const next = req.body.name.trim();
    if (next !== rec.name) {
      const err = validateName(next, { allowSelf: rec.name });
      if (err) return res.status(err.includes("занято") ? 409 : 400).json({ error: err });
      delete db[rec.name];
      rec.name = next;
      db[next] = rec;
    }
  }
  saveDb(db);
  res.json(withUrl(rec));
});

app.delete("/api/files/:name", (req, res) => {
  const rec = db[req.params.name];
  if (!rec) return res.status(404).json({ error: "not found" });
  try {
    fs.unlinkSync(path.join(UPLOAD_DIR, rec.stored));
  } catch {}
  delete db[req.params.name];
  saveDb(db);
  res.json({ ok: true });
});

function renderText() {
  const files = allFiles();
  const lines = [];
  lines.push("");
  lines.push(`  hunadev cdn  —  ${files.length} file(s)`);
  lines.push(`  download:  curl -OJ ${PUBLIC_BASE}/<name>     (keeps the original filename)`);
  lines.push("");
  if (!files.length) {
    lines.push("  (empty)");
    lines.push("");
    return lines.join("\n");
  }
  const groups = {};
  for (const f of files) {
    const g = f.group || "ungrouped";
    (groups[g] ||= []).push(f);
  }
  const w = { name: 4, file: 4, size: 4, who: 2 };
  for (const f of files) {
    w.name = Math.max(w.name, f.name.length);
    w.file = Math.max(w.file, f.filename.length);
    w.size = Math.max(w.size, fmtSize(f.size).length);
    w.who = Math.max(w.who, (f.uploader || f.ip || "-").length);
  }
  const pad = (s, n) => String(s).padEnd(n);
  for (const g of Object.keys(groups).sort()) {
    lines.push(`  [ ${g} ]`);
    for (const f of groups[g]) {
      const who = f.uploader ? `${f.uploader} (${f.ip})` : f.ip || "-";
      lines.push(
        `    ${pad(f.name, w.name)}  ${pad(f.filename, w.file)}  ${pad(fmtSize(f.size), w.size)}  ${fmtDate(
          f.createdAt
        )}  ${pad(who, w.who)}  ${PUBLIC_BASE}/${f.name}`
      );
    }
    lines.push("");
  }
  return lines.join("\n");
}

app.get("/ls", (_req, res) => {
  res.type("text/plain; charset=utf-8").send(renderText());
});

const PANEL_DIR = path.join(__dirname, "public");
if (fs.existsSync(PANEL_DIR)) {
  app.use("/admin", express.static(PANEL_DIR));
  app.get(/^\/admin(\/.*)?$/, (_req, res) => {
    res.sendFile(path.join(PANEL_DIR, "index.html"));
  });
}

app.get("/", (req, res) => {
  const accept = req.headers["accept"] || "";
  if (accept.includes("text/html")) return res.redirect("/admin/");
  res.type("text/plain; charset=utf-8").send(renderText());
});
app.get("/healthz", (_req, res) => res.send("ok"));

function serveFile(req, res) {
  const rec = db[req.params.name];
  if (!rec) return res.status(404).send("not found");
  const filePath = path.join(UPLOAD_DIR, rec.stored);
  if (!fs.existsSync(filePath)) return res.status(410).send("gone");
  res.download(filePath, rec.filename);
}
app.get("/:name", serveFile);
app.get("/:name/:file", serveFile);

app.listen(PORT, () => {
  console.log(`hunadev-cdn listening on :${PORT} (public ${PUBLIC_BASE})`);
});
