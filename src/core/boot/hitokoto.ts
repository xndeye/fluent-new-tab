/*
 * Fluent New Tab
 * Copyright (c) 2026 SnowMint
 * Licensed under the GNU General Public License v3.0 (GPL-3.0)
 * You should have received a copy of the GNU General Public License along with this program.
 * If not, see <https://www.gnu.org/licenses/>.
 */

import { createRefreshTimer } from '@/core/boot/refresh-timer';
import { getLocalizedWarningText } from '@/core/shared/dom-utils';
import { getHitokotoRequestUrl, HITOKOTO_CACHE_DURATION } from '@/core/shared/hitokoto';
import type { HitokotoMessage, HitokotoQuote, HitokotoResponse } from '@/core/shared/hitokoto';

const quoteTimer = createRefreshTimer(HITOKOTO_CACHE_DURATION);
let quoteRequest = 0;

function isHitokotoActive(): boolean {
  return localStorage.getItem('displayEnabled') !== 'false' && localStorage.getItem('displayType') === 'hitokoto';
}

export function initHitokoto(wrapper: HTMLElement | null, refreshDisplay: (wrapper: HTMLElement) => void): void {
  if (!wrapper) return;

  document.addEventListener('visibilitychange', () => {
    if (isHitokotoActive()) void renderHitokoto(wrapper);
  });
  window.addEventListener('storage', ({ storageArea, key }) => {
    if (storageArea !== localStorage || !(isHitokotoActive() || wrapper.dataset.currentMode === 'hitokoto')) return;
    switch (key) {
      case null:
      case 'displayEnabled':
      case 'displayType':
      case 'hitokotoApi':
      case 'hitokotoCategory':
      case 'hitokotoUrl':
        refreshDisplay(wrapper);
    }
  });
}

export function stopHitokoto(wrapper: HTMLElement): void {
  ++quoteRequest;
  quoteTimer.stop();
  delete wrapper.dataset.hitokotoUrl;
}

function renderStatus(wrapper: HTMLElement, key: string, message: string): void {
  const heading = document.createElement('h1');
  heading.className = 'greeting-text';
  heading.setAttribute('role', 'status');
  heading.dataset.i18n = key;
  const localized = getLocalizedWarningText(key, message);
  heading.textContent = localized === key ? message : localized;
  wrapper.replaceChildren(heading);
}

export async function renderHitokoto(wrapper: HTMLElement): Promise<void> {
  const request = ++quoteRequest;
  quoteTimer.stop();
  if (document.hidden) return;

  const url = getHitokotoRequestUrl();
  if (!url) {
    delete wrapper.dataset.hitokotoUrl;
    renderStatus(wrapper, 'hitokotoConfigure', 'Enter a self-hosted API URL in More options.');
    return;
  }

  if (wrapper.dataset.hitokotoUrl !== url) {
    wrapper.dataset.hitokotoUrl = url;
    renderStatus(wrapper, 'hitokotoLoading', 'Loading quote…');
  }

  let updatedAt = Date.now();
  try {
    const response = await chrome.runtime.sendMessage<HitokotoMessage, HitokotoResponse>({ action: 'getHitokoto', url });
    if (request !== quoteRequest) return;

    if (response === 'permission-required') {
      renderStatus(wrapper, 'hitokotoPermissionRequired', 'Enable Hitokoto in Settings to grant access.');
    } else if (response) {
      updatedAt = response.updatedAt;
      showHitokoto(wrapper, response.data);
    } else {
      renderStatus(wrapper, 'hitokotoError', 'Could not load a quote. Check the endpoint in More options.');
    }
  } catch (error) {
    if (request !== quoteRequest) return;
    console.error('Could not load Hitokoto quote', { error });
    renderStatus(wrapper, 'hitokotoError', 'Could not load a quote. Check the endpoint in More options.');
  } finally {
    if (request === quoteRequest) quoteTimer.schedule(updatedAt, () => void renderHitokoto(wrapper));
  }
}

function showHitokoto(wrapper: HTMLElement, quote: HitokotoQuote): void {
  const heading = document.createElement('h1');
  heading.className = 'greeting-text';
  heading.textContent = quote.text;

  if (quote.attribution) {
    const sourceLine = document.createElement('p');
    sourceLine.className = 'hitokoto-source';
    sourceLine.textContent = quote.attribution;
    wrapper.replaceChildren(heading, sourceLine);
  } else {
    wrapper.replaceChildren(heading);
  }
}
