/*
 * Fluent New Tab
 * Copyright (c) 2026 SnowMint
 * Licensed under the GNU General Public License v3.0 (GPL-3.0)
 * You should have received a copy of the GNU General Public License along with this program.
 * If not, see <https://www.gnu.org/licenses/>.
 */

import { createRefreshTimer } from '@/core/boot/refresh-timer';
import * as refs from '@/core/shared/dom-refs';
import { getLocalizedWarningText } from '@/core/shared/dom-utils';
import {
  getActiveMsnWeatherAlert,
  getMsnForecastUrl,
  getMsnWeatherIcon,
  getWeatherRequestKey,
  getWeatherRequestOptions,
  isWeatherLocationInferred,
  WEATHER_CITY_KEY,
  WEATHER_REFRESH_INTERVAL,
} from '@/core/shared/msn-weather';
import type {
  CachedData,
  CityData,
  WeatherAlert,
  WeatherFeatureOptions,
  WeatherMessage,
  WeatherResponse,
  WeatherSnapshot,
  WeatherUnit,
} from '@/core/shared/types';

const weatherTimer = createRefreshTimer(WEATHER_REFRESH_INTERVAL);
let weatherRequest = 0;
let displayedWeather: CachedData<WeatherSnapshot> | null = null;

function readWeatherCity(): CityData | null {
  return JSON.parse(localStorage.getItem(WEATHER_CITY_KEY) ?? 'null') as CityData | null;
}

function updateWeatherAlerts(): void {
  const enabled = localStorage.getItem('weatherEnabled') === 'true' && localStorage.getItem('weatherAlertsEnabled') === 'true';
  const alert = enabled ? getActiveMsnWeatherAlert(displayedWeather?.data.weather.alerts, Date.now()) : undefined;
  renderWeatherAlertWidget(alert);
}

function showWeather(weather: CachedData<WeatherSnapshot> | null, manualCity: CityData | null): void {
  const previousName = displayedWeather && displayedWeather.data.city.name;
  if (refs.cityInput?.disabled) {
    if (weather) refs.cityInput.value = weather.data.city.name;
  } else if (refs.cityInput && (!refs.cityInput.value || refs.cityInput.value === previousName)) {
    refs.cityInput.value = manualCity?.name ?? '';
  }
  displayedWeather = weather;
  renderWeatherWidget(weather?.data ?? null);
  updateWeatherAlerts();
}

function renderWeatherStatus(key: string, message: string): void {
  if (!refs.weatherCity || !refs.weatherTemp) return;
  refs.weatherTemp.dataset.i18n = key;
  refs.weatherTemp.setAttribute('role', 'status');
  const localized = getLocalizedWarningText(key, message);
  refs.weatherCity.textContent = '';
  refs.weatherTemp.textContent = localized === key ? message : localized;
}

export async function refreshWeather(): Promise<void> {
  const request = ++weatherRequest;
  weatherTimer.stop();
  if (localStorage.getItem('weatherEnabled') !== 'true') {
    showWeather(null, null);
    return;
  }
  if (document.hidden) return;

  const inferLocation = isWeatherLocationInferred();
  let city: CityData | null = null;
  let updatedAt = Date.now();
  try {
    if (!inferLocation) {
      city = readWeatherCity();
      if (!city) {
        showWeather(null, null);
        renderWeatherStatus('weatherLocationUnavailable', 'Choose a city in Settings');
        return;
      }
    }
    const options = getWeatherRequestOptions();
    if (displayedWeather?.key !== getWeatherRequestKey(city, options)) showWeather(null, city);

    const response = await chrome.runtime.sendMessage<WeatherMessage, WeatherResponse>({
      action: 'getWeather',
      city,
      options,
    });
    if (request !== weatherRequest) return;

    if (response && typeof response === 'object') {
      updatedAt = response.updatedAt;
      const weather = city ? { ...response, data: { ...response.data, city } } : response;
      showWeather(weather, city);
      return;
    }

    showWeather(null, city);
    if (response === 'location-unavailable') {
      renderWeatherStatus('weatherLocationUnavailable', 'Choose a city in Settings');
    } else if (response === 'permission-required') {
      renderWeatherStatus('weatherPermissionRequired', 'Grant MSN Weather access in Settings');
    } else {
      renderWeatherStatus('weatherLoadFailed', 'Could not load weather');
    }
  } catch (error) {
    if (request !== weatherRequest) return;
    console.error('Could not load weather', { error });
    showWeather(null, city);
    renderWeatherStatus('weatherLoadFailed', 'Could not load weather');
  } finally {
    if (request === weatherRequest && (inferLocation || city)) {
      weatherTimer.schedule(updatedAt, () => void refreshWeather());
    }
  }
}

export function initWeather(): WeatherFeatureOptions {
  document.addEventListener('visibilitychange', () => void refreshWeather());

  return {
    refreshWeather,
    updateWeatherAlerts,
    selectCity: (city: CityData) => {
      localStorage.setItem(WEATHER_CITY_KEY, JSON.stringify(city));
      void refreshWeather();
    },
  };
}

function renderWeatherWidget(snapshot: WeatherSnapshot | null): void {
  if (!refs.weatherCity || !refs.weatherTemp || !refs.weatherIcon || !refs.weatherWidget) return;
  delete refs.weatherTemp.dataset.i18n;
  refs.weatherTemp.removeAttribute('role');
  if (!snapshot) {
    refs.weatherCity.textContent = '--';
    refs.weatherTemp.textContent = '--';
    refs.weatherIcon.replaceChildren();
    return;
  }

  const { temperature, symbol, icon, description } = snapshot.weather.current_weather;
  const { route, unit } = snapshot.options;
  const unitSymbol = unit === 'c' ? '°C' : '°F';

  refs.weatherCity.textContent = snapshot.city.name;
  refs.weatherTemp.textContent = `${Math.round(temperature)}${unitSymbol}`;

  const img = document.createElement('img');
  img.src = getMsnWeatherIcon(symbol, icon, route);
  img.alt = description || '';
  if (description) img.title = description;
  img.className = 'fluent-icon';

  refs.weatherIcon.replaceChildren(img);

  updateWeatherHref(refs.weatherWidget, unit);
}

function renderWeatherAlertWidget(alert: WeatherAlert | undefined): void {
  let widget = document.getElementById('weather-alerts-widget');
  if (!alert) {
    widget?.remove();
    return;
  }

  if (!widget) {
    widget = document.createElement('div');
    widget.id = 'weather-alerts-widget';
    widget.className = 'weather-alert-container';
    document.body.appendChild(widget);
  }

  const icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  icon.classList.add('weather-alert-icon');
  icon.setAttribute('aria-hidden', 'true');
  const symbol = document.createElementNS('http://www.w3.org/2000/svg', 'use');
  symbol.setAttribute('href', '#icon-info-fluent');
  icon.appendChild(symbol);

  const message = document.createElement('span');
  message.className = 'weather-alert-text';
  message.textContent = alert.title;
  widget.replaceChildren(icon, message);
}

function updateWeatherHref(el?: HTMLAnchorElement | null, unit?: WeatherUnit): void {
  const w = el || (document.getElementById('weatherWidget') as HTMLAnchorElement | null);
  if (!w) return;
  const currentUnit = unit || (localStorage.getItem('weatherUnit') as WeatherUnit) || 'c';
  const language = localStorage.getItem('userLanguage') || 'en_US';
  w.href = getMsnForecastUrl(language, currentUnit);
}

document.addEventListener('i18nReady', () => {
  updateWeatherHref();
});

document.addEventListener('pointerdown', (e) => {
  const target = (e.target as HTMLElement | null)?.closest('#weatherWidget') as HTMLAnchorElement | null;
  if (target) updateWeatherHref(target);
});
