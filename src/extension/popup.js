const $ = (id) => document.getElementById(id);
async function render() {
  const {connected, armedTabId} = await chrome.storage.local.get(["connected","armedTabId"]);
  $("status").textContent = connected ? "Connected" : "Offline";
  $("armed").textContent = armedTabId ? ("Armed tab: " + armedTabId) : "No tab armed";
}
$("arm").onclick = async () => {
  const [tab] = await chrome.tabs.query({active: true, currentWindow: true});
  await chrome.runtime.sendMessage({type: "arm", tabId: tab.id});
  render();
};
$("stop").onclick = async () => {
  await chrome.runtime.sendMessage({type: "disarm"});
  render();
};
render();
setInterval(render, 1000);
