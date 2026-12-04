import { api, byId, element, money } from "./common.js";

const ASSETS = "/static/assets/";
const main = byId("main");
const CART = "club-retro-checkout-cart";
const SAVED = "club-retro-saved";
const path = location.pathname.split("/").filter(Boolean);
const params = new URLSearchParams(location.search);
const [screen, slug] = path;

function stored(storage, key) {
  try {
    const value = JSON.parse(storage.getItem(key) || "[]");
    return Array.isArray(value) ? value : [];
  } catch {
    return [];
  }
}

const bag = new Map(stored(sessionStorage, CART).filter((item) =>
  Array.isArray(item) && typeof item[0] === "string" && Number.isInteger(item[1]) && item[1] > 0 && item[1] <= 10));
const saved = new Set(stored(localStorage, SAVED).filter((item) => typeof item === "string"));

function make(tag, className, ...children) {
  const node = element(tag, "", className);
  node.append(...children);
  return node;
}

function link(text, href, className) {
  const node = element("a", text, className);
  node.href = href;
  return node;
}

function button(text, className = "secondary") {
  const node = element("button", text, className);
  node.type = "button";
  return node;
}

function image(url, alt, className) {
  const img = element("img", "", className);
  img.src = url;
  img.alt = alt;
  img.decoding = "async";
  return img;
}

function heading(name, description = "") {
  document.title = `${name} | Club Retro`;
  const header = make("header", "section-title", element("h1", name));
  if (description) header.append(element("p", description));
  return header;
}

function show(...contents) {
  main.replaceChildren(make("div", "store-page", ...contents));
}

function updateBag() {
  const total = [...bag.values()].reduce((sum, qty) => sum + qty, 0);
  byId("bag-link").textContent = total ? `Bag (${total})` : "Bag";
  sessionStorage.setItem(CART, JSON.stringify([...bag]));
}

function saveButton(product, onRemove) {
  const control = button("", "save-product");
  function label() {
    const active = saved.has(product.slug);
    control.textContent = active ? "♥" : "♡";
    control.setAttribute("aria-pressed", String(active));
    control.setAttribute("aria-label", `${active ? "Unsave" : "Save"} ${product.name}`);
  }
  control.addEventListener("click", () => {
    if (saved.has(product.slug)) saved.delete(product.slug);
    else saved.add(product.slug);
    localStorage.setItem(SAVED, JSON.stringify([...saved]));
    label();
    if (!saved.has(product.slug)) onRemove?.();
  });
  label();
  return control;
}

function price(product) {
  return Math.min(...product.variants.map((variant) => variant.price_paise));
}

function productCards(items, list = false, onRemove) {
  const cards = make("div", list ? "products product-list" : "products");
  for (const product of items) {
    const url = `/products/${product.slug}`;
    const photo = product.image
      ? image(product.image, `${product.name} jersey`, "product-photo")
      : make("div", "product-photo placeholder", element("span", product.team));
    if (photo instanceof HTMLImageElement) photo.loading = "lazy";
    const art = link("", url, "product-art");
    art.setAttribute("aria-label", `Open ${product.name}`);
    art.append(photo);
    const cost = make("p", "product-cost", element("strong", money(price(product))));
    if (price(product) < product.price_paise) cost.append(element("s", money(product.price_paise)));
    const available = product.variants.some((variant) => variant.available > 0);
    const details = make("div", "product-copy", link(product.name, url, "product-name"),
      element("p", `${product.season} · ${product.kit}`, "product-meta"), cost,
      link(available ? "Choose size" : "View sold-out jersey", url, "product-action"));
    cards.append(make("article", "product-card", art, saveButton(product, onRemove), details));
  }
  return cards;
}

function bannerLink(banner) {
  return make("section", "promo-banner", ...(banner.image ? [image(banner.image, "")] : []),
    make("div", "promo-content", element("h2", banner.headline), link(banner.button, banner.target, "button-link")));
}

function home(data) {
  document.title = "Club Retro — Legends never fade";
  const banner = data.banners.find((item) => item.placement === "home");
  const hero = make("section", "hero", ...(banner?.image ? [image(banner.image, "", "hero-background")] : []),
    image(ASSETS + "club-retro-logo.png", "Club Retro", "hero-logo"),
    element("span", "Vintage football culture", "side-copy"),
    element("h1", banner?.headline || "Legends never fade."),
    link(banner?.button || "Explore collection ↗︎", banner?.target || "/featured", "button-link"),
    link("Shop jerseys ↓", "/shop", "hero-shop"));
  main.replaceChildren(hero);
}

function storyCards(collections, featured) {
  return make("div", "stories", ...collections.map((story) => {
    const key = story.slug === "japan-sakura" ? "japan" : story.slug === "barcelona" ? "barca" : null;
    const defaultImage = key && story.image === `${ASSETS}${key}.jpeg`;
    const cover = defaultImage ? `${ASSETS}${key}-card.jpeg` : story.image;
    const action = link("", `/${featured ? "featured" : "collections"}/${story.slug}`, "story-card");
    if (cover) action.append(image(cover, ""));
    action.append(make("div", "story-text", element("h2", story.name), element("p", story.synopsis),
      element("span", "Explore ↗︎", "story-action")));
    return action;
  }));
}

function collectionsPage(data, featured) {
  const banner = data.banners.find((item) => item.placement === "featured");
  const collections = [...data.collections].sort((a, b) => Number(b.slug === "japan-sakura") - Number(a.slug === "japan-sakura"));
  show(heading(featured ? "Curated stories" : "Collections",
    featured ? "Football meets art, culture and time." : "The stories behind the jerseys."),
    ...(featured && banner ? [bannerLink(banner)] : []),
    collections.length ? storyCards(collections, featured) : element("p", "No collections have been published yet."));
}

function storyPage(data) {
  const story = data.collections.find((record) => record.slug === slug);
  if (!story) return missing("Collection");
  document.title = `${story.name} | Club Retro`;
  const headingText = make("div", "editorial-copy", element("h1", story.name), element("p", story.synopsis),
    link("Explore jerseys ↓", "#collection-jerseys", "button-link"));
  const hero = make("section", "editorial", ...(story.image ? [image(story.image, "", "editorial-photo")] : []),
    link(`‹ ${screen === "featured" ? "Featured stories" : "Collections"}`, `/${screen}`, "editorial-back"), headingText);
  const index = new Map(data.products.map((product) => [product.slug, product]));
  const products = story.products.map((key) => index.get(key)).filter(Boolean);
  const summary = make("section", "store-page story-summary", element("h2", "The collection"), element("p", story.story),
    products.length ? productCards(products) : element("p", "No jerseys in this collection are available."));
  summary.id = "collection-jerseys";
  main.replaceChildren(hero, summary);
}

function filterSelect(labelText, name, values, placeholder) {
  const input = element("select", "");
  input.name = name;
  input.setAttribute("aria-label", labelText);
  input.add(new Option(placeholder, ""));
  for (const value of values) {
    const [label, key] = Array.isArray(value) ? value : [value, value];
    input.add(new Option(label, key, false, params.get(name) === key));
  }
  return make("label", "", labelText, input);
}

function shopPage(data) {
  const distinct = (key) => [...new Set(data.products.map((row) => row[key]))].sort();
  const sizes = ["S", "M", "L", "XL", "XXL"];
  const form = make("form", "filter-form",
    filterSelect("Team", "team", distinct("team"), "All teams"),
    filterSelect("Season", "season", distinct("season"), "All seasons"),
    filterSelect("Size", "size", sizes, "All sizes"),
    filterSelect("Sort by", "sort", [["Price low to high", "ascending"], ["Price high to low", "descending"], ["Newest season", "newest"]], "Featured"),
    filterSelect("View", "view", [["List", "list"]], "Grid"),
    make("div", "filter-actions", element("button", "Apply", "primary"), link("Clear all", "/shop", "quiet-link")));
  form.method = "get";
  form.action = "/shop";
  const items = data.products.filter((row) => (!params.get("team") || row.team === params.get("team"))
    && (!params.get("season") || row.season === params.get("season"))
    && (!params.get("size") || row.variants.some((v) => v.size === params.get("size") && v.available > 0)));
  const field = params.get("sort");
  if (field === "ascending") items.sort((a, b) => price(a) - price(b));
  if (field === "descending") items.sort((a, b) => price(b) - price(a));
  if (field === "newest") items.sort((a, b) => b.season.localeCompare(a.season));
  const details = make("details", "shop-filters", element("summary", "Filters and sorting"), form);
  details.open = matchMedia("(min-width: 820px)").matches || [...params.values()].some(Boolean);
  show(heading("Jersey store", `${items.length} ${items.length === 1 ? "jersey" : "jerseys"}`),
    make("div", "shop-layout", details, items.length ? productCards(items, params.get("view") === "list")
      : make("div", "panel", element("h2", "No jerseys found"), link("Clear filters", "/shop", "quiet-link"))));
}

function productPage(data) {
  const product = data.products.find((row) => row.slug === slug);
  if (!product) return missing("Jersey");
  const stock = element("select", "");
  stock.setAttribute("aria-label", "Size");
  const placeholder = new Option("Select size", "", true, true);
  placeholder.disabled = true;
  stock.add(placeholder);
  stock.required = true;
  for (const item of product.variants) {
    const option = new Option(item.available ? item.size : `${item.size} · Sold out`, item.sku);
    option.disabled = !item.available;
    stock.add(option);
  }
  const cost = element("p", money(price(product)), "detail-price");
  const add = element("button", "Add to bag", "primary");
  add.type = "submit";
  add.disabled = true;
  const status = element("p", "", "feedback");
  status.setAttribute("role", "status");
  stock.addEventListener("change", () => {
    add.disabled = !stock.value;
    const item = product.variants.find((row) => row.sku === stock.value);
    if (item) cost.textContent = money(item.price_paise);
    status.textContent = "";
  });
  const form = make("form", "detail-form", make("label", "", "Size", stock), add, status);
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const variant = product.variants.find((row) => row.sku === stock.value);
    if (!variant) return;
    const quantity = (bag.get(variant.sku) || 0) + 1;
    if (quantity > Math.min(variant.available, 10) || (!bag.has(variant.sku) && bag.size >= 10)) {
      status.textContent = "This size or quantity cannot be added to your bag.";
      return;
    }
    if (sessionStorage.getItem("club-retro-receipt-completed")) {
      sessionStorage.removeItem("club-retro-checkout-key");
      sessionStorage.removeItem("club-retro-receipt-completed");
    }
    bag.set(variant.sku, quantity);
    updateBag();
    status.replaceChildren("Added to bag. ", link("View bag →", "/cart", "quiet-link"));
  });
  const primary = product.image || product.photos[0];
  const visual = primary ? image(primary, `${product.name} jersey`, "detail-image")
    : make("div", "detail-image placeholder", element("span", product.team));
  const photos = [...new Set([primary, ...product.photos].filter(Boolean))];
  const gallery = make("div", "product-gallery", visual);
  if (photos.length > 1) {
    const controls = make("div", "gallery-controls");
    photos.forEach((source, index) => {
      const thumb = button("", "gallery-photo");
      thumb.setAttribute("aria-label", `View photo ${index + 1}`);
      thumb.setAttribute("aria-pressed", String(index === 0));
      thumb.append(image(source, ""));
      thumb.addEventListener("click", () => {
        visual.src = source;
        visual.alt = `${product.name} jersey, photo ${index + 1}`;
        for (const control of controls.children) control.setAttribute("aria-pressed", String(control === thumb));
      });
      controls.append(thumb);
    });
    gallery.append(controls);
  }
  show(link("‹ Back to shop", "/shop", "quiet-link"),
    make("article", "product-detail", gallery, make("div", "detail-copy", heading(product.name, `${product.team} · ${product.season} · ${product.kit}`),
      cost, element("p", product.description), form, saveButton(product))));
}

function cartPage(data) {
  const variants = new Map(data.products.flatMap((p) => p.variants.map((v) => [v.sku, {...v, name: p.name, slug: p.slug, image: p.image}])));
  const warnings = [];
  for (const [sku, quantity] of bag) {
    const limit = Math.min(variants.get(sku)?.available ?? 0, 10);
    if (limit < quantity) {
      warnings.push(variants.get(sku)?.name || "A jersey");
      if (limit > 0) bag.set(sku, limit);
      else bag.delete(sku);
    }
  }
  updateBag();
  function render() {
    const top = heading("Your bag");
    const warning = warnings.length ? element("p", "Availability changed for one or more items. Review your bag.", "feedback error") : null;
    if (!bag.size) {
      show(top, ...(warning ? [warning] : []), make("section", "panel", element("h2", "Your bag is empty"),
        link("Explore the shop", "/shop", "button-link")));
      return;
    }
    let subtotal = 0;
    const rows = make("div", "bag-rows");
    for (const [sku, quantity] of bag) {
      const v = variants.get(sku);
      subtotal += v.price_paise * quantity;
      const select = element("select", "");
      select.setAttribute("aria-label", `Quantity for ${v.name}, size ${v.size}`);
      for (let index = 1; index <= Math.min(v.available, 10); index++) select.add(new Option(String(index), String(index), false, index === quantity));
      select.addEventListener("change", () => { bag.set(sku, Number(select.value)); updateBag(); render(); });
      const remove = button("Remove", "text-button");
      remove.addEventListener("click", () => { bag.delete(sku); updateBag(); render(); });
      const content = make("div", "bag-item-copy", link(v.name, `/products/${v.slug}`, "product-name"),
        element("p", `Size ${v.size}`, "muted"), make("div", "quantity-control", select, remove));
      rows.append(make("article", "bag-row", ...(v.image ? [image(v.image, "")] : []), content, element("strong", money(v.price_paise * quantity))));
    }
    const delivery = data.shipping_paise;
    const totals = make("aside", "panel bag-totals", element("h2", "Summary"),
      make("p", "", "Subtotal", element("strong", money(subtotal))),
      make("p", "", "Delivery", element("strong", money(delivery))),
      make("p", "grand", "Total due", element("strong", money(subtotal + delivery))),
      link("Go to checkout", "/checkout", "button-link"), link("Continue shopping", "/shop", "quiet-link"));
    show(top, ...(warning ? [warning] : []), make("div", "bag-layout", rows, totals));
  }
  render();
}

function searchPage(data) {
  const query = (params.get("q") || "").trim();
  const search = element("input", "");
  search.type = "search";
  search.name = "q";
  search.value = query;
  search.maxLength = 80;
  const form = make("form", "store-search", make("label", "", "Jersey or team name", search),
    element("button", "Search", "primary"));
  form.action = "/search";
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const results = data.products.filter((p) => words.every((word) => `${p.name} ${p.team} ${p.season}`.toLowerCase().includes(word)));
  show(heading("Search"), form, ...(query ? [results.length ? productCards(results) : element("p", "No jerseys match your search.")] : []));
}

function savedPage(data) {
  const items = data.products.filter((p) => saved.has(p.slug));
  show(heading("Saved jerseys"), items.length ? productCards(items, false, () => savedPage(data))
    : make("section", "panel", element("p", "Your saved jerseys will appear here."), link("Browse jerseys", "/shop", "quiet-link")));
}

function missing(type) {
  show(heading(`${type} unavailable`), link("Browse the shop", "/shop", "button-link"));
}

async function start() {
  updateBag();
  const active = screen ? `/${screen}` : "/";
  for (const nav of document.querySelectorAll("header nav")) {
    for (const item of nav.querySelectorAll("a")) if (item.getAttribute("href") === active) item.setAttribute("aria-current", "page");
  }
  try {
    const data = await api("/api/store");
    switch (screen) {
      case undefined: home(data); break;
      case "shop": shopPage(data); break;
      case "featured":
      case "collections": slug ? storyPage(data) : collectionsPage(data, screen === "featured"); break;
      case "products": productPage(data); break;
      case "cart": cartPage(data); break;
      case "search": searchPage(data); break;
      case "saved": savedPage(data); break;
      case "about":
        show(heading("About Club Retro", "Vintage football culture."),
          make("section", "about-copy panel", element("h2", "Legends never fade."),
            element("p", "Club Retro brings classic football shirts and their stories together. Explore the colours, clubs, and eras that made these kits memorable."),
            link("Read the stories ↗︎", "/featured", "button-link")));
        break;
      default: missing("Page");
    }
  } catch (error) {
    show(heading("Club Retro"), element("p", error.message, "feedback error"), link("Reload", location.pathname, "button-link"));
  }
}

start();
