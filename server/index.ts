import express from "express";
import { DatabaseSync } from "node:sqlite";
import { createHmac, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { authSchema, reportSchema, statusSchema } from "./schemas";

const app = express();
const port = Number(process.env.PORT ?? 3001);
const secret = process.env.SESSION_SECRET ?? "ecoguard-local-development-secret-change-me";
const loginAttempts = new Map<string, { count: number; resetAt: number }>();
const db = new DatabaseSync(process.env.DATABASE_PATH ?? resolve(process.cwd(), "ecoguard.sqlite"));
const here = dirname(fileURLToPath(import.meta.url));
app.use(express.json({ limit: "32kb" }));

db.exec(`
  PRAGMA journal_mode = WAL;
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, email TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'citizen',
    points INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE TABLE IF NOT EXISTS reports (
    id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL REFERENCES users(id),
    title TEXT NOT NULL, category TEXT NOT NULL, description TEXT NOT NULL,
    latitude REAL NOT NULL, longitude REAL NOT NULL, location TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'received', created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE TABLE IF NOT EXISTS report_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT, report_id INTEGER NOT NULL REFERENCES reports(id),
    actor_id INTEGER REFERENCES users(id), status TEXT NOT NULL, note TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
`);

const passwordHash = (password: string, salt = randomBytes(16).toString("hex")) =>
  `${salt}:${scryptSync(password, salt, 64).toString("hex")}`;
const verifyPassword = (password: string, hash: string) => {
  const [salt, expected] = hash.split(":");
  const actual = scryptSync(password, salt, 64);
  return timingSafeEqual(actual, Buffer.from(expected, "hex"));
};
const sign = (value: string) => createHmac("sha256", secret).update(value).digest("hex");
const sessionCookie = (id: number) => {
  const value = String(id);
  return `eg_session=${value}.${sign(value)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=604800${process.env.NODE_ENV === "production" ? "; Secure" : ""}`;
};
type User = { id: number; name: string; email: string; role: "citizen" | "admin"; points: number };
const getUser = (req: express.Request): User | null => {
  const token = req.headers.cookie?.match(/(?:^|;\s*)eg_session=(\d+)\.([a-f0-9]+)/);
  if (!token) return null;
  const expected = Buffer.from(sign(token[1]), "hex");
  const supplied = Buffer.from(token[2], "hex");
  if (expected.length !== supplied.length || !timingSafeEqual(expected, supplied)) return null;
  return db.prepare("SELECT id,name,email,role,points FROM users WHERE id=?").get(Number(token[1])) as User | undefined ?? null;
};
const requireUser = (req: express.Request, res: express.Response, admin = false) => {
  const user = getUser(req);
  if (!user) { res.status(401).json({ error: "Sign in to continue." }); return null; }
  if (admin && user.role !== "admin") { res.status(403).json({ error: "Administrator access required." }); return null; }
  return user;
};
if (process.env.NODE_ENV === "production" && !process.env.SESSION_SECRET) {
  throw new Error("SESSION_SECRET must be configured in production.");
}

// Seed demo credentials and data locally only; production admins must be explicitly configured.
const bootstrapEmail = process.env.BOOTSTRAP_ADMIN_EMAIL ?? (process.env.NODE_ENV === "production" ? undefined : "admin@ecoguard.local");
const bootstrapPassword = process.env.BOOTSTRAP_ADMIN_PASSWORD ?? (process.env.NODE_ENV === "production" ? undefined : "EcoGuard2026!");
if (bootstrapEmail && bootstrapPassword && !db.prepare("SELECT id FROM users WHERE email=?").get(bootstrapEmail)) {
  db.prepare("INSERT INTO users(name,email,password_hash,role) VALUES(?,?,?,'admin')")
    .run(process.env.BOOTSTRAP_ADMIN_NAME ?? "EcoGuard team", bootstrapEmail.toLowerCase(), passwordHash(bootstrapPassword));
}
if (process.env.NODE_ENV !== "production" && Number(db.prepare("SELECT COUNT(*) AS n FROM reports").get()?.n) === 0) {
  const demo = [
    ["Plastic along the river path", "Waste", "Bottles and packaging have collected beneath the footbridge.", 48.8566, 2.3522, "Canal Saint-Martin"],
    ["Oil sheen near the quay", "Water", "A visible film is spreading across the water beside the eastern steps.", 48.8612, 2.3651, "Quai de Valmy"],
    ["Damaged nesting area", "Wildlife", "The protective barrier around a nesting site is broken.", 48.8507, 2.3758, "Parc de Bercy"],
    ["Illegal dumping by the trail", "Waste", "Several bags and construction debris were left overnight.", 48.8681, 2.3432, "Jardin Villemin"],
  ];
  const add = db.prepare("INSERT INTO reports(user_id,title,category,description,latitude,longitude,location,status) VALUES(?,?,?,?,?,?,?,'in_progress')");
  const event = db.prepare("INSERT INTO report_events(report_id,status,note) VALUES(?,'in_progress','Local demonstration report')");
  for (const [title, category, description, latitude, longitude, location] of demo) {
    const result = add.run(1, title, category, description, latitude, longitude, location);
    event.run(Number(result.lastInsertRowid));
  }
}

app.get("/api/health", (_req, res) => res.json({ status: "ok" }));
app.post("/api/auth/register", (req, res) => {
  const parsed = authSchema.safeParse(req.body);
  if (!parsed.success || !parsed.data.name) return res.status(400).json({ error: parsed.error?.issues[0]?.message ?? "Name is required." });
  const { name, email, password } = parsed.data;
  try {
    const result = db.prepare("INSERT INTO users(name,email,password_hash) VALUES(?,?,?)").run(name, email.toLowerCase(), passwordHash(password));
    const user = db.prepare("SELECT id,name,email,role,points FROM users WHERE id=?").get(Number(result.lastInsertRowid)) as User;
    res.setHeader("Set-Cookie", sessionCookie(user.id));
    res.status(201).json({ user });
  } catch { res.status(409).json({ error: "An account with this email already exists." }); }
});
app.post("/api/auth/login", (req, res) => {
  const now = Date.now();
  const ip = req.ip ?? "unknown";
  const attempts = loginAttempts.get(ip) ?? { count: 0, resetAt: now + 60_000 };
  if (now > attempts.resetAt) { attempts.count = 0; attempts.resetAt = now + 60_000; }
  if (attempts.count >= 10) return res.status(429).json({ error: "Too many sign-in attempts. Wait a minute and try again." });
  attempts.count += 1;
  loginAttempts.set(ip, attempts);
  const parsed = authSchema.pick({ email: true, password: true }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Enter a valid email and password." });
  const row = db.prepare("SELECT * FROM users WHERE email=?").get(parsed.data.email.toLowerCase()) as (User & { password_hash: string }) | undefined;
  if (!row || !verifyPassword(parsed.data.password, row.password_hash)) return res.status(401).json({ error: "Email or password is incorrect." });
  loginAttempts.delete(ip);
  res.setHeader("Set-Cookie", sessionCookie(row.id));
  res.json({ user: { id: row.id, name: row.name, email: row.email, role: row.role, points: row.points } });
});
app.post("/api/auth/logout", (_req, res) => {
  res.setHeader("Set-Cookie", "eg_session=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0");
  res.json({ ok: true });
});
app.get("/api/auth/me", (req, res) => {
  const user = getUser(req);
  if (!user) return res.status(401).json({ error: "Not signed in." });
  res.json({ user });
});
app.get("/api/reports", (req, res) => {
  const user = requireUser(req, res);
  if (!user) return;
  const rows = user.role === "admin"
    ? db.prepare("SELECT r.*,u.name AS reporter FROM reports r JOIN users u ON r.user_id=u.id ORDER BY r.created_at DESC").all()
    : db.prepare("SELECT r.*,u.name AS reporter FROM reports r JOIN users u ON r.user_id=u.id WHERE r.user_id=? ORDER BY r.created_at DESC").all(user.id);
  res.json(rows);
});
app.get("/api/reports/public", (_req, res) => {
  res.json(db.prepare("SELECT id,title,category,description,latitude,longitude,location,status,created_at FROM reports ORDER BY created_at DESC").all());
});
app.post("/api/reports", (req, res) => {
  const user = requireUser(req, res);
  if (!user) return;
  const parsed = reportSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Check the report details." });
  const value = parsed.data;
  const result = db.prepare("INSERT INTO reports(user_id,title,category,description,latitude,longitude,location) VALUES(?,?,?,?,?,?,?)")
    .run(user.id, value.title, value.category, value.description, value.latitude, value.longitude, value.location);
  const id = Number(result.lastInsertRowid);
  db.prepare("INSERT INTO report_events(report_id,actor_id,status,note) VALUES(?,?,'received','Report submitted by citizen')").run(id, user.id);
  db.prepare("UPDATE users SET points=points+20 WHERE id=?").run(user.id);
  res.status(201).json(db.prepare("SELECT * FROM reports WHERE id=?").get(id));
});
app.get("/api/reports/:id/events", (req, res) => {
  const user = requireUser(req, res);
  if (!user) return;
  const report = db.prepare("SELECT user_id FROM reports WHERE id=?").get(Number(req.params.id)) as { user_id: number } | undefined;
  if (!report) return res.status(404).json({ error: "Report not found." });
  if (user.role !== "admin" && report.user_id !== user.id) return res.status(403).json({ error: "You can only view your own report history." });
  res.json(db.prepare("SELECT e.*,u.name AS actor FROM report_events e LEFT JOIN users u ON e.actor_id=u.id WHERE report_id=? ORDER BY e.created_at").all(Number(req.params.id)));
});
app.patch("/api/reports/:id/status", (req, res) => {
  const user = requireUser(req, res, true);
  if (!user) return;
  const parsed = statusSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Choose a status and add a short update." });
  const id = Number(req.params.id);
  if (!db.prepare("SELECT id FROM reports WHERE id=?").get(id)) return res.status(404).json({ error: "Report not found." });
  db.prepare("UPDATE reports SET status=?,updated_at=CURRENT_TIMESTAMP WHERE id=?").run(parsed.data.status, id);
  db.prepare("INSERT INTO report_events(report_id,actor_id,status,note) VALUES(?,?,?,?)").run(id, user.id, parsed.data.status, parsed.data.note);
  res.json(db.prepare("SELECT * FROM reports WHERE id=?").get(id));
});
app.get("/api/analytics", (req, res) => {
  if (!requireUser(req, res, true)) return;
  const totals = db.prepare("SELECT COUNT(*) AS total, SUM(status='received') AS received, SUM(status='in_progress') AS in_progress, SUM(status='resolved') AS resolved FROM reports").get();
  const categories = db.prepare("SELECT category,COUNT(*) AS count FROM reports GROUP BY category ORDER BY count DESC").all();
  const recent = db.prepare("SELECT date(created_at) AS day,COUNT(*) AS count FROM reports WHERE created_at >= date('now','-6 days') GROUP BY day ORDER BY day").all();
  res.json({ totals, categories, recent });
});
app.get("/api/leaderboard", (_req, res) => {
  res.json(db.prepare("SELECT name,points FROM users ORDER BY points DESC,created_at ASC LIMIT 10").all());
});

app.use(express.static(resolve(here, "../dist")));
app.get("/{*path}", (_req, res) => res.sendFile(resolve(here, "../dist/index.html")));
app.listen(port, () => console.log(`EcoGuard API listening at http://localhost:${port}`));
