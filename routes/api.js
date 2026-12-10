const express = require("express");
const { createClientFromEnv } = require("@aws-amplifygen3/backend-client-js");

const router = express.Router();

// Server-side client: reads AMPLIFY_BACKEND_URL and AMPLIFY_BACKEND_PUBLISHABLE_KEY,
// which `local run` and every deployment set. It calls the Data API as `anon`, so it
// can read the public catalog and nothing else — orders are fetched by the browser
// with the signed-in user's session instead.
let backend;
function catalog() {
  if (!backend) backend = createClientFromEnv();
  return backend;
}

// createClientFromEnv() throws until the app has a backend, so every route that
// queries one answers 503 rather than leaving the request hanging.
function withCatalog(handler) {
  return async (req, res) => {
    let client;
    try {
      client = catalog();
    } catch {
      return res.status(503).json({ error: "backend not configured" });
    }
    try {
      await handler(req, res, client);
    } catch (err) {
      console.error("catalog request failed:", err);
      if (!res.headersSent) res.status(502).json({ error: "catalog unavailable" });
    }
  };
}

const COLUMNS = "id, name, brand, category, price, rating, image, description";

// GET /api/products?category=&brand=&search=
router.get("/products", withCatalog(async (req, res, client) => {
  const { category, brand, search } = req.query;
  let query = client.from("products").select(COLUMNS).order("id");
  if (category) query = query.ilike("category", category);
  if (brand) query = query.ilike("brand", brand);
  if (search) query = query.or(`name.ilike.*${search}*,description.ilike.*${search}*`);

  const { data, error } = await query;
  if (error) {
    console.error("products query failed:", error.code, error.message);
    return res.status(502).json({ error: error.code });
  }
  res.json(data);
}));

router.get("/products/:id", withCatalog(async (req, res, client) => {
  const { data, error } = await client
    .from("products")
    .select(COLUMNS)
    .eq("id", req.params.id)
    .maybeSingle();
  if (error) {
    console.error("product query failed:", error.code, error.message);
    return res.status(502).json({ error: error.code });
  }
  if (!data) return res.status(404).json({ error: "Product not found" });
  res.json(data);
}));

// The browser's backend address. Both values are safe to send to a browser: the
// publishable key only grants `anon` (or the signed-in user's role), so each
// table's row level security protects the data. Serving them here means the
// client bundle carries no environment values and needs no build-time wiring.
router.get("/config", (req, res) => {
  const backendUrl = process.env.AMPLIFY_BACKEND_URL;
  const publishableKey = process.env.AMPLIFY_BACKEND_PUBLISHABLE_KEY;
  if (!backendUrl || !publishableKey) {
    return res.status(503).json({ error: "backend not configured" });
  }
  res.json({ backendUrl, publishableKey });
});

router.get("/health", (req, res) => res.json({ status: "ok" }));

module.exports = router;
