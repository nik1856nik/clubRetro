import { api, byId, element, money } from "./common.js";

const BASE = "/api/admin";
const PAGE_SIZE = 20;
const reference = /^\/admin\/orders\/(CR-[A-F0-9]{12})$/.exec(window.location.pathname)?.[1];
const labels = {
  pending: "Pending",
  sending: "Sending",
  accepted: "Accepted by WhatsApp",
  delivered: "Delivered",
  failed: "Failed",
  review: "Check delivery",
  simulated: "Simulated",
};
const fulfillmentLabels = {new:"New",processing:"Processing",shipped:"Shipped",cancelled:"Cancelled"};
const nextStates = {new:["processing","cancelled"], processing:["shipped","cancelled"]};
let offset = 0;

function status(message) {
  byId("admin-status").textContent = message;
  byId("admin-status").hidden = !message;
}

function showPanel(panel) {
  for (const id of ["login-panel", "orders-list", "order-detail"]) byId(id).hidden = id !== panel;
  byId("logout").hidden = panel === "login-panel";
}

function renderList(orders) {
  const rows = byId("order-rows");
  rows.replaceChildren();
  for (const order of orders.slice(0, PAGE_SIZE)) {
    const row = element("a", "", "order-row");
    row.href = `/admin/orders/${order.ref}`;
    const identity = element("div", "", "order-identity");
    identity.append(
      element("strong", `${order.ref} · ${fulfillmentLabels[order.fulfillment_status]}`),
      element("time", new Date(order.created_at * 1000).toLocaleString("en-IN"), "muted"),
    );
    row.append(identity, element("span", money(order.subtotal_paise + order.shipping_paise)),
      element("span", labels[order.alert_status], "status-chip " + order.alert_status));
    rows.append(row);
  }
  byId("no-orders").hidden = orders.length > 0;
  byId("previous").disabled = offset === 0;
  byId("next").disabled = orders.length <= PAGE_SIZE;
}

function renderDetail(order) {
  byId("order-ref").textContent = order.ref;
  byId("customer").replaceChildren(
    element("strong", order.customer_name),
    element("span", order.phone),
    element("span", order.address),
    element("span", `${order.city}, ${order.state} ${order.pin}`),
  );
  byId("items").replaceChildren(...order.items.map((item) =>
    element("li", `${item.jersey} · ${item.size} × ${item.quantity}`),
  ));
  byId("order-total").textContent = `${money(order.subtotal_paise + order.shipping_paise)} · Cash on delivery`;
  byId("alert-status").textContent =
    `${labels[order.alert_status]} · ${order.attempts} ${order.attempts === 1 ? "attempt" : "attempts"}`;
  byId("alert-error").textContent = order.last_error ?? "";
  byId("alert-id").textContent = order.message_id ? `Message ID ${order.message_id}` : "";
  const states = nextStates[order.fulfillment_status] || [];
  byId("fulfillment-status").textContent = fulfillmentLabels[order.fulfillment_status];
  byId("next-status").replaceChildren(new Option("Choose status",""), ...states.map((value) => new Option(fulfillmentLabels[value], value)));
  byId("fulfillment-form").hidden = !states.length;
  byId("retry").hidden = order.alert_status !== "failed" || order.fulfillment_status === "cancelled";
}

async function load() {
  status("Loading orders…");
  try {
    if (reference) {
      renderDetail(await api(`${BASE}/orders/${reference}`));
      showPanel("order-detail");
    } else {
      const response = await api(`${BASE}/orders?limit=${PAGE_SIZE + 1}&offset=${offset}`);
      renderList(response.orders);
      showPanel("orders-list");
    }
    status("");
  } catch (error) {
    if (error.status === 401) {
      showPanel("login-panel");
      status("");
      byId("login-form").elements.password.focus();
      return;
    }
    status(error.message);
  }
}

byId("login-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const button = form.querySelector("button");
  button.disabled = true;
  try {
    await api(`${BASE}/session`, "POST", { password: form.elements.password.value });
    form.reset();
    await load();
  } catch (error) {
    status(error.message);
  } finally {
    button.disabled = false;
  }
});

byId("logout").addEventListener("click", async () => {
  try {
    await api(`${BASE}/session`, "DELETE");
    window.location.assign("/admin/orders");
  } catch (error) {
    status(error.message);
  }
});

byId("retry").addEventListener("click", async (event) => {
  const button = event.currentTarget;
  button.disabled = true;
  try {
    await api(`${BASE}/orders/${reference}/retry-alert`, "POST", {});
    await load();
  } catch (error) {
    status(error.message);
  } finally {
    button.disabled = false;
  }
});

byId("fulfillment-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const next = byId("next-status").value;
  if (next === "cancelled" && !window.confirm("Cancel this order and return its jerseys to stock?")) return;
  try {
    await api(`${BASE}/orders/${reference}/fulfillment`,"PUT",{status:next});
    await load();
  } catch (error) { status(error.message); }
});

byId("refresh-list").addEventListener("click", load);
byId("refresh-detail").addEventListener("click", load);
byId("previous").addEventListener("click", () => { offset = Math.max(0, offset - PAGE_SIZE); load(); });
byId("next").addEventListener("click", () => { offset += PAGE_SIZE; load(); });

load();
