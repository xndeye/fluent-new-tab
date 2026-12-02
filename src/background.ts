/*
 * Fluent New Tab
 * Copyright (c) 2026 SnowMint
 * Licensed under the GNU General Public License v3.0 (GPL-3.0)
 * You should have received a copy of the GNU General Public License along with this program.
 * If not, see <https://www.gnu.org/licenses/>.
 */

import { getHitokotoPermissionOrigin, HITOKOTO_CACHE_DURATION, parseHitokotoUrl } from '@/core/shared/hitokoto';
import {
  getMsnWeather,
  getMsnWeatherOrigin,
  getWeatherRequestKey,
  WEATHER_REFRESH_INTERVAL,
} from '@/core/shared/msn-weather';
import type { HitokotoMessage, HitokotoQuote, HitokotoResponse } from '@/core/shared/hitokoto';
import type { CachedData, WeatherMessage, WeatherResponse, WeatherSnapshot } from '@/core/shared/types';

const UPDATE_NOTICE_PENDING_KEY = 'update_notice_pending';
const UPDATE_NOTICE_VERSION_KEY = 'update_notice_version';
const PERSISTENT_BACKUP_KEY = 'fluent_persistent_backup_v1';

const DEFAULT_INSTALL_PREFERENCES = {
  shortcuts:
    '[{"name":"Wikipedia","url":"https://wikipedia.com","customIcon":"https://upload.wikimedia.org/wikipedia/en/8/80/Wikipedia-logo-v2.svg"},{"name":"YouTube","url":"https://youtube.com","customIcon":null},{"name":"Github","url":"https://github.com/snw-mint/fluent-new-tab","customIcon":"https://upload.wikimedia.org/wikipedia/commons/9/91/Octicons-mark-github.svg"},{"name":"BMC","url":"https://buymeacoffee.com/snw.mint"},{"name":"Spotify","url":"https://spotify.com","customIcon":null},{"name":"MD3: New Tab","url":"https://snw-mint.github.io/md3-new-tab/","customIcon":"https://snw-mint.github.io/md3-new-tab/assets/md3-logo.svg"}]',
  shortcutsTree:
    '[{"name":"Wikipedia","url":"https://wikipedia.com","customIcon":"https://upload.wikimedia.org/wikipedia/en/8/80/Wikipedia-logo-v2.svg"},{"name":"YouTube","url":"https://youtube.com","customIcon":null},{"name":"Github","url":"https://github.com/snw-mint/fluent-new-tab","customIcon":"https://upload.wikimedia.org/wikipedia/commons/9/91/Octicons-mark-github.svg"},{"name":"BMC","url":"https://buymeacoffee.com/snow.mint"},{"name":"Spotify","url":"https://spotify.com","customIcon":null},{"name":"MD3: New Tab","url":"https://snw-mint.github.io/md3-new-tab/","customIcon":"https://snw-mint.github.io/md3-new-tab/assets/md3-logo.svg"}]',
  theme: 'auto',
  shortcutsVisible: 'true',
  shortcutsRows: '1',
  launcherEnabled: 'true',
  launcherProvider: 'microsoft',
  showGreeting: 'true',
  greetingName: '',
  userLanguage: 'en_US',
  searchEngine: 'system',
  searchBarVisible: 'true',
  compactBarEnabled: 'false',
  accentColorEnabled: 'true',
  accentColorMode: 'manual',
  accentColorValue: '#107C41',
  displayType: 'greeting',
  dateFormat: 'weekday',
  timeFormat: '24h',
  customTimeFormat: '',
  clockTimezone: 'auto',
  askAiEnabled: 'false',
};

const loadWeather = createCachedLoader<WeatherSnapshot, 'permission-required' | 'location-unavailable'>(
  'weatherSnapshot',
  WEATHER_REFRESH_INTERVAL,
);
const loadHitokoto = createCachedLoader<HitokotoQuote, 'permission-required'>('hitokotoQuote', HITOKOTO_CACHE_DURATION);

chrome.runtime.onInstalled.addListener((details) => {
  chrome.runtime.setUninstallURL('https://snw-mint.github.io/fluent-new-tab/uninstall.html');

  if (details.reason === 'install') {
    chrome.storage.local.set({
      [PERSISTENT_BACKUP_KEY]: DEFAULT_INSTALL_PREFERENCES,
    });

    chrome.tabs.create({
      url: chrome.runtime.getURL('setup/setup.html'),
    });
  }

  if (details.reason === 'update') {
    const version = chrome.runtime.getManifest().version;
    void chrome.alarms.clear('weatherAlertsFetch');

    chrome.storage.local.set({
      [UPDATE_NOTICE_PENDING_KEY]: true,
      [UPDATE_NOTICE_VERSION_KEY]: version,
    });
  }
});

chrome.action.onClicked.addListener(() => {
  chrome.tabs.create({});
});

chrome.runtime.onMessage.addListener((message: WeatherMessage | HitokotoMessage, _sender, sendResponse) => {
  let result: Promise<WeatherResponse | HitokotoResponse>;
  switch (message.action) {
    case 'getWeather': {
      const { city, options } = message;
      result = loadWeather(getWeatherRequestKey(city, options), async () => {
        if (!(await chrome.permissions.contains({ origins: [getMsnWeatherOrigin(options.route)] }))) {
          return 'permission-required';
        }
        return getMsnWeather(city, options);
      });
      break;
    }
    case 'getHitokoto':
      result = loadHitokoto(message.url, () => fetchQuote(message.url));
      break;
    default:
      return;
  }

  void result.then(sendResponse, (error) => {
    console.error('Could not load widget data', { action: message.action, error });
    sendResponse(null);
  });
  return true;
});

function createCachedLoader<T extends object, Failure extends string>(storageKey: string, maxAge: number) {
  type Result = CachedData<T> | Failure;
  const pending = new Map<string, Promise<Result>>();

  async function readOrFetch(key: string, load: () => Promise<T | Failure>): Promise<Result> {
    const stored = await chrome.storage.local.get(storageKey);
    const cached = stored[storageKey] as CachedData<T> | undefined;
    if (cached?.key === key && Date.now() - cached.updatedAt < maxAge) return cached;

    let data: T | Failure;
    try {
      data = await load();
    } catch (error) {
      console.warn('Retrying widget request', { storageKey, error });
      data = await load();
    }
    if (typeof data === 'string') return data;

    const cache: CachedData<T> = { key, updatedAt: Date.now(), data };
    await chrome.storage.local.set({ [storageKey]: cache });
    return cache;
  }

  return (key: string, load: () => Promise<T | Failure>): Promise<Result> => {
    const existing = pending.get(key);
    if (existing) return existing;

    const result = readOrFetch(key, load).finally(() => {
      pending.delete(key);
    });
    pending.set(key, result);
    return result;
  };
}

async function fetchQuote(requestUrl: string): Promise<HitokotoQuote | 'permission-required'> {
  const url = parseHitokotoUrl(requestUrl);
  if (!url) throw new TypeError('Invalid Hitokoto API URL');

  const origin = getHitokotoPermissionOrigin(url);
  if (origin && !(await chrome.permissions.contains({ origins: [origin] }))) return 'permission-required';

  const response = await fetch(url, { cache: 'no-store' });
  if (!response.ok) throw new Error(`Hitokoto API returned HTTP ${response.status}`);
  const data: unknown = await response.json();
  if (!data || typeof data !== 'object' || !('hitokoto' in data) || typeof data.hitokoto !== 'string' || !data.hitokoto.trim()) {
    throw new TypeError('Hitokoto API response is missing quote text');
  }

  const author = 'from_who' in data && typeof data.from_who === 'string' ? data.from_who.trim() : '';
  const source = 'from' in data && typeof data.from === 'string' ? data.from.trim() : '';
  return { text: data.hitokoto, attribution: [author, source].filter(Boolean).join(' · ') };
}
