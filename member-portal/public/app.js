const message = document.querySelector("#account-message");
const details = document.querySelector("#account-details");
const signIn = document.querySelector("#sign-in");
const signOut = document.querySelector("#sign-out");
const adminPanel = document.querySelector("#admin-panel");
const adminMessage = document.querySelector("#admin-message");
const boosterList = document.querySelector("#booster-list");
const loadBoostersButton = document.querySelector("#load-boosters");
let nextCursor = null;
let loadedAll = false;

async function loadAccount() {
  const error = new URL(location.href).searchParams.get("error");
  if (error) history.replaceState(null, "", location.pathname);
  try {
    const response = await fetch("/api/me", { credentials: "same-origin", cache: "no-store" });
    if (response.status === 401) {
      message.textContent = error ? "Discord sign-in did not finish. Please try again." : "Connect Discord to see your current booster status.";
      signIn.hidden = false;
      return;
    }
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "Account status is unavailable.");
    message.textContent = data.booster ? "Your active server boost is verified." : data.member ? "You are a server member. No active boost was found." : "You are signed in, but are not currently in the Florowans server.";
    document.querySelector("#account-name").textContent = data.user.name;
    document.querySelector("#account-member").textContent = data.member ? "Member" : "Not a member";
    document.querySelector("#account-tier").textContent = data.booster ? "Server booster" : "Public";
    details.hidden = false;
    signOut.hidden = false;
    if (data.admin) {
      adminPanel.hidden = false;
      adminMessage.textContent = "Load the current booster list from Discord.";
    }
  } catch (error) {
    message.textContent = error.message || "Account status is unavailable. Please try again.";
    signIn.hidden = false;
  }
}

signOut.addEventListener("click", async () => {
  signOut.disabled = true;
  try {
    const response = await fetch("/api/auth/logout", { method: "POST", credentials: "same-origin" });
    if (!response.ok) throw new Error("Sign out failed.");
    location.assign("/");
  } catch {
    message.textContent = "Sign out failed. Please try again.";
    signOut.disabled = false;
  }
});

loadBoostersButton.addEventListener("click", async () => {
  if (loadedAll) return;
  loadBoostersButton.disabled = true;
  adminMessage.textContent = "Checking Discord…";
  try {
    const url = new URL("/api/admin/boosters", location.origin);
    if (nextCursor) url.searchParams.set("after", nextCursor);
    const response = await fetch(url, { credentials: "same-origin", cache: "no-store" });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "Booster list is unavailable.");
    for (const booster of data.boosters) {
      const item = document.createElement("li");
      const name = document.createElement("strong");
      name.textContent = booster.name;
      const date = document.createElement("small");
      date.textContent = `Boosting since ${new Date(booster.boostedSince).toLocaleDateString()}`;
      item.append(name, date);
      boosterList.append(item);
    }
    nextCursor = data.nextCursor;
    loadedAll = !nextCursor;
    adminMessage.textContent = loadedAll ? `${boosterList.childElementCount} current booster${boosterList.childElementCount === 1 ? "" : "s"} found.` : `${boosterList.childElementCount} boosters shown so far. Load more to check the rest of the server.`;
    loadBoostersButton.hidden = loadedAll;
    loadBoostersButton.textContent = "Load more";
  } catch (error) {
    adminMessage.textContent = error.message || "Booster list is unavailable.";
  } finally {
    loadBoostersButton.disabled = false;
  }
});

loadAccount();
