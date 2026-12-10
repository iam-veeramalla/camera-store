// One API surface, two implementations. GET /api/config says which mode the server
// is in: "local" (Docker: Express + Postgres only) or Amplify Gen 3, whose backend
// URL and publishable key it hands over. The UI in client.js never knows which.
import { createClient } from "@aws-amplifygen3/backend-client-js";

let pending;

// --- Amplify Gen 3: the browser talks to the Data API with the user's own JWT ---
function amplifyApi(client) {
  return {
    mode: "amplify",

    async getUser() {
      const { data } = await client.auth.getSession();
      return data.session?.user ?? null;
    },

    async signUp({ email, password, name }) {
      const created = await client.auth.signUp.email({ email, password, name });
      if (created.error) return { error: created.error.code };
      const signedIn = await client.auth.signIn.email({ email, password });
      return signedIn.error ? { error: signedIn.error.code } : {};
    },

    async signIn({ email, password }) {
      const { error } = await client.auth.signIn.email({ email, password });
      return error ? { error: error.code } : {};
    },

    async signOut() {
      await client.auth.signOut();
    },

    async placeOrder({ fullName, items }) {
      const total = items.reduce((sum, i) => sum + i.unit_price * i.quantity, 0);
      const order = await client.from("orders").insert({ full_name: fullName, total }).select().single();
      if (order.error) return { error: order.error.code };

      const lines = await client.from("order_items").insert(
        items.map(i => ({ ...i, order_id: order.data.id })));
      if (lines.error) {
        await client.from("orders").delete().eq("id", order.data.id);
        return { error: lines.error.code };
      }
      return { data: order.data };
    },

    async listOrders() {
      const { data, error } = await client
        .from("orders")
        .select("id, full_name, total, status, created_at, order_items(product_name, unit_price, quantity)")
        .order("created_at", { ascending: false });
      return error ? { error: error.code } : { data };
    }
  };
}

// --- Local Docker: Express owns the session, Postgres owns the rules ---
function localApi() {
  async function call(path, options = {}) {
    const res = await fetch(`/api${path}`, {
      headers: options.body ? { "content-type": "application/json" } : undefined,
      ...options,
      body: options.body ? JSON.stringify(options.body) : undefined
    });
    const body = res.status === 204 ? {} : await res.json().catch(() => ({}));
    return res.ok ? { data: body } : { error: body.error ?? String(res.status) };
  }

  return {
    mode: "local",
    async getUser() { return (await call("/auth/session")).data?.user ?? null; },
    signUp: ({ email, password, name }) => call("/auth/sign-up", { method: "POST", body: { email, password, name } }),
    signIn: ({ email, password }) => call("/auth/sign-in", { method: "POST", body: { email, password } }),
    signOut: () => call("/auth/sign-out", { method: "POST" }),
    placeOrder: ({ fullName, items }) => call("/orders", { method: "POST", body: { full_name: fullName, items } }),
    listOrders: () => call("/orders")
  };
}

async function connect() {
  const res = await fetch("/api/config");
  const config = await res.json();
  if (!res.ok) throw new Error(config.error ?? "backend not configured");
  if (config.mode === "local") return localApi();
  if (!config.backendUrl) throw new Error("backend not configured");
  // The publishable key only grants `anon`, so row level security protects the data.
  return amplifyApi(createClient(config.backendUrl, config.publishableKey));
}

export function api() {
  if (!pending) pending = connect();
  return pending;
}
