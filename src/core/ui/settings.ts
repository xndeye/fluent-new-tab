/*
 * Fluent New Tab
 * Copyright (c) 2026 SnowMint
 * Licensed under the GNU General Public License v3.0 (GPL-3.0)
 * You should have received a copy of the GNU General Public License along with this program.
 * If not, see <https://www.gnu.org/licenses/>.
 */

import * as refs from '@/core/shared/dom-refs';
import { getById, getInputTarget, getSelectTarget, getLocalizedWarningText } from '@/core/shared/dom-utils';
import { applyAccentColor } from '@/core/boot/theme';
import { getDisplayScaleBounds, getDisplayScaleForType, applyDisplayScale, getTimeFormat } from '@/core/boot/display';
import {
  getHitokotoCategories,
  getHitokotoPermissionOrigin,
  getHitokotoUrl,
  parseHitokotoUrl,
} from '@/core/shared/hitokoto';
import {
  getMsnWeatherOrigin,
  getWeatherRequestOptions,
  getWeatherRoute,
  isWeatherLocationInferred,
  searchMsnCities,
  WEATHER_CITY_KEY,
  WEATHER_INFER_LOCATION_KEY,
} from '@/core/shared/msn-weather';
import { activeShortcutDropdowns } from '@/core/shared/state';
import type {
  CityData,
  WallpaperSource,
  WallpaperType,
  WeatherFeatureOptions,
  WeatherRequestOptions,
  WeatherUnit,
} from '@/core/shared/types';

function updateWeatherVisibility(visible: boolean, animate: boolean): void {
  if (refs.weatherWidget) refs.weatherWidget.style.display = visible ? 'flex' : 'none';
  import('@/core/ui/ui-components').then(({ setCollapsible }) => {
    if (refs.cityInputGroup) setCollapsible(refs.cityInputGroup, visible, animate);
    const moreSettings = document.getElementById('weatherMoreSetting');
    if (moreSettings) setCollapsible(moreSettings, visible, animate);
  });
}

export function bindWeatherFeature(options: WeatherFeatureOptions): void {
  const weatherRoute = getById<HTMLSelectElement>('weatherRouteSelect');
  const requestWeatherPermission = (route: WeatherRequestOptions['route'], onGranted: () => void, onDenied: () => void) => {
    import('@/core/ui/ui-components').then(({ requestFeaturePermissionUI }) => {
      requestFeaturePermissionUI(
        [getMsnWeatherOrigin(route)],
        route === 'msn-cn' ? 'MSN China' : 'MSN Weather',
        onGranted,
        onDenied,
      );
    });
  };

  const enabled = localStorage.getItem('weatherEnabled') === 'true';
  const route = getWeatherRoute();
  updateWeatherVisibility(enabled, false);
  if (enabled) {
    if (localStorage.getItem('weatherPermissionDeclined') === route) {
      void options.refreshWeather();
    } else {
      requestWeatherPermission(route, options.refreshWeather, () => {
        localStorage.setItem('weatherPermissionDeclined', route);
        void options.refreshWeather();
      });
    }
  }
  if (weatherRoute) {
    weatherRoute.value = route;
    weatherRoute.addEventListener('change', () => {
      const previous = getWeatherRoute();
      const next = weatherRoute.value === 'msn-cn' ? 'msn-cn' : 'msn';
      if (next === previous) return;
      requestWeatherPermission(next, () => {
        localStorage.setItem('weatherRoute', next);
        localStorage.removeItem('weatherPermissionDeclined');
        void options.refreshWeather();
      }, () => {
        weatherRoute.value = previous;
        weatherRoute.dispatchEvent(new Event('change', { bubbles: true }));
      });
    });
  }
  if (refs.toggleWeather) {
    refs.toggleWeather.checked = enabled;
    refs.toggleWeather.addEventListener('change', (event) => {
      const target = event.currentTarget as HTMLInputElement;
      if (target.checked) {
        requestWeatherPermission(
          getWeatherRoute(),
          () => {
            localStorage.removeItem('weatherPermissionDeclined');
            localStorage.setItem('weatherEnabled', 'true');
            updateWeatherVisibility(true, true);
            void options.refreshWeather();
          },
          () => {
            target.checked = false;
          },
        );
      } else {
        localStorage.setItem('weatherEnabled', 'false');
        updateWeatherVisibility(false, true);
        void options.refreshWeather();
      }
    });
  }

  if (refs.toggleFahrenheit) {
    refs.toggleFahrenheit.checked = localStorage.getItem('weatherUnit') === 'f';
    refs.toggleFahrenheit.addEventListener('change', (event) => {
      const target = event.target as HTMLInputElement;
      const unit: WeatherUnit = target.checked ? 'f' : 'c';
      localStorage.setItem('weatherUnit', unit);
      void options.refreshWeather();
    });
  }

  bindWeatherLocation(options);

  if (refs.weatherMoreBtn && refs.weatherMoreContainer) {
    refs.weatherMoreBtn.addEventListener('click', () => {
      const isCollapsed = refs.weatherMoreContainer.classList.contains('collapsed');
      if (isCollapsed) {
        resetSettingsAccordions(refs.weatherMoreContainer);
        refs.weatherMoreContainer.classList.remove('collapsed');
        refs.weatherMoreBtn.classList.add('expanded');
        refs.weatherMoreContainer.style.maxHeight = '500px';
      } else {
        refs.weatherMoreContainer.classList.add('collapsed');
        refs.weatherMoreBtn.classList.remove('expanded');
        refs.weatherMoreContainer.style.maxHeight = '';
      }
    });
  }

  if (refs.toggleWeatherAlerts) {
    refs.toggleWeatherAlerts.checked = localStorage.getItem('weatherAlertsEnabled') === 'true';
    refs.toggleWeatherAlerts.addEventListener('change', (event) => {
      const target = event.target as HTMLInputElement;
      localStorage.setItem('weatherAlertsEnabled', String(target.checked));
      options.updateWeatherAlerts();
    });
  }

  window.addEventListener('storage', ({ storageArea, key }) => {
    if (storageArea !== localStorage) return;
    switch (key) {
      case null:
      case 'weatherEnabled': {
        const enabled = localStorage.getItem('weatherEnabled') === 'true';
        if (refs.toggleWeather) refs.toggleWeather.checked = enabled;
        updateWeatherVisibility(enabled, false);
        break;
      }
      case 'weatherRoute':
        if (weatherRoute) {
          weatherRoute.value = getWeatherRoute();
          weatherRoute.dispatchEvent(new Event('change', { bubbles: true }));
        }
        break;
      case 'weatherUnit':
        if (refs.toggleFahrenheit) refs.toggleFahrenheit.checked = localStorage.getItem('weatherUnit') === 'f';
        break;
      case 'weatherAlertsEnabled':
        if (refs.toggleWeatherAlerts) {
          refs.toggleWeatherAlerts.checked = localStorage.getItem('weatherAlertsEnabled') === 'true';
        }
        options.updateWeatherAlerts();
        return;
      case WEATHER_CITY_KEY:
      case 'userLanguage':
        break;
      default:
        return;
    }
    void options.refreshWeather();
  });
}

function bindWeatherLocation({ refreshWeather, selectCity }: WeatherFeatureOptions): void {
  const { cityInput, cityInputGroup, citySuggestionsDropdown, citySuggestionsList, saveCityBtn } = refs;
  if (!cityInput || !citySuggestionsDropdown || !citySuggestionsList) return;
  const parentGroup = cityInputGroup?.closest<HTMLElement>('.setting-group');
  const toggleInferLocation = getById<HTMLInputElement>('toggleWeatherInferLocation');

  function closeCityDropdown(): void {
    citySuggestionsDropdown.classList.remove('active');
    if (parentGroup) parentGroup.style.zIndex = '';
    if (cityInputGroup) cityInputGroup.style.zIndex = '';
  }

  function updateLocationInput(): void {
    const inferred = isWeatherLocationInferred();
    if (toggleInferLocation) toggleInferLocation.checked = inferred;
    if (cityInput.disabled && !inferred) cityInput.value = '';
    cityInput.disabled = inferred;
    if (saveCityBtn) saveCityBtn.disabled = inferred;
    if (inferred) closeCityDropdown();
  }

  updateLocationInput();
  toggleInferLocation?.addEventListener('change', () => {
    localStorage.setItem(WEATHER_INFER_LOCATION_KEY, String(toggleInferLocation.checked));
    updateLocationInput();
    void refreshWeather();
  });
  window.addEventListener('storage', ({ storageArea, key }) => {
    if (storageArea !== localStorage || key !== WEATHER_INFER_LOCATION_KEY) return;
    updateLocationInput();
    void refreshWeather();
  });

  async function handleCitySearch(): Promise<void> {
    const query = cityInput.value.trim();
    if (!query) return;

    const status = document.createElement('li');
    status.className = 'fluent-select-option';
    status.style.opacity = '0.7';
    status.textContent = chrome.i18n?.getMessage('searchingCity') || 'Searching...';
    citySuggestionsList.replaceChildren(status);

    citySuggestionsDropdown.classList.add('active');
    if (parentGroup) parentGroup.style.zIndex = '100';
    if (cityInputGroup) cityInputGroup.style.zIndex = '100';

    let results: CityData[];
    try {
      results = await searchMsnCities(query, getWeatherRequestOptions());
    } catch (error) {
      console.error('MSN Weather city search failed', { query, error });
      status.textContent = getLocalizedWarningText('weatherCitySearchFailed', 'Could not search for cities');
      return;
    }

    if (results.length === 0) {
      status.textContent = chrome.i18n?.getMessage('noResultsFound') || 'No results found';
      return;
    }

    citySuggestionsList.replaceChildren();
    results.forEach((city) => {
      const option = document.createElement('li');
      option.className = 'fluent-select-option';
      option.textContent = city.name;
      option.addEventListener('click', () => {
        cityInput.value = city.name;
        selectCity(city);
        closeCityDropdown();
      });
      citySuggestionsList.appendChild(option);
    });
  }

  saveCityBtn?.addEventListener('click', (event) => {
    event.preventDefault();
    void handleCitySearch();
  });
  cityInput.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      void handleCitySearch();
    }
  });
  document.addEventListener('click', (event) => {
    if (citySuggestionsDropdown.classList.contains('active') && !cityInputGroup?.contains(event.target as Node)) {
      closeCityDropdown();
    }
  });
}

export function bindAccentColorFeature(options: any): void {
  options.applyInitialAccentState();
  const savedMode = localStorage.getItem('accentColorMode') || 'auto';
  const savedColor = localStorage.getItem('accentColorValue') || '#0078D4';

  const clearPresetSelection = () => {
    refs.accentPresetsRow?.querySelectorAll<HTMLElement>('.color-preset-btn').forEach((b) => {
      b.classList.remove('selected');
      if (b.classList.contains('auto-preset') || b.classList.contains('custom-preset')) b.style.backgroundColor = '';
    });
  };

  if (refs.accentPresetsRow) {
    clearPresetSelection();
    if (savedMode === 'auto') {
      refs.accentPresetsRow.querySelector<HTMLElement>('[data-color="auto"]')?.classList.add('selected');
    } else {
      const presetBtn = refs.accentPresetsRow.querySelector<HTMLElement>(`[data-color="${savedColor}"]`);
      if (presetBtn) {
        presetBtn.classList.add('selected');
      } else if (refs.accentCustomColor) {
        refs.accentCustomColor.closest('.custom-preset')?.classList.add('selected');
        refs.accentCustomColor.value = savedColor;
      }
    }
  }

  const toggleAuto = document.getElementById('toggleAccentWallpaper') as HTMLInputElement | null;
  if (toggleAuto) {
    toggleAuto.checked = savedMode === 'auto';
    toggleAuto.addEventListener('change', async (event) => {
      const target = event.target as HTMLInputElement;
      if (target.checked) {
        localStorage.setItem('accentColorMode', 'auto');
        clearPresetSelection();
        refs.accentPresetsRow?.querySelector('[data-color="auto"]')?.classList.add('selected');
        await options.applyWallpaperLogic();
      } else {
        localStorage.setItem('accentColorMode', 'manual');
        const currentSavedColor = localStorage.getItem('accentColorValue') || '#0078D4';
        applyAccentColor(currentSavedColor);
        clearPresetSelection();
        const presetBtn = refs.accentPresetsRow?.querySelector(`[data-color="${currentSavedColor}"]`);
        if (presetBtn) presetBtn.classList.add('selected');
        else refs.accentCustomColor?.closest('.custom-preset')?.classList.add('selected');
      }
    });
  }

  if (refs.accentPresetsRow) {
    refs.accentPresetsRow.querySelectorAll<HTMLElement>('.color-preset-btn').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        if ((e.target as HTMLElement).tagName === 'INPUT') return;
        clearPresetSelection();
        btn.classList.add('selected');
        if (!btn.classList.contains('custom-preset') && refs.accentCustomColor)
          refs.accentCustomColor.value = '#000000';

        const color = btn.getAttribute('data-color');
        if (color && color !== 'auto') {
          localStorage.setItem('accentColorValue', color);
          localStorage.setItem('accentColorMode', 'manual');
          applyAccentColor(color);
          if (toggleAuto) toggleAuto.checked = false;
        } else if (color === 'auto') {
          localStorage.setItem('accentColorMode', 'auto');
          if (toggleAuto) toggleAuto.checked = true;
          void options.applyWallpaperLogic();
        }
      });
    });
  }

  if (refs.accentCustomColor) {
    const customBtn = refs.accentCustomColor.closest('.custom-preset') as HTMLElement;
    refs.accentCustomColor.addEventListener('click', async (event) => {
      event.preventDefault();
      const { initCustomColorPicker } = await import('@/core/lazy/color-picker');
      const { warningModal } = await import('@/core/ui/ui-components');
      initCustomColorPicker(customBtn, warningModal, clearPresetSelection);
    });
  }

  if (refs.accentMoreBtn && refs.accentMoreContainer) {
    refs.accentMoreBtn.addEventListener('click', () => {
      const isCollapsed = refs.accentMoreContainer.classList.contains('collapsed');
      if (isCollapsed) {
        resetSettingsAccordions(refs.accentMoreContainer);
        refs.accentMoreContainer.classList.remove('collapsed');
        refs.accentMoreBtn.classList.add('expanded');
        refs.accentMoreContainer.style.maxHeight = '500px';
      } else {
        refs.accentMoreContainer.classList.add('collapsed');
        refs.accentMoreBtn.classList.remove('expanded');
        refs.accentMoreContainer.style.maxHeight = '';
      }
    });
  }
}

export function bindSurfaceTintFeature(): void {
  const toggleSurfaceTint = refs.toggleSurfaceTint as HTMLInputElement | null;

  if (!toggleSurfaceTint) return;

  const isActive = localStorage.getItem('fluent_surface_tint') === 'true';
  toggleSurfaceTint.checked = isActive;

  toggleSurfaceTint.addEventListener('change', (event) => {
    const target = event.target as HTMLInputElement | null;
    if (!target) return;

    const isChecked = target.checked;
    localStorage.setItem('fluent_surface_tint', String(isChecked));

    if (isChecked) {
      document.documentElement.setAttribute('data-surface-tint', 'true');
    } else {
      document.documentElement.removeAttribute('data-surface-tint');
    }
  });
}

function requestHitokotoPermission(endpoint: URL | null, onGranted: () => void, onDenied: () => void): void {
  const origin = endpoint && getHitokotoPermissionOrigin(endpoint);
  if (!origin) {
    onGranted();
    return;
  }
  void import('@/core/ui/ui-components').then(({ requestFeaturePermissionUI }) =>
    requestFeaturePermissionUI([origin], endpoint.origin, onGranted, onDenied),
  );
}

function bindHitokotoSettings(refreshDisplay: () => void): void {
  const categoryGroup = document.getElementById('hitokotoCategories');
  const api = getById<HTMLSelectElement>('hitokotoApiSelect');
  const urlGroup = document.getElementById('hitokotoUrlGroup');
  const url = getById<HTMLInputElement>('hitokotoUrlInput');
  if (!categoryGroup || !api || !urlGroup || !url) return;

  const categories = Array.from(categoryGroup.querySelectorAll<HTMLInputElement>('input[type="checkbox"]'));
  function syncCategories(): void {
    const saved = getHitokotoCategories();
    categories.forEach((input) => {
      input.checked = saved.includes(input.value);
    });
  }
  syncCategories();
  api.value = localStorage.getItem('hitokotoApi') || 'china';
  url.value = localStorage.getItem('hitokotoUrl') || '';
  const updateUrlVisibility = () => {
    urlGroup.style.display = api.value === 'custom' ? 'flex' : 'none';
  };
  updateUrlVisibility();

  categoryGroup.addEventListener('change', () => {
    const selected = categories.filter((input) => input.checked).map((input) => input.value);
    localStorage.setItem('hitokotoCategory', selected.join(','));
    refreshDisplay();
  });
  api.addEventListener('change', () => {
    const previous = localStorage.getItem('hitokotoApi') || 'china';
    const next = api.value;
    if (next === previous) return;
    requestHitokotoPermission(
      getHitokotoUrl(next, localStorage.getItem('hitokotoUrl')),
      () => {
        localStorage.setItem('hitokotoApi', next);
        updateUrlVisibility();
        refreshDisplay();
      },
      () => {
        api.value = previous;
        api.dispatchEvent(new Event('change', { bubbles: true }));
      },
    );
  });
  url.addEventListener('input', () => url.setCustomValidity(''));
  url.addEventListener('change', () => {
    const value = url.value.trim();
    if (value === (localStorage.getItem('hitokotoUrl') || '')) return;
    const endpoint = value ? parseHitokotoUrl(value) : null;
    if (value && !endpoint) {
      url.setCustomValidity(
        getLocalizedWarningText('hitokotoInvalidUrl', 'Enter a valid HTTP or HTTPS URL without credentials.'),
      );
      url.reportValidity();
      return;
    }
    requestHitokotoPermission(
      endpoint,
      () => {
        localStorage.setItem('hitokotoUrl', value);
        refreshDisplay();
      },
      () => {
        url.value = localStorage.getItem('hitokotoUrl') || '';
      },
    );
  });
  window.addEventListener('storage', ({ storageArea, key }) => {
    if (storageArea !== localStorage) return;
    switch (key) {
      case 'hitokotoCategory':
        syncCategories();
        break;
      case 'hitokotoApi':
        api.value = localStorage.getItem('hitokotoApi') || 'china';
        updateUrlVisibility();
        api.dispatchEvent(new Event('change', { bubbles: true }));
        break;
      case 'hitokotoUrl':
        url.value = localStorage.getItem('hitokotoUrl') || '';
        break;
    }
  });
}

export function bindDisplayFeature(options: any): void {
  const subHitokoto = document.getElementById('subHitokoto');
  const requestCurrentHitokotoPermission = (onGranted: () => void, onDenied: () => void) => {
    const endpoint = getHitokotoUrl(localStorage.getItem('hitokotoApi'), localStorage.getItem('hitokotoUrl'));
    requestHitokotoPermission(endpoint, onGranted, onDenied);
  };
  bindHitokotoSettings(() => options.initDisplayWidget(refs.displayWrapper));
  const toggleDisplay = document.getElementById('toggleDisplay') as HTMLInputElement | null;
  if (toggleDisplay) {
    toggleDisplay.checked = options.getDisplayEnabled();
    import('@/core/ui/ui-components').then(({ setCollapsible }) => {
      const mainOptionsInit = document.getElementById('displayMainOptions');
      setCollapsible(mainOptionsInit, toggleDisplay.checked, false);
    });

    toggleDisplay.addEventListener('change', (event) => {
      const target = event.currentTarget as HTMLInputElement;
      const enabled = target.checked;
      const apply = () => {
        options.setDisplayVisible(enabled);
        void import('@/core/ui/ui-components').then(({ setCollapsible }) => {
          setCollapsible(document.getElementById('displayMainOptions'), enabled, true);
        });
      };
      if (enabled && localStorage.getItem('displayType') === 'hitokoto') {
        requestCurrentHitokotoPermission(apply, () => {
          target.checked = false;
        });
      } else {
        apply();
      }
    });
  }

  if (refs.displayToggleBtn && refs.displaySliderContainer) {
    refs.displayToggleBtn.addEventListener('click', () => {
      const isCollapsed = refs.displaySliderContainer.classList.contains('collapsed');
      if (isCollapsed) {
        resetSettingsAccordions(refs.displaySliderContainer);
        refs.displaySliderContainer.classList.remove('collapsed');
        refs.displayToggleBtn.classList.add('expanded');
        refs.displaySliderContainer.style.maxHeight = '500px';
      } else {
        refs.displaySliderContainer.classList.add('collapsed');
        refs.displayToggleBtn.classList.remove('expanded');
        refs.displaySliderContainer.style.maxHeight = '';
      }
    });
  }

  const updateSliderProgress = (sliderInput: HTMLInputElement) => {
    const min = parseInt(sliderInput.min, 10);
    const max = parseInt(sliderInput.max, 10);
    const val = parseInt(sliderInput.value, 10);
    sliderInput.style.setProperty('--slider-progress', `${(val - min) / (max - min)}`);
    const valEl = sliderInput.parentElement?.querySelector('.fluent-slider-value');
    if (valEl) {
      valEl.textContent = sliderInput.value;
    }
  };

  const syncDisplayScaleSlider = (preset?: string) => {
    if (!refs.displayScaleSlider) return;
    const currentType = preset || refs.displayTypeSelect?.value || localStorage.getItem('displayType') || 'greeting';
    const bounds = getDisplayScaleBounds(currentType);
    const currentScale = getDisplayScaleForType(currentType);

    refs.displayScaleSlider.min = String(bounds.min);
    refs.displayScaleSlider.max = String(bounds.max);
    refs.displayScaleSlider.value = String(currentScale);
    updateSliderProgress(refs.displayScaleSlider);
    applyDisplayScale(currentType, currentScale);
    options.setDisplayScale(currentScale);
  };

  if (refs.displayScaleSlider) {
    const slider = refs.displayScaleSlider;
    syncDisplayScaleSlider();

    slider.addEventListener('input', (event) => {
      const target = event.target as HTMLInputElement;
      updateSliderProgress(target);
      const val = parseInt(target.value, 10);
      document.documentElement.style.setProperty('--display-scale', `${val / 100}`);
    });

    slider.addEventListener('change', (event) => {
      const target = event.target as HTMLInputElement;
      const value = parseInt(target.value, 10);
      const currentType = refs.displayTypeSelect?.value || localStorage.getItem('displayType') || 'greeting';
      options.setDisplayScale(value);
      localStorage.setItem(`displayScale_${currentType}`, String(value));
      localStorage.setItem('displayScale', String(value));
    });
  }

  window.addEventListener('fluent-layout-change', () => {
    syncDisplayScaleSlider();
  });

  if (refs.greetingNameInput) {
    refs.greetingNameInput.value = localStorage.getItem('greetingName') || '';
  }

  if (refs.toggleHighlightName) {
    refs.toggleHighlightName.checked = localStorage.getItem('highlightName') === 'true';
  }

  const updateHighlightNameState = () => {
    if (!refs.greetingNameInput || !refs.toggleHighlightName) return;
    const name = refs.greetingNameInput.value.trim();
    const row = document.getElementById('highlightNameRow');
    if (!name) {
      refs.toggleHighlightName.checked = false;
      localStorage.setItem('highlightName', 'false');
      if (row) row.classList.add('is-hidden');
    } else {
      if (row) row.classList.remove('is-hidden');
    }
  };

  updateHighlightNameState();

  if (refs.dateFormatSelect) {
    refs.dateFormatSelect.value = localStorage.getItem('dateFormat') || 'weekday';
  }

  const updateCustomPatternVisibility = (val: string) => {
    if (refs.customTimeFormatGroup) {
      refs.customTimeFormatGroup.style.display = val === 'custom' ? 'flex' : 'none';
    }
  };

  if (refs.timeFormatSelect) {
    const savedTimeFormat = getTimeFormat();
    refs.timeFormatSelect.value = savedTimeFormat;
    updateCustomPatternVisibility(savedTimeFormat);
    const trigger = refs.timeFormatSelect.parentElement?.querySelector<HTMLElement>('.fluent-select-value');
    const selectedOpt = refs.timeFormatSelect.querySelector<HTMLOptionElement>(`option[value="${savedTimeFormat}"]`);
    if (trigger && selectedOpt) {
      trigger.textContent = selectedOpt.textContent;
    }
  }

  if (refs.timezoneInput) {
    try {
      const offsetMinutes = -new Date().getTimezoneOffset();
      const sign = offsetMinutes >= 0 ? '+' : '-';
      const abs = Math.abs(offsetMinutes);
      const hours = String(Math.floor(abs / 60)).padStart(2, '0');
      const minutes = String(abs % 60).padStart(2, '0');
      refs.timezoneInput.placeholder = `UTC${sign}${hours}:${minutes}`;
    } catch {
      refs.timezoneInput.placeholder = 'UTC+00:00';
    }
    const savedTz = localStorage.getItem('clockTimezone') || '';
    refs.timezoneInput.value = savedTz === 'auto' ? '' : savedTz;
  }

  if (refs.customTimeFormatInput) {
    refs.customTimeFormatInput.value = localStorage.getItem('customTimeFormat') || '';
  }

  if (refs.displayTypeSelect) {
    const savedPreset = localStorage.getItem('displayType') || 'greeting';
    refs.displayTypeSelect.value = savedPreset;

    const updateAdvancedUI = (preset: string) => {
      if (refs.subGreeting) refs.subGreeting.style.display = 'none';
      if (refs.subTime) refs.subTime.style.display = 'none';
      if (refs.subDate) refs.subDate.style.display = 'none';
      if (subHitokoto) subHitokoto.style.display = preset === 'hitokoto' ? 'flex' : 'none';

      const hasAdvanced = ['greeting', 'time', 'date', 'timedate', 'hitokoto'].includes(preset);
      if (refs.displayAdvancedSetting) {
        refs.displayAdvancedSetting.style.display = hasAdvanced ? 'flex' : 'none';
      }

      if (hasAdvanced && refs.displaySliderContainer && refs.displayToggleBtn) {
        if (!refs.displaySliderContainer.classList.contains('collapsed')) {
          refs.displaySliderContainer.classList.add('collapsed');
          refs.displayToggleBtn.classList.remove('expanded');
          refs.displaySliderContainer.style.maxHeight = '';
        }
      }

      if (preset === 'greeting' && refs.subGreeting) refs.subGreeting.style.display = 'flex';
      if (preset === 'time' && refs.subTime) refs.subTime.style.display = 'flex';
      if (preset === 'date' && refs.subDate) refs.subDate.style.display = 'flex';
      if (preset === 'timedate') {
        if (refs.subTime) refs.subTime.style.display = 'flex';
        if (refs.subDate) refs.subDate.style.display = 'flex';
      }
    };

    updateAdvancedUI(savedPreset);

    const applyPreset = (preset: string) => {
      localStorage.setItem('displayType', preset);

      if (refs.dateFormatSelect) refs.dateFormatSelect.value = localStorage.getItem('dateFormat') || 'weekday';
      if (refs.timeFormatSelect) {
        const savedTimeFormat = getTimeFormat();
        refs.timeFormatSelect.value = savedTimeFormat;
        updateCustomPatternVisibility(savedTimeFormat);
        const trigger = refs.timeFormatSelect.parentElement?.querySelector<HTMLElement>('.fluent-select-value');
        const selectedOpt = refs.timeFormatSelect.querySelector<HTMLOptionElement>(
          `option[value="${savedTimeFormat}"]`,
        );
        if (trigger && selectedOpt) {
          trigger.textContent = selectedOpt.textContent;
        }
      }
      if (refs.timezoneInput) {
        const savedTz = localStorage.getItem('clockTimezone') || '';
        refs.timezoneInput.value = savedTz === 'auto' ? '' : savedTz;
      }
      if (refs.customTimeFormatInput) {
        refs.customTimeFormatInput.value = localStorage.getItem('customTimeFormat') || '';
      }

      updateAdvancedUI(preset);
      syncDisplayScaleSlider(preset);

      if (refs.displayWrapper) {
        refs.displayWrapper.dataset.lastCache = '';
        options.initDisplayWidget(refs.displayWrapper);
      }
    };

    refs.displayTypeSelect.addEventListener('change', (event) => {
      const target = event.currentTarget as HTMLSelectElement;
      const previous = localStorage.getItem('displayType') || 'greeting';
      const preset = target.value;
      if (preset === previous) return;
      if (preset === 'hitokoto') {
        requestCurrentHitokotoPermission(() => applyPreset(preset), () => {
          target.value = previous;
          target.dispatchEvent(new Event('change', { bubbles: true }));
        });
      } else {
        applyPreset(preset);
      }
    });
  }

  if (refs.timeFormatSelect) {
    refs.timeFormatSelect.addEventListener('change', (e: Event) => {
      const target = getSelectTarget(e);
      if (!target) return;
      const format = target.value;
      localStorage.setItem('timeFormat', format);
      updateCustomPatternVisibility(format);
      if (refs.displayWrapper) options.initDisplayWidget(refs.displayWrapper);
    });
  }

  if (refs.dateFormatSelect) {
    refs.dateFormatSelect.addEventListener('change', (e: Event) => {
      const target = getSelectTarget(e);
      if (!target) return;
      localStorage.setItem('dateFormat', target.value);
      if (refs.displayWrapper) options.initDisplayWidget(refs.displayWrapper);
    });
  }

  if (refs.timezoneInput) {
    refs.timezoneInput.addEventListener('input', (e: Event) => {
      const target = getInputTarget(e);
      if (!target) return;
      const val = target.value.trim();
      localStorage.setItem('clockTimezone', val || 'auto');
      if (refs.displayWrapper) {
        refs.displayWrapper.dataset.lastCache = '';
        options.initDisplayWidget(refs.displayWrapper);
      }
    });
  }

  if (refs.customTimeFormatInput) {
    refs.customTimeFormatInput.addEventListener('input', (e: Event) => {
      const target = getInputTarget(e);
      if (!target) return;
      const val = target.value.trim();
      localStorage.setItem('customTimeFormat', val);
      if (refs.displayWrapper) {
        options.initDisplayWidget(refs.displayWrapper);
      }
    });
  }

  if (refs.greetingNameInput) {
    refs.greetingNameInput.addEventListener('input', (e: Event) => {
      const target = getInputTarget(e);
      if (!target) return;
      localStorage.setItem('greetingName', target.value);
      updateHighlightNameState();
      if (refs.displayWrapper) {
        refs.displayWrapper.dataset.lastCache = '';
        options.initDisplayWidget(refs.displayWrapper);
      }
    });
  }

  if (refs.toggleHighlightName) {
    refs.toggleHighlightName.addEventListener('change', (e: Event) => {
      const target = getInputTarget(e);
      if (!target) return;
      localStorage.setItem('highlightName', String(target.checked));
      if (refs.displayWrapper) {
        refs.displayWrapper.dataset.lastCache = '';
        options.initDisplayWidget(refs.displayWrapper);
      }
    });
  }

  if (refs.displayTypeSelect) {
    refs.displayTypeSelect.dispatchEvent(new Event('change'));
  }
  if (refs.dateFormatSelect) {
    refs.dateFormatSelect.dispatchEvent(new Event('change'));
  }
}

export function bindShortcutRadiusFeature(options: any): void {
  const toggleShortcuts = document.getElementById('toggleShortcuts') as HTMLInputElement | null;
  const rowsInputGroup = document.getElementById('rowsInputGroup');
  const shortcutsMoreSetting = document.getElementById('shortcutsMoreSetting');
  const shortcutsGrid = document.getElementById('shortcutsGrid');

  if (toggleShortcuts) {
    const isVisible = localStorage.getItem('shortcutsVisible') !== 'false';
    toggleShortcuts.checked = isVisible;

    if (shortcutsGrid) shortcutsGrid.style.display = isVisible ? 'grid' : 'none';
    import('@/core/ui/ui-components').then(({ setCollapsible }) => {
      setCollapsible(rowsInputGroup, isVisible, false);
      setCollapsible(shortcutsMoreSetting, isVisible, false);
    });

    toggleShortcuts.addEventListener('change', (event) => {
      const target = event.target as HTMLInputElement | null;
      if (!target) return;
      const checked = target.checked;
      localStorage.setItem('shortcutsVisible', String(checked));
      document.body.dataset.shortcutsActive = String(checked);
      window.dispatchEvent(new CustomEvent('fluent-layout-change'));

      if (shortcutsGrid) shortcutsGrid.style.display = checked ? 'grid' : 'none';
      import('@/core/ui/ui-components').then(({ setCollapsible }) => {
        setCollapsible(rowsInputGroup, checked, true);
        setCollapsible(shortcutsMoreSetting, checked, true);
      });

      if (!checked) {
        if (refs.shortcutsMoreContainer) {
          refs.shortcutsMoreContainer.classList.add('collapsed');
          refs.shortcutsMoreContainer.style.maxHeight = '';
        }
        if (refs.shortcutsMoreBtn) {
          refs.shortcutsMoreBtn.classList.remove('expanded');
        }
      }
    });
  }

  if (refs.shortcutRadiusSlider && refs.shortcutRadiusRow) {
    const currentRadius = options.getShortcutRadius();
    refs.shortcutRadiusSlider.value = currentRadius;

    const updateSliderUI = (value: string) => {
      let valNum = parseInt(value, 10);
      if (valNum >= -3 && valNum <= 3) valNum = 0;
      const min = parseInt(refs.shortcutRadiusSlider.min, 10);
      const max = parseInt(refs.shortcutRadiusSlider.max, 10);
      refs.shortcutRadiusSlider.style.setProperty('--slider-progress', `${(valNum - min) / (max - min)}`);
      const valEl = refs.shortcutRadiusSlider.parentElement?.querySelector('.fluent-slider-value');
      if (valEl) {
        valEl.textContent = String(valNum);
      }
    };

    updateSliderUI(currentRadius);

    const applyRadius = (valNum: number) => {
      const radiusValue =
        valNum === 0
          ? '0.7875rem'
          : valNum > 0
            ? `calc(0.7875rem + ((50% - 0.7875rem) * (${valNum} / 100)))`
            : `calc(0.7875rem - ((0.7875rem - 0.18rem) * (${-valNum} / 100)))`;
      const iconRadiusValue =
        valNum === 0
          ? '0.441rem'
          : valNum > 0
            ? `calc(0.441rem + ((50% - 0.441rem) * (${valNum} / 100)))`
            : `calc(0.441rem - ((0.441rem - 0.1rem) * (${-valNum} / 100)))`;
      document.documentElement.style.setProperty('--shortcut-radius', radiusValue);
      document.documentElement.style.setProperty('--shortcut-icon-radius', iconRadiusValue);
    };

    refs.shortcutRadiusSlider.addEventListener('input', (event) => {
      const target = event.target as HTMLInputElement;
      updateSliderUI(target.value);
      let finalVal = parseInt(target.value, 10);
      if (finalVal >= -3 && finalVal <= 3) finalVal = 0;
      applyRadius(finalVal);
    });

    refs.shortcutRadiusSlider.addEventListener('change', (event) => {
      const target = event.target as HTMLInputElement;
      let finalVal = parseInt(target.value, 10);
      if (finalVal >= -3 && finalVal <= 3) finalVal = 0;
      options.setShortcutRadius(String(finalVal));
      localStorage.setItem('shortcutRadius', String(finalVal));
      applyRadius(finalVal);
    });
  }

  if (refs.toggleHideShortcutNames) {
    refs.toggleHideShortcutNames.checked = options.getHideShortcutNames();
    refs.toggleHideShortcutNames.addEventListener('change', (event) => {
      const target = event.target as HTMLInputElement | null;
      if (!target) return;
      const isEnabled = target.checked;
      options.setHideShortcutNames(isEnabled);
      localStorage.setItem('hideShortcutNames', String(isEnabled));
      document.getElementById('shortcutsGrid')?.setAttribute('data-hide-names', String(isEnabled));
    });
  }

  if (refs.importBookmarksBtn) {
    const parentContainer = refs.importBookmarksBtn.parentElement;
    if (parentContainer && !parentContainer.classList.contains('bookmarks-actions-group')) {
      const group = document.createElement('div');
      group.className = 'bookmarks-actions-group';
      parentContainer.insertBefore(group, refs.importBookmarksBtn);
      group.appendChild(refs.importBookmarksBtn);
    }

    const actionsGroup = refs.importBookmarksBtn.parentElement;
    let undoBookmarksBtn = document.getElementById('undoBookmarksBtn') as HTMLButtonElement | null;
    if (!undoBookmarksBtn && actionsGroup) {
      undoBookmarksBtn = document.createElement('button');
      undoBookmarksBtn.type = 'button';
      undoBookmarksBtn.id = 'undoBookmarksBtn';
      undoBookmarksBtn.className = 'undo-bookmarks-btn';
      undoBookmarksBtn.title = (window as any).getTranslation?.('btnUndo') || 'Undo';
      undoBookmarksBtn.innerHTML = `<svg width="24" height="24" fill="none" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg"><path d="M4.75 2a.75.75 0 0 1 .743.648l.007.102v5.69l4.574-4.56a6.41 6.41 0 0 1 8.879-.179l.186.18a6.41 6.41 0 0 1 0 9.063l-8.846 8.84a.75.75 0 0 1-1.06-1.062l8.845-8.838a4.91 4.91 0 0 0-6.766-7.112l-.178.17L6.562 9.5h5.688a.75.75 0 0 1 .743.648l.007.102a.75.75 0 0 1-.648.743L12.25 11h-7.5a.75.75 0 0 1-.743-.648L4 10.25v-7.5A.75.75 0 0 1 4.75 2" fill="currentColor"/></svg>`;
      actionsGroup.insertBefore(undoBookmarksBtn, refs.importBookmarksBtn);
    }

    const updateUndoBookmarksVisibility = () => {
      const isImported = localStorage.getItem('bookmarksImported') === 'true';
      if (undoBookmarksBtn) {
        undoBookmarksBtn.style.display = isImported ? 'inline-flex' : 'none';
      }
    };

    updateUndoBookmarksVisibility();

    if (undoBookmarksBtn) {
      undoBookmarksBtn.addEventListener('click', () => {
        const defaultShortcuts = [
          {
            name: 'Wikipedia',
            url: 'https://wikipedia.com',
            customIcon: 'https://upload.wikimedia.org/wikipedia/en/8/80/Wikipedia-logo-v2.svg',
          },
          { name: 'YouTube', url: 'https://youtube.com', customIcon: null },
          {
            name: 'Github',
            url: 'https://github.com/snw-mint/fluent-new-tab',
            customIcon: 'https://upload.wikimedia.org/wikipedia/commons/9/91/Octicons-mark-github.svg',
          },
          { name: 'BMC', url: 'https://buymeacoffee.com/snw.mint' },
          {
            name: 'Help',
            url: 'https://snw-mint.github.io/fluent-new-tab/help',
            customIcon: 'https://github.com/snw-mint/fluent-new-tab/blob/leading/android-chrome-512x512.png?raw=true',
            type: 'link',
          },
          { name: 'Spotify', url: 'https://spotify.com', customIcon: null },
          {
            name: 'MD3: New Tab',
            url: 'https://snw-mint.github.io/md3-new-tab/',
            customIcon: 'https://snw-mint.github.io/md3-new-tab/assets/md3-logo.svg',
          },
        ];
        localStorage.removeItem('bookmarksImported');
        localStorage.setItem('shortcuts', JSON.stringify(defaultShortcuts));
        localStorage.setItem('shortcutsRows', '1');
        window.location.reload();
      });
    }

    refs.importBookmarksBtn.addEventListener('click', async () => {
      const { requestApiPermission } = await import('@/core/shared/permissions');
      const granted = await requestApiPermission(['bookmarks']);
      if (!granted) return;

      const runImport = () => {
        const chromeApi = (window as any).chrome;
        chromeApi.bookmarks.getTree((nodes: any[]) => {
          const result: any[] = [];
          function processNode(node: any, currentList: any[], depth: number) {
            if (node.url) {
              currentList.push({
                id: 'bm_' + node.id + '_' + Date.now(),
                name: node.title ? node.title.substring(0, 40) : 'Bookmark',
                url: node.url,
              });
            } else if (node.children) {
              if (depth <= 1) {
                for (const child of node.children) processNode(child, currentList, depth + 1);
              } else {
                if (depth > 2) {
                  for (const child of node.children) processNode(child, currentList, depth + 1);
                } else {
                  const folder = {
                    id: 'folder_' + node.id + '_' + Date.now(),
                    type: 'folder',
                    name: node.title ? node.title.substring(0, 40) : 'Folder',
                    children: [] as any[],
                  };
                  for (const child of node.children) processNode(child, folder.children, depth + 1);
                  if (folder.children.length > 40) folder.children = folder.children.slice(0, 40);
                  if (folder.children.length > 0) currentList.push(folder);
                }
              }
            }
          }

          for (const node of nodes) processNode(node, result, 0);

          let finalResult = result;
          if (result.length > 40) {
            const mainItems = result.slice(0, 39);
            const overflowItems = result.slice(39);
            const othersFolder = {
              id: 'folder_others_' + Date.now(),
              type: 'folder',
              name: 'Others',
              children: [] as any[],
            };
            for (const item of overflowItems) {
              if (item.type !== 'folder') othersFolder.children.push(item);
              else if (item.children)
                othersFolder.children.push(...item.children.filter((c: any) => c.type !== 'folder'));
            }
            if (othersFolder.children.length > 40) othersFolder.children = othersFolder.children.slice(0, 40);
            if (othersFolder.children.length > 0) mainItems.push(othersFolder);
            finalResult = mainItems;
          }

          let rows = 1;
          if (finalResult.length > 30) rows = 4;
          else if (finalResult.length > 20) rows = 3;
          else if (finalResult.length > 10) rows = 2;

          localStorage.setItem('shortcuts', JSON.stringify(finalResult));
          localStorage.setItem('shortcutsRows', String(rows));
          localStorage.setItem('bookmarksImported', 'true');
          window.location.reload();
        });
      };

      const existingStr = localStorage.getItem('shortcuts');
      const existing = existingStr ? JSON.parse(existingStr) : [];
      if (existing.length > 0) {
        import('@/core/ui/ui-components').then(({ warningModal }) => {
          warningModal.show({
            title: (window as any).getTranslation?.('importBookmarksWarningTitle') || 'Import Bookmarks?',
            message:
              (window as any).getTranslation?.('importBookmarksWarningDesc') ||
              'Importing bookmarks will erase your current shortcuts. Do you want to continue?',
            confirmText: (window as any).getTranslation?.('importOption') || 'Import',
            cancelText: (window as any).getTranslation?.('btnCancel') || 'Cancel',
            confirmVariant: 'danger',
            onConfirm: () => runImport(),
            onCancel: () => {},
          }, refs.importBookmarksBtn);
        });
      } else {
        runImport();
      }
    });
  }

  if (refs.shortcutsMoreBtn && refs.shortcutsMoreContainer) {
    refs.shortcutsMoreBtn.addEventListener('click', () => {
      const isCollapsed = refs.shortcutsMoreContainer.classList.contains('collapsed');
      if (isCollapsed) {
        resetSettingsAccordions(refs.shortcutsMoreContainer);
        refs.shortcutsMoreContainer.classList.remove('collapsed');
        refs.shortcutsMoreBtn.classList.add('expanded');
        refs.shortcutsMoreContainer.style.maxHeight = '500px';
      } else {
        refs.shortcutsMoreContainer.classList.add('collapsed');
        refs.shortcutsMoreBtn.classList.remove('expanded');
        refs.shortcutsMoreContainer.style.maxHeight = '';
      }
    });
  }

  if (refs.rowsSelect) {
    refs.rowsSelect.value = localStorage.getItem('shortcutsRows') || '2';
    refs.rowsSelect.dispatchEvent(new Event('change', { bubbles: true }));
    refs.rowsSelect.addEventListener('change', (event) => {
      const target = event.target as HTMLSelectElement | null;
      if (!target) return;
      localStorage.setItem('shortcutsRows', target.value);
      if (options.setAllowedRows) {
        options.setAllowedRows(parseInt(target.value, 10));
      }
      if (options.triggerRender) options.triggerRender();
    });
  }
}

export function bindLauncherFeature(options: any): void {
  const toggleLauncher = document.getElementById('toggleLauncher') as HTMLInputElement | null;
  const launcherSelectGroup = document.getElementById('launcherSelectGroup');

  if (toggleLauncher) {
    const isEnabled = options.getLauncherEnabled();
    toggleLauncher.checked = isEnabled;

    import('@/core/ui/ui-components').then(({ setCollapsible }) => {
      setCollapsible(launcherSelectGroup, isEnabled, false);
    });

    toggleLauncher.addEventListener('change', (event) => {
      const target = event.target as HTMLInputElement | null;
      if (!target) return;
      const checked = target.checked;

      options.setLauncherEnabled(checked);
      localStorage.setItem('launcherEnabled', String(checked));

      import('@/core/ui/ui-components').then(({ setCollapsible }) => {
        setCollapsible(launcherSelectGroup, checked, true);
      });
      options.updateLauncherVisibility(checked);

      if (checked) {
        options.renderLauncher(options.getCurrentProvider());
      } else {
        const lms = document.getElementById('launcherMoreSetting');
        if (lms) {
          import('@/core/ui/ui-components').then(({ setCollapsible }) => {
            setCollapsible(lms, false, true);
          });
        }
      }
    });
  }

  if (refs.launcherProvider) {
    refs.launcherProvider.value = options.getCurrentProvider();
    refs.launcherProvider.addEventListener('change', (event) => {
      const target = event.target as HTMLSelectElement | null;
      if (!target) return;
      const provider = target.value;
      options.setCurrentProvider(provider);
      localStorage.setItem('launcherProvider', provider);
      options.renderLauncher(provider);
    });

    if (options.getLauncherEnabled() && refs.appLauncherBtn) {
      let isLauncherLoaded = false;
      const loadLauncher = () => {
        if (isLauncherLoaded) return;
        isLauncherLoaded = true;
        options.renderLauncher(options.getCurrentProvider());
      };
      refs.appLauncherBtn.addEventListener('pointerover', loadLauncher, {
        once: true,
      });
      refs.appLauncherBtn.addEventListener('click', loadLauncher, {
        once: true,
      });
    }
  }
}

export function bindReduceEffectsFeature(): void {
  const toggleReduceEffects = document.getElementById('toggleAccessibility') as HTMLInputElement | null;
  const accessibilityOptions = document.getElementById('accessibilityOptions');
  const toggleDisableAnimations = document.getElementById('toggleDisableAnimations') as HTMLInputElement | null;

  const applyAnimationsDisabled = (disabled: boolean) => {
    if (disabled) {
      document.documentElement.classList.add('animations-disabled');
    } else {
      document.documentElement.classList.remove('animations-disabled');
    }
  };

  if (toggleReduceEffects) {
    const isReduced = localStorage.getItem('reducedEffectsEnabled') === 'true';
    toggleReduceEffects.checked = isReduced;

    if (isReduced) document.documentElement.setAttribute('data-reduce-effects', 'true');
    else document.documentElement.removeAttribute('data-reduce-effects');

    import('@/core/ui/ui-components').then(({ setCollapsible }) => {
      setCollapsible(accessibilityOptions, isReduced, false);
    });
    if (toggleDisableAnimations) {
      const animsDisabled = localStorage.getItem('animationsDisabled') === 'true';
      toggleDisableAnimations.checked = animsDisabled;
      toggleDisableAnimations.disabled = !isReduced;
      applyAnimationsDisabled(isReduced && animsDisabled);
    }

    toggleReduceEffects.addEventListener('change', (event) => {
      const target = event.target as HTMLInputElement | null;
      if (!target) return;
      const value = target.checked;

      localStorage.setItem('reducedEffectsEnabled', String(value));

      if (value) {
        document.documentElement.setAttribute('data-reduce-effects', 'true');
      } else {
        document.documentElement.removeAttribute('data-reduce-effects');
        if (toggleDisableAnimations) {
          toggleDisableAnimations.checked = false;
          localStorage.setItem('animationsDisabled', 'false');
          applyAnimationsDisabled(false);
        }
        if (refs.mainUiScaleSlider && refs.mainUiScaleSlider.value !== '1') {
          refs.mainUiScaleSlider.value = '1';
          refs.mainUiScaleSlider.dispatchEvent(new Event('input'));
          refs.mainUiScaleSlider.dispatchEvent(new Event('change'));
        }
      }

      import('@/core/ui/ui-components').then(({ setCollapsible }) => {
        setCollapsible(accessibilityOptions, value, true);
      });
      if (toggleDisableAnimations) toggleDisableAnimations.disabled = !value;
    });
  }

  if (toggleDisableAnimations) {
    toggleDisableAnimations.addEventListener('change', (event) => {
      const target = event.target as HTMLInputElement | null;
      if (!target) return;
      const disabled = target.checked;
      localStorage.setItem('animationsDisabled', String(disabled));
      applyAnimationsDisabled(disabled);
    });
  }
}

export function bindMainUiScaleFeature(options: any): void {
  if (refs.mainUiScaleSlider) {
    const slider = refs.mainUiScaleSlider;
    slider.value = String(options.getMainUiScale());

    const updateSliderProgress = (sliderInput: HTMLInputElement) => {
      const min = parseFloat(sliderInput.min);
      const max = parseFloat(sliderInput.max);
      const val = parseFloat(sliderInput.value);
      sliderInput.style.setProperty('--slider-progress', `${(val - min) / (max - min)}`);
      const valEl = sliderInput.parentElement?.querySelector('.fluent-slider-value');
      if (valEl) {
        valEl.textContent = sliderInput.value;
      }
    };

    updateSliderProgress(slider);
    slider.addEventListener('input', (event) => {
      const target = event.target as HTMLInputElement;
      updateSliderProgress(target);
      document.documentElement.style.setProperty('--main-ui-scale', target.value);
      if (!localStorage.getItem('displayScale')) {
        document.documentElement.style.setProperty('--display-scale', String(parseFloat(target.value) * 0.85));
      }
    });

    slider.addEventListener('change', (event) => {
      const target = event.target as HTMLInputElement;
      const value = parseFloat(target.value);
      options.setMainUiScale(value);
      localStorage.setItem('mainUiScale', String(value));
    });
  }
}

export function bindWallpaperFeature(options: any, getWallpaperEngine: () => Promise<any>): void {
  const autoColorBtn = document.querySelector('.color-preset-btn.auto-preset') as HTMLButtonElement | null;
  if (autoColorBtn) autoColorBtn.disabled = !options.getWallpaperEnabled();

  if (refs.toggleWallpaper) {
    const isWallpaperEnabled = localStorage.getItem('wallpaperEnabled') === 'true';
    refs.toggleWallpaper.checked = isWallpaperEnabled;
    options.updateWallpaperUIState(isWallpaperEnabled, false);

    refs.toggleWallpaper.addEventListener('change', async (event) => {
      const target = event.target as HTMLInputElement | null;
      if (!target) return;
      const isEnabled = target.checked;
      options.setWallpaperEnabled(isEnabled);
      localStorage.setItem('wallpaperEnabled', String(isEnabled));
      options.updateWallpaperUIState(isEnabled, true);

      if (autoColorBtn) {
        autoColorBtn.disabled = !isEnabled;
        if (!isEnabled && autoColorBtn.classList.contains('selected')) {
          (document.querySelector('.color-preset-btn[data-color="#0078d4"]') as HTMLButtonElement | null)?.click();
        }
      }
      const engine = await getWallpaperEngine();
      await engine.render({
        enabled: isEnabled,
        source: localStorage.getItem('wallpaperSource') || 'local',
        type: localStorage.getItem('wallpaperType') || 'upload',
        overlay: parseFloat(localStorage.getItem('wallpaperOverlay') || '0.2'),
      });
    });
  }

  if (refs.wallpaperSourceSelect) {
    const savedType = localStorage.getItem('wallpaperType') || 'upload';
    refs.wallpaperSourceSelect.value = savedType;

    const triggerValue = refs.wallpaperSourceContainer?.querySelector('.fluent-select-value');
    const selectedOption = refs.wallpaperSourceSelect.querySelector(`option[value="${savedType}"]`);
    if (triggerValue && selectedOption) {
      triggerValue.textContent = selectedOption.textContent;
      const i18nKey = selectedOption.getAttribute('data-i18n');
      if (i18nKey) {
        triggerValue.setAttribute('data-i18n', i18nKey);
      } else {
        triggerValue.removeAttribute('data-i18n');
      }
    }

    const uploadContainer = document.getElementById('uploadWallpaperContainer');
    if (uploadContainer) {
      const wallpaperActive = localStorage.getItem('wallpaperEnabled') === 'true';
      uploadContainer.style.display = wallpaperActive && savedType === 'upload' ? 'flex' : 'none';
    }

    refs.wallpaperSourceSelect.addEventListener('change', async (event) => {
      const target = event.target as HTMLSelectElement | null;
      if (!target) return;
      const type = target.value as WallpaperType;
      const source: WallpaperSource = type === 'upload' ? 'local' : 'api';

      options.setWallpaperSource(source);
      options.setWallpaperType(type);
      options.saveWallpaperConfig();
      localStorage.setItem('wallpaperSource', source);
      localStorage.setItem('wallpaperType', type);

      if (uploadContainer) uploadContainer.style.display = type === 'upload' ? 'flex' : 'none';
      const overlay = parseFloat(localStorage.getItem('wallpaperOverlay') || '0.2');

      if (source === 'api') {
        const apiName =
          type === 'bing'
            ? 'Bing Wallpaper'
            : type === 'unsplash'
              ? 'Unsplash API'
              : type === 'pexels'
                ? 'Pexels API'
                : 'Wikimedia';
        import('@/core/ui/ui-components').then(({ requestFeaturePermissionUI }) => {
          requestFeaturePermissionUI(
            type as any,
            apiName,
            async () => {
              const engine = await getWallpaperEngine();
              await engine.render({
                enabled: options.getWallpaperEnabled(),
                source,
                type,
                overlay,
              });
            },
            () => {
              target.value = 'upload';
              options.setWallpaperSource('local');
              options.setWallpaperType('upload');
              options.saveWallpaperConfig();
              localStorage.setItem('wallpaperSource', 'local');
              localStorage.setItem('wallpaperType', 'upload');
              if (uploadContainer) uploadContainer.style.display = 'flex';
            },
          );
        });
      } else {
        const engine = await getWallpaperEngine();
        await engine.render({
          enabled: options.getWallpaperEnabled(),
          source,
          type,
          overlay,
        });
      }
    });
  }

  if (refs.uploadWallpaperBtn) {
    refs.uploadWallpaperBtn.addEventListener('click', async (e) => {
      e.preventDefault();
      e.stopPropagation();
      const { openWallpaperEditModal } = await import('@/core/ui/wallpaper-modal');
      openWallpaperEditModal();
    });
  }

  if (refs.overlayToggleBtn && refs.overlaySliderContainer) {
    refs.overlayToggleBtn.addEventListener('click', () => {
      const isCollapsed = refs.overlaySliderContainer.classList.contains('collapsed');
      if (isCollapsed) {
        resetSettingsAccordions(refs.overlaySliderContainer);
        refs.overlaySliderContainer.classList.remove('collapsed');
        refs.overlayToggleBtn.classList.add('expanded');
        refs.overlaySliderContainer.style.maxHeight = '500px';
      } else {
        refs.overlaySliderContainer.classList.add('collapsed');
        refs.overlayToggleBtn.classList.remove('expanded');
        refs.overlaySliderContainer.style.maxHeight = '';
      }
    });
  }

  if (refs.overlaySlider) {
    let savedOverlay = localStorage.getItem('wallpaperOverlay') || '10';
    if (parseFloat(savedOverlay) < 1 && parseFloat(savedOverlay) > 0) {
      savedOverlay = String(Math.round(parseFloat(savedOverlay) * 100));
      localStorage.setItem('wallpaperOverlay', savedOverlay);
    }
    refs.overlaySlider.value = savedOverlay;

    const updateSliderProg = (slider: HTMLInputElement) => {
      const min = parseFloat(slider.min) || 0;
      const max = parseFloat(slider.max) || 100;
      const val = parseFloat(slider.value) || 0;
      slider.style.setProperty('--slider-progress', String((val - min) / (max - min)));
      const valEl = slider.parentElement?.querySelector('.fluent-slider-value');
      if (valEl) {
        valEl.textContent = slider.value;
      }
    };

    updateSliderProg(refs.overlaySlider);

    refs.overlaySlider.addEventListener('input', (event) => {
      const target = event.target as HTMLInputElement | null;
      if (!target) return;

      updateSliderProg(target);
      getWallpaperEngine().then((engine) => {
        engine.updateOverlay(parseFloat(target.value), options.getWallpaperEnabled());
      });
    });

    refs.overlaySlider.addEventListener('change', (event) => {
      const target = event.target as HTMLInputElement | null;
      if (!target) return;

      const val = parseFloat(target.value);
      getWallpaperEngine().then((engine) => {
        engine.updateOverlay(val, options.getWallpaperEnabled());
      });
      localStorage.setItem('wallpaperOverlay', String(val));
    });
  }

  if (refs.wallpaperBlurSlider) {
    const savedBlur = localStorage.getItem('wallpaperBlur') || '0';
    refs.wallpaperBlurSlider.value = savedBlur;

    const updateSliderProg = (slider: HTMLInputElement) => {
      const min = parseFloat(slider.min) || 0;
      const max = parseFloat(slider.max) || 40;
      const val = parseFloat(slider.value) || 0;
      slider.style.setProperty('--slider-progress', String((val - min) / (max - min)));
      const valEl = slider.parentElement?.querySelector('.fluent-slider-value');
      if (valEl) {
        valEl.textContent = slider.value;
      }
    };

    updateSliderProg(refs.wallpaperBlurSlider);

    let blurRaf = 0;
    refs.wallpaperBlurSlider.addEventListener('input', (event) => {
      const target = event.target as HTMLInputElement | null;
      if (!target) return;
      updateSliderProg(target);
      const val = parseFloat(target.value) || 0;
      if (blurRaf) cancelAnimationFrame(blurRaf);
      blurRaf = requestAnimationFrame(() => {
        getWallpaperEngine().then((engine) => {
          engine.updateBlur(val);
        });
      });
    });

    refs.wallpaperBlurSlider.addEventListener('change', (event) => {
      const target = event.target as HTMLInputElement | null;
      if (!target) return;
      if (blurRaf) cancelAnimationFrame(blurRaf);
      const val = parseFloat(target.value) || 0;
      getWallpaperEngine().then((engine) => {
        engine.updateBlur(val);
      });
      localStorage.setItem('wallpaperBlur', String(val));
      if (options.setWallpaperBlur) {
        options.setWallpaperBlur(String(val));
      }
    });

    refs.wallpaperBlurSlider.addEventListener('dblclick', () => {
      refs.wallpaperBlurSlider.value = '0';
      updateSliderProg(refs.wallpaperBlurSlider);
      if (blurRaf) cancelAnimationFrame(blurRaf);
      getWallpaperEngine().then((engine) => {
        engine.updateBlur(0);
      });
      localStorage.setItem('wallpaperBlur', '0');
      if (options.setWallpaperBlur) {
        options.setWallpaperBlur('0');
      }
    });
  }
}

export function resetSettingsAccordions(exceptContainer: Element | null = null): void {
  const accordions = [
    { container: refs.displaySliderContainer, btn: refs.displayToggleBtn },
    { container: refs.shortcutsMoreContainer, btn: refs.shortcutsMoreBtn },
    { container: refs.overlaySliderContainer, btn: refs.overlayToggleBtn },
    { container: refs.accentMoreContainer, btn: refs.accentMoreBtn },
    { container: refs.searchMoreContainer, btn: refs.searchMoreBtn },
    { container: refs.weatherMoreContainer, btn: refs.weatherMoreBtn },
  ];

  accordions.forEach((acc) => {
    if (acc.container && acc.container !== exceptContainer) {
      acc.container.classList.add('collapsed');
      acc.container.style.maxHeight = '';
    }
    if (acc.btn && acc.container !== exceptContainer) acc.btn.classList.remove('expanded');
  });
}

export function closePopups(except: Element | null = null): void {
  if (refs.configPopup && refs.configPopup !== except) {
    refs.configPopup.classList.remove('active');
    resetSettingsAccordions();
  }
  if (refs.launcherPopup && refs.launcherPopup !== except) {
    refs.launcherPopup.classList.remove('active');
    if (refs.appLauncherBtn) refs.appLauncherBtn.classList.remove('active');
  }
  for (const menu of Array.from(activeShortcutDropdowns)) {
    if (menu !== except) {
      menu.classList.remove('active');
      activeShortcutDropdowns.delete(menu);
    }
  }
  if (refs.dropdown && refs.dropdown !== except) refs.dropdown.classList.remove('active');

  const activeSelectTrigger = (window as any).activeSelectTrigger;
  if (activeSelectTrigger && activeSelectTrigger !== except) {
    const selectPopup = document.getElementById('fluent-select-popup');
    if (selectPopup && selectPopup !== except) {
      selectPopup.classList.remove('active');
      activeSelectTrigger.classList.remove('popup-open');
      (window as any).activeSelectTrigger = null;
    }
  }
}

export function initGlobalUiSystem(): void {
  if (refs.configBtn && refs.configPopup) {
    refs.configBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      closePopups(refs.configPopup);
      refs.configPopup.classList.toggle('active');
      refs.configBtn?.classList.toggle('active');

      if (!(window as any).customSelectSystemInitialized) {
        (window as any).customSelectSystemInitialized = true;
        import('@/core/ui/fluent-select').then((m) => {
          m.initCustomSelectSystem();
        });
      }

      if (!refs.configPopup.classList.contains('active')) resetSettingsAccordions();
    });

    document.addEventListener('click', (e) => {
      const targetNode = e.target as Node | null;
      if (targetNode && refs.configPopup.classList.contains('active')) {
        if (!refs.configPopup.contains(targetNode) && !refs.configBtn.contains(targetNode)) {
          refs.configPopup.classList.remove('active');
          resetSettingsAccordions();
        }
      }
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && refs.configPopup.classList.contains('active')) {
        refs.configPopup.classList.remove('active');
        resetSettingsAccordions();
      }
    });
  }

  if (refs.appLauncherBtn && refs.launcherPopup) {
    refs.appLauncherBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      closePopups(refs.launcherPopup);
      refs.launcherPopup.classList.toggle('active');
      refs.appLauncherBtn?.classList.toggle('active');
    });

    document.addEventListener('click', (e) => {
      const targetNode = e.target as Node | null;
      if (targetNode && refs.launcherPopup.classList.contains('active')) {
        if (!refs.launcherPopup.contains(targetNode) && !refs.appLauncherBtn.contains(targetNode)) {
          refs.launcherPopup.classList.remove('active');
          refs.appLauncherBtn.classList.remove('active');
        }
      }
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && refs.launcherPopup.classList.contains('active')) {
        refs.launcherPopup.classList.remove('active');
        refs.appLauncherBtn.classList.remove('active');
      }
    });
  }

  if (refs.exportBtn) {
    refs.exportBtn.addEventListener(
      'click',
      (e) => {
        import('@/core/lazy/backup').then((m) => {
          m.initBackupSystem();
          refs.exportBtn?.click();
        });
      },
      { once: true },
    );
  }

  if (refs.importBtn) {
    refs.importBtn.addEventListener(
      'click',
      (e) => {
        import('@/core/lazy/backup').then((m) => {
          m.initBackupSystem();
          refs.importBtn?.click();
        });
      },
      { once: true },
    );
  }
}
