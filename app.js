const grid = document.querySelector("#plugin-grid");
const empty = document.querySelector("#plugin-empty");
const year = document.querySelector("#year");

year.textContent = String(new Date().getFullYear());

function safeHttpsUrl(value) {
  if (typeof value !== "string") return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" ? url.href : null;
  } catch {
    return null;
  }
}

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

function pluginCard(plugin) {
  if (!plugin || typeof plugin.name !== "string" || typeof plugin.summary !== "string") return null;
  const card = element("article", "plugin-card");
  const top = element("div", "plugin-card-top");
  top.append(element("span", "", plugin.category || "Plugin"), element("span", "plugin-card-symbol", "✦"));
  card.append(top, element("h3", "", plugin.name), element("p", "", plugin.summary));

  const meta = element("div", "plugin-card-meta");
  if (plugin.version) meta.append(element("span", "", `Version ${plugin.version}`));
  if (plugin.minecraft) meta.append(element("span", "", `Minecraft ${plugin.minecraft}`));
  if (meta.childElementCount) card.append(meta);

  const downloadUrl = safeHttpsUrl(plugin.downloadUrl);
  const releaseUrl = safeHttpsUrl(plugin.releaseUrl);
  if (downloadUrl || releaseUrl) {
    const link = element("a", "plugin-download");
    link.href = downloadUrl || releaseUrl;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.setAttribute("aria-label", `${downloadUrl ? "Download" : "View release for"} ${plugin.name}`);
    link.append(element("span", "", downloadUrl ? "Download plugin" : "View release"), element("span", "", "↗"));
    card.append(link);
  }
  return card;
}

async function loadPlugins() {
  try {
    const response = await fetch("./plugins.json", { cache: "no-cache" });
    if (!response.ok) throw new Error("Plugin catalog unavailable");
    const catalog = await response.json();
    if (!Array.isArray(catalog.plugins)) throw new Error("Invalid plugin catalog");
    const cards = catalog.plugins.map(pluginCard).filter(Boolean);
    if (!cards.length) return;
    grid.replaceChildren(...cards);
    grid.hidden = false;
    empty.hidden = true;
  } catch {
    empty.querySelector("h3").textContent = "Release list temporarily unavailable.";
    empty.querySelector("p").textContent = "Please check back shortly for plugin downloads and version details.";
  }
}

loadPlugins();
