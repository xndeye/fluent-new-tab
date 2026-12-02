/*
 * Fluent New Tab
 * Copyright (c) 2026 SnowMint
 * Licensed under the GNU General Public License v3.0 (GPL-3.0)
 * You should have received a copy of the GNU General Public License along with this program.
 * If not, see <https://www.gnu.org/licenses/>.
 */

import type { CachedData } from '@/core/shared/types';

export const HITOKOTO_CACHE_DURATION = 10 * 60 * 1000;

export interface HitokotoQuote {
  text: string;
  attribution: string;
}

export type HitokotoMessage = { action: 'getHitokoto'; url: string };
export type HitokotoResponse = CachedData<HitokotoQuote> | 'permission-required' | null;

export function getHitokotoCategories(): string[] {
  const categories = localStorage.getItem('hitokotoCategory');
  return categories ? categories.split(',') : [];
}

export function getHitokotoUrl(api: string | null, customUrl: string | null): URL | null {
  if (api === 'custom') return customUrl ? parseHitokotoUrl(customUrl) : null;
  return new URL(api === 'international' ? 'https://international.v1.hitokoto.cn/' : 'https://v1.hitokoto.cn/');
}

export function getHitokotoRequestUrl(): string {
  const url = getHitokotoUrl(localStorage.getItem('hitokotoApi'), localStorage.getItem('hitokotoUrl'));
  if (!url) return '';
  url.searchParams.set('encode', 'json');
  url.searchParams.delete('c');
  for (const category of getHitokotoCategories()) {
    url.searchParams.append('c', category);
  }
  return url.href;
}

export function parseHitokotoUrl(value: string): URL | null {
  try {
    const url = new URL(value);
    return ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password ? url : null;
  } catch {
    return null;
  }
}

export function getHitokotoPermissionOrigin(url: URL): string | null {
  return url.protocol === 'https:' ? `${url.protocol}//${url.hostname}/*` : null;
}
