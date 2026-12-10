import { api } from "./backend.js";

const API = "/api";
const CART_KEY = "camera-store.cart";

let activeCategory = "All";
let searchQuery = "";
let cart = loadCart();
let user = null;

const $ = (sel) => document.querySelector(sel);
const money = (n) => `$${Number(n).toLocaleString()}`;

// ---------- Products (served by Express, which reads the database) ----------
async function loadProducts() {
  const params = new URLSearchParams();
  if (activeCategory !== "All") params.set("category", activeCategory);
  if (searchQuery) params.set("search", searchQuery);
  const res = await fetch(`${API}/products?${params}`);
  const body = await res.json();
  if (!res.ok) {
    $("#grid").innerHTML = `<p class="notice">Could not load the catalog: ${body.error ?? res.status}</p>`;
    return;
  }
  renderGrid(body);
}

function renderGrid(products) {
  const grid = $("#grid");
  if (!products.length) {
    grid.innerHTML = `<p class="notice">No cameras match your search.</p>`;
    return;
  }
  grid.innerHTML = products.map(p => `
    <article class="card">
      <img src="${p.image}" alt="${p.name}" loading="lazy" />
      <div class="card-body">
        <div class="card-meta"><span>${p.brand}</span><span>${p.category}</span></div>
        <h3>${p.name}</h3>
        <p class="desc">${p.description}</p>
        <div class="rating">★ ${p.rating}</div>
        <div class="card-footer">
          <span class="price">${money(p.price)}</span>
          <button class="btn btn-primary" data-add="${p.id}">Add to Cart</button>
        </div>
      </div>
    </article>
  `).join("");
  grid.querySelectorAll("[data-add]").forEach(b =>
    b.addEventListener("click", () => addToCart(Number(b.dataset.add))));
}

function renderFilters() {
  const cats = ["All", "Mirrorless", "DSLR", "Compact", "Action"];
  $("#filters").innerHTML = cats.map(c =>
    `<button class="chip ${c === activeCategory ? "active" : ""}" data-cat="${c}">${c}</button>`
  ).join("");
  $("#filters").querySelectorAll("[data-cat]").forEach(b =>
    b.addEventListener("click", () => {
      activeCategory = b.dataset.cat;
      renderFilters();
      loadProducts();
    }));
}

// ---------- Cart (kept in the browser until checkout writes the order) ----------
function loadCart() {
  try { return JSON.parse(localStorage.getItem(CART_KEY)) ?? []; } catch { return []; }
}

function saveCart() {
  localStorage.setItem(CART_KEY, JSON.stringify(cart));
  renderCart();
}

async function addToCart(productId) {
  const res = await fetch(`${API}/products/${productId}`);
  const product = await res.json();
  if (!res.ok) return toast(product.error ?? "Product not found");
  const item = cart.find(i => i.productId === product.id);
  if (item) item.quantity += 1;
  else cart.push({
    productId: product.id,
    name: product.name,
    price: Number(product.price),
    image: product.image,
    quantity: 1
  });
  saveCart();
  toast("Added to cart ✓");
}

function updateQty(productId, quantity) {
  if (quantity <= 0) cart = cart.filter(i => i.productId !== productId);
  else cart.find(i => i.productId === productId).quantity = quantity;
  saveCart();
}

function cartTotal() {
  return cart.reduce((sum, i) => sum + i.price * i.quantity, 0);
}

function renderCart() {
  $("#cart-count").textContent = cart.reduce((s, i) => s + i.quantity, 0);
  $("#cart-total").textContent = money(cartTotal());
  const box = $("#cart-items");
  if (!cart.length) {
    box.innerHTML = `<p class="empty-cart">Your cart is empty 📷</p>`;
    return;
  }
  box.innerHTML = cart.map(i => `
    <div class="cart-item">
      <img src="${i.image}" alt="${i.name}" />
      <div class="cart-item-info">
        <h4>${i.name}</h4>
        <div class="ci-price">${money(i.price)}</div>
      </div>
      <div class="qty">
        <button data-qty="${i.productId}" data-to="${i.quantity - 1}">−</button>
        <span>${i.quantity}</span>
        <button data-qty="${i.productId}" data-to="${i.quantity + 1}">+</button>
      </div>
    </div>
  `).join("");
  box.querySelectorAll("[data-qty]").forEach(b =>
    b.addEventListener("click", () => updateQty(Number(b.dataset.qty), Number(b.dataset.to))));
}

// ---------- Sign-in ----------
async function refreshSession() {
  user = await (await api()).getUser();
  renderAccount();
  if (user) loadOrders();
}

function renderAccount() {
  const box = $("#account");
  if (user) {
    box.innerHTML = `
      <span class="who">${user.email}</span>
      <button id="sign-out" class="chip">Sign out</button>`;
    $("#sign-out").addEventListener("click", signOut);
    $("#auth-forms").classList.add("hidden");
    $("#orders-panel").classList.remove("hidden");
    $("#checkout-form").classList.remove("hidden");
    $("#checkout-gate").classList.add("hidden");
    $("#co-name").value = user.name ?? "";
  } else {
    box.innerHTML = `<button id="open-auth" class="chip">Sign in</button>`;
    $("#open-auth").addEventListener("click", () => $("#auth-forms").classList.toggle("hidden"));
    $("#orders-panel").classList.add("hidden");
    $("#checkout-form").classList.add("hidden");
    $("#checkout-gate").classList.remove("hidden");
  }
}

async function signUp(event) {
  event.preventDefault();
  const { error } = await (await api()).signUp({
    email: $("#su-email").value,
    password: $("#su-password").value,
    name: $("#su-name").value
  });
  if (error) return toast(signInMessage(error));
  event.target.reset();
  await refreshSession();
  toast("Welcome aboard 🎉");
}

async function signIn(event) {
  event.preventDefault();
  const { error } = await (await api()).signIn({
    email: $("#si-email").value,
    password: $("#si-password").value
  });
  if (error) return toast(signInMessage(error));
  event.target.reset();
  await refreshSession();
  toast("Signed in ✓");
}

async function signOut() {
  await (await api()).signOut();
  user = null;
  renderAccount();
  toast("Signed out");
}

function signInMessage(code) {
  switch (code) {
    case "INVALID_EMAIL_OR_PASSWORD": return "That email and password don't match.";
    case "USER_ALREADY_EXISTS": return "That email already has an account — sign in instead.";
    case "PASSWORD_TOO_SHORT": return "Pick a password of at least 8 characters.";
    default: return "Sign-in is not available right now.";
  }
}

// ---------- Orders (rows the signed-in user owns) ----------
async function checkout(event) {
  event.preventDefault();
  if (!user) return toast("Sign in to place an order");
  if (!cart.length) return toast("Your cart is empty");

  const { data: order, error } = await (await api()).placeOrder({
    fullName: $("#co-name").value,
    items: cart.map(i => ({
      product_id: i.productId,
      product_name: i.name,
      unit_price: i.price,
      quantity: i.quantity
    }))
  });
  if (error) return toast(`Order failed: ${error}`);

  cart = [];
  saveCart();
  closeDrawer();
  await loadOrders();
  toast(`Order #${order.id} placed — ${money(order.total)} 🎉`);
}

async function loadOrders() {
  const { data, error } = await (await api()).listOrders();
  const box = $("#orders");
  if (error) {
    box.innerHTML = `<p class="notice">Could not load your orders: ${error}</p>`;
    return;
  }
  if (!data.length) {
    box.innerHTML = `<p class="notice">No orders yet. Your orders are visible only to you.</p>`;
    return;
  }
  box.innerHTML = data.map(o => `
    <div class="order">
      <div class="order-head">
        <strong>Order #${o.id}</strong>
        <span class="badge">${o.status}</span>
        <span class="order-total">${money(o.total)}</span>
      </div>
      <div class="order-date">${new Date(o.created_at).toLocaleString()}</div>
      <ul class="order-items">
        ${o.order_items.map(i => `<li>${i.quantity} × ${i.product_name} — ${money(i.unit_price)}</li>`).join("")}
      </ul>
    </div>
  `).join("");
}

// ---------- UI helpers ----------
function openDrawer() { $("#drawer").classList.remove("hidden"); $("#overlay").classList.remove("hidden"); }
function closeDrawer() { $("#drawer").classList.add("hidden"); $("#overlay").classList.add("hidden"); }

let toastTimer;
function toast(message) {
  const t = $("#toast");
  t.textContent = message;
  t.classList.remove("hidden");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.add("hidden"), 2600);
}

// ---------- Init ----------
$("#cart-btn").addEventListener("click", openDrawer);
$("#close-drawer").addEventListener("click", closeDrawer);
$("#overlay").addEventListener("click", closeDrawer);
$("#sign-up-form").addEventListener("submit", signUp);
$("#sign-in-form").addEventListener("submit", signIn);
$("#checkout-form").addEventListener("submit", checkout);

let searchTimer;
$("#search").addEventListener("input", (event) => {
  clearTimeout(searchTimer);
  const value = event.target.value.trim();
  searchTimer = setTimeout(() => { searchQuery = value; loadProducts(); }, 250);
});

renderFilters();
renderCart();
loadProducts();

refreshSession().catch(() => {
  $("#account").innerHTML = `<span class="who">Backend not configured</span>`;
});
