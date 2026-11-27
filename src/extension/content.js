chrome.runtime.onMessage.addListener((msg, _s, send) => {
  if (msg.type === "page_state") {
    send({url: location.href, title: document.title, ready: document.readyState});
  }
});
