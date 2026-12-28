// 拡張機能を入れたとき・更新したときに、すでに開いているタブでもすぐ動くようにする。
chrome.runtime.onInstalled.addListener(async () => {
  for (const { matches, js } of chrome.runtime.getManifest().content_scripts) {
    for (const tab of await chrome.tabs.query({ url: matches })) {
      chrome.scripting.executeScript({ target: { tabId: tab.id }, files: js }).catch(() => {});
    }
  }
});
