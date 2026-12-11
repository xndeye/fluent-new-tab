/*
 * Fluent New Tab
 * Copyright (c) 2026 SnowMint
 * Licensed under the GNU General Public License v3.0 (GPL-3.0)
 * You should have received a copy of the GNU General Public License along with this program.
 * If not, see <https://www.gnu.org/licenses/>.
 */
export const HOST_PERMISSIONS: Record<string, string[]> = {
  bing: ['https://peapix.com/*', 'https://img.peapix.com/*'],
  wikimedia: ['https://commons.wikimedia.org/*', 'https://upload.wikimedia.org/'],
  unsplash: ['https://unsplash.snw-mint.workers.dev/*'],
  pexels: ['https://pexels.snw-mint.workers.dev/*'],
  pixabay: ['https://pixabay.snw-mint.workers.dev/*', 'https://cdn.pixabay.com/*'],
  suggestions: ['https://duckduckgo.com/*'],
};

export function requestPermission(origins: string[]): Promise<boolean> {
  return chrome.permissions.request({ origins });
}

export function requestApiPermission(permissions: chrome.runtime.ManifestPermission[]): Promise<boolean> {
  return chrome.permissions.request({ permissions });
}

export async function requestFeaturePermission(
  origins: string[],
  onGranted: () => void,
  onDenied: () => void,
): Promise<void> {
  const granted = await requestPermission(origins);
  if (granted) await onGranted();
  else onDenied();
}
