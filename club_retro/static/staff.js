import { api, byId, element, money } from "./common.js";

const title = byId("staff-title");
const content = byId("staff-content");
const section = location.pathname.split("/")[2] || "overview";
const links = {jerseys: "Jerseys", collections: "Collections", banners: "Banners", offers: "Offers", orders: "Orders"};
const sizes = ["S", "M", "L", "XL", "XXL"];
const editorData = {
  jerseys: { table: "products", singular: "jersey", key: "slug" },
  collections: { table: "collections", singular: "collection", key: "slug" },
  banners: { table: "banners", singular: "banner", key: "placement" },
  offers: { table: "offers", singular: "offer", key: "slug" },
};
let data;

function node(tag, props = {}, ...children) {
  const result = element(tag, "", props.className);
  const {className, ...properties} = props;
  Object.assign(result, properties);
  result.append(...children);
  return result;
}
const anchor = (text, href) => node("a", {href}, text);
const action = (text, handler, className = "secondary") => {
  const result = node("button", {type:"button", className}, text);
  result.addEventListener("click", handler);
  return result;
};

function note(message, error = false) {
  byId("staff-note").textContent = message;
  byId("staff-note").classList.toggle("error", error);
}

function fields(form, type, name, label, value, options = {}) {
  const { wide, choices, ...properties } = options;
  const input = type === "textarea" || type === "select"
    ? node(type, {name, ...properties}) : node("input", {type, name, ...properties});
  if (choices) {
    input.setAttribute("aria-label", label);
    for (const [key, text] of choices) input.add(new Option(text, key));
  }
  input.value = value ?? "";
  form.append(node("label", {className:wide ? "wide" : ""}, label, input));
  return input;
}

function imageInput(form, path, label = "Artwork (PNG, JPEG, or WebP, up to 4 MB)") {
  const input = node("input", {type:"file", accept:"image/png,image/jpeg,image/webp"});
  const preview = node("img", {alt:"Artwork preview", hidden:!path});
  const figure = node("figure", {}, preview);
  const state = {path:path || "", input};
  const showPath = (url) => {
    preview.hidden = !url;
    if (url) preview.src = url.startsWith("/media/") ? "/api/admin" + url : url;
    else preview.removeAttribute("src");
  };
  showPath(path);
  input.addEventListener("change", () => {
    const file = input.files[0];
    if (!file) return showPath(state.path);
    const reader = new FileReader();
    reader.onload = () => { preview.src = reader.result; preview.hidden = false; };
    reader.readAsDataURL(file);
  });
  const remove = action("Remove image", () => {
    state.path = "";
    input.value = "";
    showPath("");
  });
  form.append(node("label", {className:"wide"}, label, input),
    figure, node("div", {className:"wide"}, remove));
  return state;
}

function memberPicker(form, initial) {
  const members = [...initial];
  const list = node("ol", {className:"staff-collection-rows"});
  const selector = node("select");
  selector.setAttribute("aria-label", "Jersey to add to the collection");
  const names = new Map(data.products.map((p) => [p.slug, p.name]));
  function render() {
    selector.replaceChildren(new Option("Choose a jersey", ""));
    for (const product of data.products) if (!members.includes(product.slug)) selector.add(new Option(product.name, product.slug));
    list.replaceChildren(...members.map((slug, index) => {
      const move = (offset) => {
        const other = index + offset;
        if (other < 0 || other >= members.length) return;
        [members[index], members[other]] = [members[other], members[index]];
        render();
      };
      const up = action("Up", () => move(-1));
      up.disabled = index === 0;
      const down = action("Down", () => move(1));
      down.disabled = index === members.length - 1;
      const remove = action("Remove", () => { members.splice(index, 1); render(); });
      return node("li", {}, names.get(slug), up, down, remove);
    }));
  }
  const add = action("Add jersey", () => {
    if (selector.value) { members.push(selector.value); render(); }
  });
  render();
  form.append(node("fieldset", {}, node("legend", {}, "Jerseys in display order"), list, selector, add));
  return members;
}

function rupees(value) { return Math.round(Number(value) * 100); }

function initialDate(timestamp, end = false) {
  const date = new Date(timestamp ? timestamp * 1000 : Date.now() + (end ? 604800000 : 0));
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 16);
}

function detailsFor(form, record) {
  if (section === "jerseys") {
    fields(form, "text", "name", "Jersey name", record.name, {required:true, maxLength:100});
    fields(form, "text", "team", "Team", record.team, {required:true, maxLength:80});
    fields(form, "number", "season", "Season year", record.season, {required:true, min:1900, max:2099});
    fields(form, "text", "kit", "Kit type", record.kit || "Home", {required:true,maxLength:50});
    fields(form, "number", "price", "Price (₹)", record.price_paise ? record.price_paise / 100 : "", {required:true,min:1,max:10000,step:0.01});
    fields(form, "textarea", "description", "Description", record.description, {wide:true,maxLength:3000});
    const stock = node("div", {className:"stock-fields"});
    for (const size of sizes) fields(stock, "number", `stock-${size}`, size, record.variants?.find((row) => row.size === size)?.available,
      {min:0,max:100000,step:1,placeholder:"—"});
    form.append(node("fieldset", {}, node("legend", {}, "Available stock by size"), stock, node("p", {className:"muted"}, "Leave unlisted sizes blank. Enter 0 to show a size as sold out.")));
    const image = imageInput(form, record.image, "Cover image (PNG, JPEG, or WebP)");
    const gallery = node("details", {className:"wide"}, node("summary", {}, "Additional product photos"));
    const photos = [0, 1, 2].map((index) => imageInput(gallery, record.photos?.[index], `Gallery photo ${index + 1}`));
    form.append(gallery);
    return {image, photos, get(values) {
      return {name:values.name,team:values.team,season:values.season,kit:values.kit,description:values.description,
        price_paise:rupees(values.price),
        variants:sizes.filter((size) => values[`stock-${size}`] !== "").map((size) => ({size,available:Number(values[`stock-${size}`])}))};
    }};
  }
  if (section === "collections") {
    fields(form, "text", "name", "Collection name", record.name, {required:true,maxLength:100});
    fields(form, "text", "synopsis", "Short description", record.synopsis, {maxLength:240});
    fields(form, "textarea", "story", "Story", record.story, {wide:true,maxLength:4000});
    const members = memberPicker(form, record.products || []);
    return {image:imageInput(form, record.image),get:({name,synopsis,story}) => ({name,synopsis,story,products:members})};
  }
  if (section === "banners") {
    fields(form, "text", "headline", "Headline", record.headline, {required:true,maxLength:100});
    fields(form, "text", "button", "Button label", record.button, {required:true,maxLength:40});
    const targets = [["/shop","Shop"],["/featured","Featured"],["/collections","Collections"],["/about","About"],
      ...data.products.filter((p) => p.status === "published").map((p) => [`/products/${p.slug}`,p.name]),
      ...data.collections.filter((c) => c.status === "published").map((c) => [`/featured/${c.slug}`,`${c.name} story`])];
    if (record.target && !targets.some(([value]) => value === record.target)) targets.push([record.target, "Current destination"]);
    const target = fields(form, "select", "target", "Button destination", record.target || "/shop", {choices:targets,required:true,wide:true});
    const preview = anchor("Open destination in new tab ↗", target.value);
    preview.target = "_blank";
    preview.rel = "noopener";
    target.addEventListener("change", () => { preview.href = target.value; });
    form.append(node("div", {className:"wide"}, preview));
    return {image:imageInput(form, record.image),get:({headline,button,target}) => ({headline,button,target})};
  }
  fields(form, "text", "name", "Offer name", record.name, {required:true,maxLength:100});
  const kind = fields(form, "select", "kind", "Discount", record.kind || "percent", {choices:[["percent","Percentage"],["fixed","Fixed amount in ₹"]]});
  const amount = fields(form, "number", "amount", "Discount value", record.amount ? (record.kind === "fixed" ? record.amount/100 : record.amount) : "",
    {required:true,min:0.01,step:0.01,max:10000});
  const targets = [["","Choose a jersey or collection"], ...data.products.map((p) => [`product:${p.slug}`,`Jersey · ${p.name}`]),
    ...data.collections.map((c) => [`collection:${c.slug}`,`Collection · ${c.name}`])];
  const target = fields(form, "select", "target", "Applies to",
    record.product_slug ? `product:${record.product_slug}` : record.collection_slug ? `collection:${record.collection_slug}` : "", {choices:targets,required:true});
  fields(form, "datetime-local", "starts_at", "Starts (local time)", initialDate(record.starts_at), {required:true});
  fields(form, "datetime-local", "ends_at", "Ends (local time)", initialDate(record.ends_at, true), {required:true});
  const preview = node("output", {className:"wide staff-offer-preview"});
  function estimate() {
    amount.step = kind.value === "percent" ? 1 : 0.01;
    amount.min = kind.value === "percent" ? 1 : 0.01;
    amount.max = kind.value === "percent" ? 99 : 10000;
    const [scope, slug] = target.value.split(":");
    const product = scope === "product" ? data.products.find((item) => item.slug === slug)
      : data.products.find((p) => data.collections.find((c) => c.slug === slug)?.products.includes(p.slug) && p.price_paise);
    if (!product?.price_paise || !Number(amount.value)) {
      preview.textContent = "Select a target and enter a discount to preview an example price.";
      return;
    }
    const discount = kind.value === "percent" ? Math.floor(product.price_paise * Number(amount.value) / 100) : rupees(amount.value);
    preview.textContent = `${product.name} · ${money(product.price_paise)} → ${money(Math.max(100, product.price_paise - discount))}`;
  }
  for (const control of [amount, target, kind]) control.addEventListener("input", estimate);
  estimate();
  form.append(preview);
  return {get(values) {
    const [scope, slug] = values.target.split(":");
    return {name:values.name,kind:values.kind,amount:values.kind === "fixed" ? rupees(values.amount) : Number(values.amount),
      product_slug:scope === "product" ? slug : null,collection_slug:scope === "collection" ? slug : null,
      starts_at:new Date(values.starts_at).toISOString(),ends_at:new Date(values.ends_at).toISOString()};
  }};
}

async function upload(image) {
  const file = image.input.files[0];
  if (!file) return image.path;
  if (file.size > 4194304) throw new Error("Choose an image under 4 MB.");
  const response = await fetch("/api/admin/media", {method:"POST",body:file});
  const data = await response.json();
  if (!response.ok) throw new Error(data.detail || "The image upload failed.");
  image.path = data.image;
  image.input.value = "";
  return image.path;
}

function editor(record = {}) {
  const config = editorData[section];
  const wrapper = node("section", {className:"panel staff-editor"});
  const form = node("form");
  const body = node("div", {className:"staff-fields"});
  const existing = record[config.key];
  if (!existing && section === "banners") fields(body, "select", "key", "Placement", "", {required:true,choices:[
    ["","Choose placement"],...["home","featured"].filter((placement) => !data.banners.some((banner) => banner.placement === placement))
      .map((name) => [name, name === "home" ? "Homepage" : "Featured stories"])]});
  const controls = detailsFor(body, record);
  const saveMessage = node("p", {className:"feedback",role:"status"});
  const statuses = [record.status === "published" ? ["published","Save changes"] : ["published","Publish"],["draft","Save draft"]];
  if (existing && record.status !== "archived") statuses.push(["archived", section === "banners" ? "Hide banner" : "Archive"]);
  const buttons = statuses.map(([value, caption]) => node("button", {type:"submit",value,className:value === "published" ? "primary" : "secondary"}, caption));
  const todo = record[config.key] ? `Edit ${config.singular}` : `New ${config.singular}`;
  wrapper.append(node("h2", {}, todo), form);
  form.append(body, saveMessage, node("div", {className:"staff-actions"}, ...buttons));
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const status = event.submitter?.value || "draft";
    const values = Object.fromEntries(new FormData(form));
    const candidate = (values.name || "").toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"").slice(0,49);
    let key = existing || values.key || candidate;
    if (!existing && section !== "banners" && data[config.table].some((item) => item.slug === key)) {
      key += "-" + crypto.randomUUID().slice(0,6);
    }
    if (!key) { saveMessage.textContent = "Enter a name or choose a placement."; return; }
    buttons.forEach((button) => { button.disabled = true; });
    saveMessage.textContent = "Saving…";
    try {
      const payload = {...controls.get(values),status};
      if (controls.image) payload.image = await upload(controls.image);
      if (controls.photos) {
        payload.photos = [];
        for (const photo of controls.photos) {
          const path = await upload(photo);
          if (path) payload.photos.push(path);
        }
      }
      await api(`/api/admin/${config.table}/${key}`, "PUT", payload);
      data = await api("/api/admin/store");
      renderList(key);
      note(`${config.singular[0].toUpperCase()}${config.singular.slice(1)} saved as ${status}.`);
    } catch (error) {
      saveMessage.textContent = error.fields?.[0]?.message || error.message;
    } finally {
      buttons.forEach((button) => { button.disabled = false; });
    }
  });
  return wrapper;
}

function renderList(key) {
  const config = editorData[section];
  const rows = data[config.table];
  const holder = node("div");
  const list = node("ul", {className:"record-list"}, ...rows.map((item) =>
    node("li", {}, node("span", {}, item.name || item.placement, " · ", item.status),
      action("Edit", () => { holder.replaceChildren(editor(item)); }))));
  const header = node("div", {className:"heading-row"}, node("h2", {}, links[section]));
  if (section !== "banners" || rows.length < 2) header.append(action(`Add ${config.singular}`, () => holder.replaceChildren(editor())));
  content.replaceChildren(node("section", {className:"panel record-section"}, header,
    rows.length ? list : node("p", {}, `No ${links[section].toLowerCase()} yet.`)), holder);
  const item = rows.find((record) => record[config.key] === key);
  if (item || paramsNew()) holder.append(editor(item));
}

function paramsNew() {
  return new URLSearchParams(location.search).get("new") === "1";
}

function overview() {
  const top = node("div", {className:"staff-dashboard"},
    node("section", {className:"panel"}, node("h2", {}, "Add a jersey"), anchor("Open jersey form →", "/admin/jerseys?new=1")),
    node("section", {className:"panel"}, node("h2", {}, "View orders"), anchor("Open orders →", "/admin/orders")),
    ...["collections","banners","offers"].map((name) => node("section", {className:"panel"}, node("h2", {}, links[name]), anchor(`Manage ${name} →`, `/admin/${name}`))));
  content.replaceChildren(top);
}

async function start() {
  title.textContent = links[section] || "Store admin";
  for (const link of document.querySelectorAll(".staff-nav a")) if (link.getAttribute("href") === location.pathname) link.setAttribute("aria-current","page");
  try {
    data = await api("/api/admin/store");
    byId("staff-login").hidden = true;
    byId("staff-workspace").hidden = false;
    byId("staff-logout").hidden = false;
    note("");
    editorData[section] ? renderList() : overview();
  } catch (error) {
    if (error.status === 401) {
      byId("staff-login").hidden = false;
      byId("staff-workspace").hidden = true;
      byId("staff-logout").hidden = true;
      note("");
    } else note(error.message, true);
  }
}

byId("staff-login-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  try {
    await api("/api/admin/session","POST",{password:event.currentTarget.elements.password.value});
    byId("staff-login-form").reset();
    await start();
  } catch (error) { note(error.message,true); }
});
byId("staff-logout").addEventListener("click", async () => {
  try { await api("/api/admin/session","DELETE"); await start(); }
  catch (error) { note(error.message,true); }
});
start();
