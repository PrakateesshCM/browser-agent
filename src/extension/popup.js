const $ = (id) => document.getElementById(id);
let lastError = "";

async function render() {
  const {connected, armedTabId} = await chrome.storage.local.get(["connected","armedTabId"]);
  $("status").textContent = connected ? "Connected" : "Offline";
  const armed = armedTabId ? ("Armed tab: " + armedTabId) : "No tab armed";
  $("armed").textContent = lastError ? (armed + " | Error: " + lastError) : armed;
}
$("arm").onclick = async () => {
  const [tab] = await chrome.tabs.query({active: true, currentWindow: true});
  const res = await chrome.runtime.sendMessage({type: "arm", tabId: tab.id});
  lastError = res && !res.ok ? res.error : "";
  render();
};
$("stop").onclick = async () => {
  await chrome.runtime.sendMessage({type: "disarm"});
  lastError = "";
  render();
};
render();
setInterval(render, 1000);