import { api, byId, element, money } from "./common.js";

const keySlot = "club-retro-checkout-key";
const cartSlot = "club-retro-checkout-cart";
const form = byId("checkout-form");
const product = byId("product");
const cart = new Map();
let inventory = new Map();
let shipping = 0;
let busy = true;
let checkoutKey = sessionStorage.getItem(keySlot);

function subtotal() {
  return [...cart].reduce((sum, [sku, quantity]) => sum + inventory.get(sku).price_paise * quantity, 0);
}

function quantityLimit(sku) {
  return Math.min(inventory.get(sku).available, 10);
}

function updatePicker() {
  const item = inventory.get(product.value);
  byId("product-price").textContent = item ? money(item.price_paise) : "";
  byId("add").disabled = busy || !item;
}

function render() {
  sessionStorage.setItem(cartSlot, JSON.stringify([...cart]));
  const selected = product.value;
  product.replaceChildren(new Option("Choose a jersey and size", ""));
  for (const item of inventory.values()) {
    const option = new Option(`${item.jersey} · ${item.size}`, item.sku);
    option.disabled = item.available <= (cart.get(item.sku) ?? 0) || (cart.size >= 10 && !cart.has(item.sku));
    product.append(option);
  }
  if ([...product.options].some((item) => item.value === selected && !item.disabled)) {
    product.value = selected;
  }

  const lines = byId("cart");
  lines.replaceChildren();
  for (const [sku, quantity] of cart) {
    const item = inventory.get(sku);
    const line = element("div", "", "cart-line");
    const description = element("div", "", "cart-description");
    description.append(element("strong", item.jersey), element("span", `Size ${item.size}`, "muted"));
    const controls = element("div", "", "quantity-control");
    const selector = document.createElement("select");
    selector.setAttribute("aria-label", `Quantity for ${item.jersey}, size ${item.size}`);
    selector.disabled = busy;
    for (let count = 1; count <= quantityLimit(sku); count++) {
      selector.add(new Option(String(count), String(count), false, count === quantity));
    }
    selector.addEventListener("change", () => {
      cart.set(sku, Number(selector.value));
      render();
      byId("cart").querySelectorAll("select")[Array.from(cart.keys()).indexOf(sku)].focus();
    });
    const remove = element("button", "Remove", "text-button");
    remove.type = "button";
    remove.disabled = busy;
    remove.setAttribute("aria-label", `Remove ${item.jersey}, size ${item.size}`);
    remove.addEventListener("click", () => {
      cart.delete(sku);
      render();
      product.focus();
    });
    controls.append(selector, remove);
    line.append(description, element("strong", money(item.price_paise * quantity)), controls);
    lines.append(line);
  }
  const total = subtotal();
  byId("subtotal").textContent = money(total);
  byId("delivery").textContent = cart.size ? money(shipping) : "—";
  byId("total").textContent = cart.size ? money(total + shipping) : "—";
  byId("cart-message").textContent = cart.size ? "" : "Add a jersey to place an order.";
  product.disabled = busy || inventory.size === 0;
  updatePicker();
  byId("place").disabled = busy || cart.size === 0;
}

async function loadCatalog() {
  const data = await api("/api/catalog");
  inventory = new Map(data.items.map((item) => [item.sku, item]));
  shipping = data.shipping_paise;
  let changed = false;
  for (const [sku, quantity] of cart) {
    const limit = inventory.has(sku) ? quantityLimit(sku) : 0;
    if (limit < quantity) {
      changed = true;
      if (limit) cart.set(sku, limit);
      else cart.delete(sku);
    }
  }
  return changed;
}

function showError(message) {
  const status = byId("checkout-error");
  status.textContent = message;
  status.hidden = !message;
}

function showReceipt(receipt) {
  cart.clear();
  sessionStorage.removeItem(cartSlot);
  form.reset();
  byId("checkout").hidden = true;
  byId("confirmation").hidden = false;
  byId("receipt-ref").textContent = receipt.order_ref;
  byId("receipt-total").textContent = money(receipt.total_paise);
  byId("confirmed-title").focus();
}

async function lookupReceipt() {
  if (!checkoutKey) return false;
  try {
    showReceipt(await api("/api/checkout/receipt", "POST", { checkout_key: checkoutKey }));
    return true;
  } catch (error) {
    if (error.status === 404) return false;
    throw error;
  }
}

product.addEventListener("change", updatePicker);

byId("add").addEventListener("click", () => {
  const sku = product.value;
  const quantity = cart.get(sku) ?? 0;
  if (!inventory.has(sku) || quantity >= quantityLimit(sku) || (cart.size >= 10 && !cart.has(sku))) {
    byId("cart-message").textContent = "That size or quantity cannot be added to this order.";
    return;
  }
  cart.set(sku, quantity + 1);
  render();
  (byId("add").disabled ? product : byId("add")).focus();
});

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (busy || !cart.size) return;
  busy = true;
  const customer = Object.fromEntries(new FormData(form));
  const items = [...cart].map(([sku, quantity]) => ({ sku, quantity }));
  const total = subtotal() + shipping;
  checkoutKey ||= crypto.randomUUID();
  sessionStorage.setItem(keySlot, checkoutKey);
  showError("");
  render();
  byId("place").textContent = "Placing order…";
  try {
    showReceipt(await api("/api/checkout", "POST", {
      checkout_key: checkoutKey,
      customer,
      items,
      expected_total_paise: total,
    }));
  } catch (error) {
    let message = error.message;
    if (error.code === "checkout_key_reused") {
      try {
        if (await lookupReceipt()) return;
      } catch (lookupError) {
        message = lookupError.message;
      }
    } else if (error.code === "unavailable_stock" || error.code === "price_changed") {
      try {
        await loadCatalog();
        message += " Your order summary has been refreshed.";
      } catch {
        message += " Reload to refresh your cart.";
      }
    }
    if (error.fields?.length) {
      const { field, message: validation } = error.fields[0];
      const input = form.elements.namedItem(field.replace(/^customer\./, ""));
      if (input) {
        input.setAttribute("aria-invalid", "true");
        input.focus();
      }
      message = validation;
    }
    showError(message);
  } finally {
    busy = false;
    byId("place").textContent = "Place order";
    if (byId("confirmation").hidden) render();
  }
});

form.addEventListener("input", (event) => event.target.removeAttribute("aria-invalid"));

byId("start-again").addEventListener("click", () => {
  sessionStorage.removeItem(keySlot);
  sessionStorage.removeItem(cartSlot);
  window.location.assign("/checkout");
});

async function start() {
  try {
    let previousCart = [];
    try {
      previousCart = JSON.parse(sessionStorage.getItem(cartSlot) ?? "[]");
    } catch {
      sessionStorage.removeItem(cartSlot);
    }
    if (Array.isArray(previousCart)) {
      for (const line of previousCart) {
        if (Array.isArray(line) && typeof line[0] === "string" && Number.isInteger(line[1]) && line[1] > 0) {
          cart.set(line[0], Math.min(line[1], 10));
        }
      }
    }
    byId("already-open").hidden = !checkoutKey;
    if (await lookupReceipt()) return;
    const changed = await loadCatalog();
    busy = false;
    render();
    if (changed) showError("Some sizes or quantities have changed. Review your order summary.");
  } catch (error) {
    byId("cart-message").textContent = "Reload to try loading the catalog again.";
    showError(error.message);
  } finally {
    byId("already-open").hidden = true;
  }
}

start();
