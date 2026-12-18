// Right-click menu: "Add page to Memex", "Add link to Memex", "Watch this site".
// The toolbar badge shows ✓ when a save worked and ! when it didn't.
import { canSave, commit, getConfig, itemFromPage, readTab } from './common.js';
import { makeItem } from './shared/lib.js';

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({ id: 'save-page', title: 'Add page to Memex', contexts: ['page', 'selection'] });
    chrome.contextMenus.create({ id: 'save-link', title: 'Add link to Memex', contexts: ['link'] });
    chrome.contextMenus.create({ id: 'watch-site', title: 'Watch this site in Memex', contexts: ['page'] });
  });
});

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  try {
    if (!(await getConfig())) {
      chrome.action.openPopup?.().catch(() => {});
      return badge(tab, '!', '#d1225e');
    }
    if (info.menuItemId === 'save-link') {
      if (!canSave(info.linkUrl)) return badge(tab, '!', '#d1225e');
      await commit([{ type: 'add-item', item: makeItem({ url: info.linkUrl, title: info.selectionText || '', via: 'extension' }) }]);
    } else if (info.menuItemId === 'save-page') {
      if (!canSave(tab.url)) return badge(tab, '!', '#d1225e');
      await commit([{ type: 'add-item', item: itemFromPage(await readTab(tab)) }]);
    } else if (info.menuItemId === 'watch-site') {
      if (!canSave(tab.url)) return badge(tab, '!', '#d1225e');
      const { origin } = new URL(tab.url);
      const { feeds } = await readTab(tab);
      await commit([{ type: 'add-site', site: { url: origin, title: new URL(origin).hostname.replace(/^www\./, ''), feeds } }]);
    }
    badge(tab, '✓', '#0a9b8c');
  } catch (e) {
    console.error(e);
    badge(tab, '!', '#d1225e');
  }
});

function badge(tab, text, color) {
  const tabId = tab?.id;
  chrome.action.setBadgeBackgroundColor({ color, ...(tabId ? { tabId } : {}) });
  chrome.action.setBadgeText({ text, ...(tabId ? { tabId } : {}) });
  setTimeout(() => chrome.action.setBadgeText({ text: '', ...(tabId ? { tabId } : {}) }), 4000);
}
