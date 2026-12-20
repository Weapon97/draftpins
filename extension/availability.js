import { pageUrl } from './model.js';

// Keep preferences outside the page registry. A stored pause flag is a
// deliberate choice (true: paused, false: enabled); a missing key is neither.
function keys(url) {
  return { page: 'pause:page:' + url, site: 'pause:site:' + new URL(url).hostname };
}

export async function availability(url, tracked) {
  const { page, site } = keys(url);
  const saved = await chrome.storage.local.get([page, site]);
  const pagePaused = saved[page] === true;
  const sitePaused = saved[site] === true;
  const siteEnabled = saved[site] === false;
  let mode = 'off';
  if (pagePaused || sitePaused) mode = 'paused';
  else if (tracked) mode = 'tracked';
  else if (siteEnabled || saved[page] === false) mode = 'quick';
  return { mode, pagePaused, sitePaused, siteEnabled };
}

export async function isPaused(url) {
  return (await availability(url, false)).mode === 'paused';
}

export async function pausedUrls(urls) {
  const saved = await chrome.storage.local.get(urls.flatMap(url => Object.values(keys(url))));
  return new Set(urls.filter(url => {
    const { page, site } = keys(url);
    return saved[page] || saved[site];
  }));
}

export async function setAvailability(url, { tabId, scope, enabled }) {
  if (!['page', 'site'].includes(scope) || typeof enabled !== 'boolean') throw new Error('请选择批注范围。');
  const tab = await chrome.tabs.get(tabId);
  if (tab.incognito || tab.pendingUrl || pageUrl(tab.url, true) !== url) {
    throw new Error('页面已切换，请重新打开 DraftPins。');
  }
  const key = keys(url)[scope];
  await chrome.storage.local.set({ [key]: !enabled });

  // Never reload a user's tab. Frozen/discarded documents check again on resume.
  const tabs = await chrome.tabs.query({ url: '*://' + new URL(url).hostname + '/*' });
  for (const target of tabs) {
    const address = pageUrl(target.url, true);
    if (!address || target.incognito || target.discarded || keys(address)[scope] !== key) continue;
    void chrome.tabs.sendMessage(target.id, { type: 'workspace:availability', url: address, enabled },
      { frameId: 0 }).catch(() => {});
  }
}
