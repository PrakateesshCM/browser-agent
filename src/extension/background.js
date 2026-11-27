// WebSocket hub + CDP router.
// Message type strings mirror src/shared/protocol.js. They are copied here because
// Chrome cannot load files outside the extension folder (src/extension).
const WS_URL = "ws://127.0.0.1:8765";

const T = {
  ARM: "ext_arm_tab",
  SNAPSHOT: "ext_snapshot",
  CLICK: "ext_click",
  TYPE: "ext_type",
  DISARM: "ext_disarm",
};

let ws = null;
let armedTabId = null;

// ───────────────────────── WebSocket ─────────────────────────

function setConnected(value) {
  return chrome.storage.local.set({ connected: value });
}

function sendToBackend(obj) {
  if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(obj));
}

function connect() {
  if (ws && (ws.readyState === WebSocket.CONNECTING || ws.readyState === WebSocket.OPEN)) return;

  ws = new WebSocket(WS_URL);

  ws.onopen = async () => {
    ws.send(JSON.stringify({ type: "hello", role: "extension" }));
    await setConnected(true);
    await restorePromise;
    if (armedTabId !== null) await announceArmed();
  };

  ws.onmessage = async (ev) => {
    let msg;
    try {
      msg = JSON.parse(ev.data);
    } catch {
      return;
    }
    const reply = await handleCommand(msg);
    if (reply) ws.send(JSON.stringify({ id: msg.id, ...reply }));
  };

  ws.onclose = () => {
    setConnected(false);
    setTimeout(connect, 2000);
  };

  ws.onerror = () => {
    try { ws.close(); } catch {}
  };
}

// Keep the MV3 service worker alive and reconnect if it dropped.
chrome.alarms.create("keepalive", { periodInMinutes: 0.5 });
chrome.alarms.onAlarm.addListener((a) => {
  if (a.name !== "keepalive") return;
  connect();
  sendToBackend({ type: "ping" });
});
setInterval(() => sendToBackend({ type: "ping" }), 20000);

// ───────────────────────── Arm / disarm ─────────────────────────

async function announceArmed() {
  try {
    const tab = await chrome.tabs.get(armedTabId);
    sendToBackend({ type: "tab_armed", tabId: tab.id, url: tab.url, title: tab.title });
  } catch {}
}

async function arm(tabId) {
  const tab = await chrome.tabs.get(tabId);
  if (!/^https?:/.test(tab.url || "")) throw new Error("Only http(s) pages can be armed");

  if (armedTabId === tabId) return;
  if (armedTabId !== null) await disarm("replaced"); // single armed tab

  await chrome.debugger.attach({ tabId }, "1.3");
  armedTabId = tabId;
  await chrome.storage.local.set({ armedTabId });
  await announceArmed();
}

async function disarm(reason = "user") {
  const id = armedTabId;
  if (id === null) return;
  armedTabId = null; // cleared first so onDetach does not double-report
  await chrome.storage.local.remove("armedTabId");
  try { await chrome.debugger.detach({ tabId: id }); } catch {}
  sendToBackend({ type: "tab_disarmed", reason });
}

// User closed the debugger banner or DevTools took over.
chrome.debugger.onDetach.addListener((source) => {
  if (source.tabId === armedTabId) {
    armedTabId = null;
    chrome.storage.local.remove("armedTabId");
    sendToBackend({ type: "tab_disarmed", reason: "debugger_detached" });
  }
});

chrome.tabs.onRemoved.addListener((tabId) => {
  if (tabId === armedTabId) disarm("tab_closed");
});

// Keep the UI's armed URL current after navigation.
chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
  if (tabId === armedTabId && changeInfo.url) announceArmed();
});

// Popup-only messages. Content scripts (sender.tab set) and other extensions are rejected.
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (sender.id !== chrome.runtime.id || sender.tab) {
    sendResponse({ ok: false, error: "rejected" });
    return;
  }
  (async () => {
    try {
      if (msg.type === "arm") await arm(msg.tabId);
      else if (msg.type === "disarm") await disarm("user");
      else return sendResponse({ ok: false, error: "unknown message" });
      sendResponse({ ok: true });
    } catch (e) {
      sendResponse({ ok: false, error: e.message });
    }
  })();
  return true; // async response
});

// Restore state after a service worker restart.
async function restore() {
  await setConnected(false);
  const { armedTabId: id } = await chrome.storage.local.get("armedTabId");
  if (id == null) return;
  const targets = await chrome.debugger.getTargets();
  if (targets.some((t) => t.tabId === id && t.attached)) armedTabId = id;
  else await chrome.storage.local.remove("armedTabId");
}
const restorePromise = restore();

// ───────────────────────── CDP helpers ─────────────────────────

const REF_RE = /^r\d+$/;

async function cdpEval(expression) {
  const res = await chrome.debugger.sendCommand({ tabId: armedTabId }, "Runtime.evaluate", {
    expression,
    returnByValue: true,
  });
  if (res.exceptionDetails) {
    throw new Error(res.exceptionDetails.exception?.description || res.exceptionDetails.text || "Page error");
  }
  return res.result.value;
}

// Runs inside the page. Serialized with toString(), so it must be self-contained.
function pageSnapshot() {
  const MAX = 60;
  document.querySelectorAll("[data-agent-ref]").forEach((e) => e.removeAttribute("data-agent-ref"));
  const sel =
    'a[href],button,input,select,textarea,summary,[role=button],[role=link],[role=checkbox],[role=radio],[role=tab],[role=menuitem],[role=option],[contenteditable=""],[contenteditable=true]';
  const out = [];
  let n = 0;
  for (const el of document.querySelectorAll(sel)) {
    if (n >= MAX) break;
    if (el.type === "hidden") continue;
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    if (r.width < 2 || r.height < 2 || cs.visibility === "hidden" || cs.display === "none") continue;
    n++;
    const ref = "r" + n;
    el.setAttribute("data-agent-ref", ref);
    const role = el.getAttribute("role") || el.tagName.toLowerCase();
    const label = (
      el.getAttribute("aria-label") ||
      (el.innerText || "").trim() ||
      el.getAttribute("placeholder") ||
      el.getAttribute("name") ||
      el.getAttribute("title") ||
      ""
    ).replace(/\s+/g, " ").slice(0, 60);
    let extra = "";
    if (el.tagName === "INPUT") extra += " type=" + (el.type || "text");
    if (el.disabled) extra += " disabled";
    if (el.checked) extra += " checked";
    if (el.tagName === "A") extra += " href=" + (el.getAttribute("href") || "").slice(0, 60);
    if ((el.tagName === "INPUT" || el.tagName === "TEXTAREA") && el.type !== "password" && el.value) {
      extra += ' value="' + el.value.slice(0, 30) + '"';
    }
    out.push(ref + " " + role + ' "' + label + '"' + extra);
  }
  return { url: location.href, title: document.title, count: n, elements: out.join("\n") };
}

// ───────────────────────── Commands ─────────────────────────

async function doSnapshot() {
  const value = await cdpEval(`(${pageSnapshot.toString()})()`);
  return { ok: true, ...value };
}

async function doClick(ref) {
  if (typeof ref !== "string" || !REF_RE.test(ref)) return { error: "Invalid ref. Take a new snapshot." };

  const pos = await cdpEval(`(() => {
    const el = document.querySelector('[data-agent-ref="${ref}"]');
    if (!el) return { error: "Ref not found. Take a new snapshot." };
    if (el.disabled) return { error: "Element is disabled." };
    el.scrollIntoView({ block: "center", inline: "center" });
    const r = el.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) return { error: "Element not visible." };
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  })()`);
  if (pos.error) return { error: pos.error };

  const target = { tabId: armedTabId };
  await chrome.debugger.sendCommand(target, "Input.dispatchMouseEvent", { type: "mouseMoved", x: pos.x, y: pos.y });
  await chrome.debugger.sendCommand(target, "Input.dispatchMouseEvent", { type: "mousePressed", x: pos.x, y: pos.y, button: "left", clickCount: 1 });
  await chrome.debugger.sendCommand(target, "Input.dispatchMouseEvent", { type: "mouseReleased", x: pos.x, y: pos.y, button: "left", clickCount: 1 });
  return { ok: true, clicked: ref };
}

async function doType(ref, text) {
  if (typeof ref !== "string" || !REF_RE.test(ref)) return { error: "Invalid ref. Take a new snapshot." };
  if (typeof text !== "string" || text.length > 2000) return { error: "Invalid text." };

  const focused = await cdpEval(`(() => {
    const el = document.querySelector('[data-agent-ref="${ref}"]');
    if (!el) return { error: "Ref not found. Take a new snapshot." };
    if (el.disabled || el.readOnly) return { error: "Element is not editable." };
    el.scrollIntoView({ block: "center" });
    el.focus();
    if (typeof el.select === "function") el.select();
    else {
      const range = document.createRange();
      range.selectNodeContents(el);
      const sel = getSelection();
      sel.removeAllRanges();
      sel.addRange(range);
    }
    return { ok: true };
  })()`);
  if (focused.error) return { error: focused.error };

  await chrome.debugger.sendCommand({ tabId: armedTabId }, "Input.insertText", { text });
  return { ok: true, typed: ref };
}

async function handleCommand(msg) {
  await restorePromise;

  // Allowlist: unknown types are rejected.
  switch (msg.type) {
    case T.DISARM:
      await disarm("backend_kill");
      return null;
    case T.ARM:
      return { error: "Arming is popup-only" }; // backend cannot arm
    case T.SNAPSHOT:
    case T.CLICK:
    case T.TYPE:
      break;
    default:
      return { error: "Unknown command: " + msg.type };
  }

  // Only act on the armed tab.
  if (armedTabId === null) return { error: "No armed tab" };

  try {
    if (msg.type === T.SNAPSHOT) return await doSnapshot();
    if (msg.type === T.CLICK) return await doClick(msg.ref);
    if (msg.type === T.TYPE) return await doType(msg.ref, msg.text);
  } catch (e) {
    return { error: e.message };
  }
}

connect();