const currency = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" });

export const byId = (id) => document.getElementById(id);
export const money = (paise) => currency.format(paise / 100);

export function element(tag, text, className) {
  const node = document.createElement(tag);
  node.textContent = text;
  if (className) node.className = className;
  return node;
}

export async function api(path, method = "GET", body) {
  const headers = body === undefined ? undefined : { "Content-Type": "application/json" };
  const response = await fetch(path, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
    credentials: "same-origin",
    cache: "no-store",
  });
  let data;
  try {
    data = await response.json();
  } catch {
    throw new Error("The server response could not be read. Try again.");
  }
  if (!response.ok) {
    const detail = data.detail?.message ?? data.detail;
    const error = new Error(typeof detail === "string" ? detail : "The request could not be completed.");
    error.status = response.status;
    error.code = data.detail?.code;
    error.fields = data.errors ?? [];
    throw error;
  }
  return data;
}
