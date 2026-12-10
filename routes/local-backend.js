// Local Docker mode: what Amplify Gen 3's auth server and Data API do in the cloud,
// done here by Express against the Postgres container.
//
// The point worth demoing: this does NOT bypass row level security. Express connects
// as the `app` login role, which owns nothing, and every request runs inside a
// transaction that does `set local role` to anon or authenticated and sets
// request.jwt.claim.sub — the same claim auth.uid() reads in the cloud. The policies
// in migrations/ are what decide which rows come back, here and deployed.
const crypto = require("crypto");
const express = require("express");
const { Pool } = require("pg");

const router = express.Router();
const SESSION_COOKIE = "camera-store.session";
const SESSION_DAYS = 7;

const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 10 });

// --- password hashing (scrypt from node's crypto: no native build needed) ---
function hashPassword(password, salt = crypto.randomBytes(16).toString("hex")) {
  const derived = crypto.scryptSync(password, salt, 64).toString("hex");
  return `scrypt$${salt}$${derived}`;
}

function verifyPassword(password, stored) {
  const [, salt, expected] = stored.split("$");
  const actual = crypto.scryptSync(password, salt, 64).toString("hex");
  return crypto.timingSafeEqual(Buffer.from(actual, "hex"), Buffer.from(expected, "hex"));
}

// --- run a query as a role, with the signed-in user's id visible to auth.uid() ---
async function asRole(userId, work) {
  const client = await pool.connect();
  try {
    await client.query("begin");
    await client.query(`set local role ${userId ? "authenticated" : "anon"}`);
    await client.query("select set_config('request.jwt.claim.sub', $1, true)", [userId ?? ""]);
    const result = await work(client);
    await client.query("commit");
    return result;
  } catch (err) {
    await client.query("rollback").catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

function parseCookies(req) {
  return Object.fromEntries((req.headers.cookie ?? "").split(";").map(part => {
    const index = part.indexOf("=");
    return index < 0 ? ["", ""] : [part.slice(0, index).trim(), decodeURIComponent(part.slice(index + 1))];
  }));
}

// Sessions live in auth.session, so a container restart of the app keeps users signed in.
// Read with the pool's own privileges: it is the session lookup, not user data.
async function currentUser(req) {
  const token = parseCookies(req)[SESSION_COOKIE];
  if (!token) return null;
  const { rows } = await pool.query(
    `select u.id, u.email, u.name from auth.session s
       join auth."user" u on u.id = s.user_id
      where s.token = $1 and s.expires_at > now()`,
    [token]
  );
  return rows[0] ?? null;
}

async function startSession(res, userId) {
  const token = crypto.randomBytes(32).toString("hex");
  const expires = new Date(Date.now() + SESSION_DAYS * 86400_000);
  await pool.query("insert into auth.session (token, user_id, expires_at) values ($1, $2, $3)",
    [token, userId, expires]);
  res.cookie(SESSION_COOKIE, token, {
    httpOnly: true, sameSite: "lax", path: "/", expires,
    secure: process.env.NODE_ENV === "production"
  });
}

// Without this, a rejected promise in an async handler takes the process down
// instead of answering the request.
function route(handler) {
  return async (req, res) => {
    try {
      await handler(req, res);
    } catch (err) {
      console.error(`${req.method} ${req.originalUrl} failed:`, err.code ?? "", err.message);
      if (!res.headersSent) res.status(500).json({ error: "SERVER_ERROR" });
    }
  };
}

function requireUser(handler) {
  return route(async (req, res) => {
    const user = await currentUser(req);
    if (!user) return res.status(401).json({ error: "NOT_SIGNED_IN" });
    await handler(req, res, user);
  });
}

// ---------- auth ----------
router.post("/auth/sign-up", route(async (req, res) => {
  const { email, password, name } = req.body ?? {};
  if (!email || !password) return res.status(400).json({ error: "EMAIL_AND_PASSWORD_REQUIRED" });
  if (String(password).length < 8) return res.status(400).json({ error: "PASSWORD_TOO_SHORT" });

  const id = crypto.randomUUID();
  try {
    await pool.query(
      `insert into auth."user" (id, email, name, password_hash) values ($1, $2, $3, $4)`,
      [id, String(email).toLowerCase(), name ?? "", hashPassword(String(password))]
    );
  } catch (err) {
    if (err.code === "23505") return res.status(409).json({ error: "USER_ALREADY_EXISTS" });
    throw err;
  }
  await startSession(res, id);
  res.status(201).json({ user: { id, email: String(email).toLowerCase(), name: name ?? "" } });
}));

router.post("/auth/sign-in", route(async (req, res) => {
  const { email, password } = req.body ?? {};
  const { rows } = await pool.query(
    `select id, email, name, password_hash from auth."user" where email = $1`,
    [String(email ?? "").toLowerCase()]
  );
  const user = rows[0];
  if (!user || !verifyPassword(String(password ?? ""), user.password_hash)) {
    return res.status(401).json({ error: "INVALID_EMAIL_OR_PASSWORD" });
  }
  await startSession(res, user.id);
  res.json({ user: { id: user.id, email: user.email, name: user.name } });
}));

router.post("/auth/sign-out", route(async (req, res) => {
  const token = parseCookies(req)[SESSION_COOKIE];
  if (token) await pool.query("delete from auth.session where token = $1", [token]);
  res.clearCookie(SESSION_COOKIE, { path: "/" });
  res.status(204).end();
}));

router.get("/auth/session", route(async (req, res) => {
  res.json({ user: await currentUser(req) });
}));

// ---------- orders (RLS decides which rows, exactly as deployed) ----------
router.post("/orders", requireUser(async (req, res, user) => {
  const { full_name, items } = req.body ?? {};
  if (!full_name) return res.status(400).json({ error: "NAME_REQUIRED" });
  if (!Array.isArray(items) || !items.length) return res.status(400).json({ error: "CART_EMPTY" });

  const total = items.reduce((sum, i) => sum + Number(i.unit_price) * Number(i.quantity), 0);
  const order = await asRole(user.id, async (client) => {
    const { rows } = await client.query(
      `insert into public.orders (full_name, total) values ($1, $2) returning id, full_name, total, status, created_at`,
      [full_name, total]
    );
    const created = rows[0];
    for (const item of items) {
      await client.query(
        `insert into public.order_items (order_id, product_id, product_name, unit_price, quantity)
         values ($1, $2, $3, $4, $5)`,
        [created.id, item.product_id, item.product_name, item.unit_price, item.quantity]
      );
    }
    return created;
  });
  res.status(201).json(order);
}));

router.get("/orders", requireUser(async (req, res, user) => {
  const orders = await asRole(user.id, async (client) => {
    const { rows } = await client.query(
      `select o.id, o.full_name, o.total, o.status, o.created_at,
              coalesce(json_agg(json_build_object(
                'product_name', i.product_name,
                'unit_price', i.unit_price,
                'quantity', i.quantity
              ) order by i.id) filter (where i.id is not null), '[]') as order_items
         from public.orders o
         left join public.order_items i on i.order_id = o.id
        group by o.id
        order by o.created_at desc`
    );
    return rows;
  });
  res.json(orders);
}));

// ---------- catalog (read as anon: the public-read policy is what allows it) ----------
const COLUMNS = `id, name, brand, category, price, rating, image, description`;

router.get("/products", route(async (req, res) => {
  const { category, brand, search } = req.query;
  const products = await asRole(null, async (client) => {
    const { rows } = await client.query(
      `select ${COLUMNS} from public.products
        where ($1::text is null or category ilike $1)
          and ($2::text is null or brand ilike $2)
          and ($3::text is null or name ilike '%' || $3 || '%' or description ilike '%' || $3 || '%')
        order by id`,
      [category ?? null, brand ?? null, search ?? null]
    );
    return rows;
  });
  res.json(products);
}));

router.get("/products/:id", route(async (req, res) => {
  const product = await asRole(null, async (client) => {
    const { rows } = await client.query(
      `select ${COLUMNS} from public.products where id = $1`, [req.params.id]);
    return rows[0];
  });
  if (!product) return res.status(404).json({ error: "Product not found" });
  res.json(product);
}));

router.get("/config", (req, res) => res.json({ mode: "local" }));
router.get("/health", route(async (req, res) => {
  try {
    await pool.query("select 1");
    res.json({ status: "ok", mode: "local" });
  } catch {
    res.status(503).json({ status: "database unavailable" });
  }
}));

module.exports = router;
