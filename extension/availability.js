import { pageUrl, sitePattern } from './model.js';

// Keep preferences outside the page registry. A stored pause flag is a
// deliberate choice (true: paused, false: enabled); a missing key is neither.
function keys(url) {
  const page = 'pause:page:' + url;
  const { hostname } = new URL(url);
  return hostname ? { page, site: 'pause:site:' + hostname } : { page };
}

export async function availability(url, tracked) {
  const scopes = keys(url);
  const { page, site } = scopes;
  const saved = await chrome.storage.local.get(Object.values(scopes));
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
  const scopes = keys(url);
  if (!Object.hasOwn(scopes, scope) || typeof enabled !== 'boolean') throw new Error('请选择批注范围。');
  const tab = await chrome.tabs.get(tabId);
  if (tab.incognito || tab.pendingUrl || pageUrl(tab.url, true) !== url) {
    throw new Error('页面已切换，请重新打开 DraftPins。');
  }
  const key = scopes[scope];
  await chrome.storage.local.set({ [key]: !enabled });

  // Never reload a user's tab. Frozen/discarded documents check again on resume.
  const pattern = scope === 'site' ? '*://' + new URL(url).hostname + '/*' : sitePattern(url);
  const tabs = await chrome.tabs.query({ url: pattern });
  for (const target of tabs) {
    const address = pageUrl(target.url, true);
    if (!address || target.incognito || target.discarded || keys(address)[scope] !== key) continue;
    void chrome.tabs.sendMessage(target.id, { type: 'workspace:availability', url: address, enabled },
      { frameId: 0 }).catch(() => {});
  }
}
