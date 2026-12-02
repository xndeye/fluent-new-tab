/*
 * Fluent New Tab
 * Copyright (c) 2026 SnowMint
 * Licensed under the GNU General Public License v3.0 (GPL-3.0)
 * You should have received a copy of the GNU General Public License along with this program.
 * If not, see <https://www.gnu.org/licenses/>.
 */

import { checkPermission } from '@/core/shared/permissions';
import type {
  CityData,
  WeatherAlert,
  WeatherApiResponse,
  WeatherRequestOptions,
  WeatherSnapshot,
  WeatherUnit,
} from '@/core/shared/types';

const API_KEY = '1hYoJsIRvPEnSkk0hlnJF2092mHqiz7xFenIFKa9uc';
export const WEATHER_CITY_KEY = 'fluent_city_data';
export const WEATHER_INFER_LOCATION_KEY = 'weatherInferLocation';
export const WEATHER_REFRESH_INTERVAL = 30 * 60 * 1000;

type Coordinates = Pick<CityData, 'lat' | 'lon'>;

const WEATHER_PATHS: Record<string, string> = {
  cs_CZ: 'cs-cz/pocasi/predpoved',
  da_DK: 'da-dk/vejr/vejrudsigt',
  de_DE: 'de-de/wetter/vorhersage',
  el_GR: 'el-gr/weather/forecast',
  en_US: 'en-us/weather/forecast',
  es_ES: 'es-es/eltiempo/prevision',
  fi_FI: 'fi-fi/saa/ennuste',
  fil_PH: 'en-ph/weather/forecast',
  fr_FR: 'fr-fr/meteo/previsions',
  hu_HU: 'hu-hu/idojaras/elorejelzes',
  id_ID: 'id-id/cuaca/prakiraan',
  it_IT: 'it-it/meteo/previsioni',
  ja_JP: 'ja-jp/weather/forecast',
  ko_KR: 'ko-kr/weather/forecast',
  nl_NL: 'nl-nl/weer/voorspelling',
  pl_PL: 'pl-pl/pogoda/prognoza',
  pt_BR: 'pt-br/clima/forecast',
  ro_RO: 'en-us/weather/forecast',
  ru_RU: 'ru-ru/weather/forecast',
  sv_SE: 'sv-se/vader/prognos',
  tr_TR: 'tr-tr/havadurumu/havadurumutahmini',
  uk_UA: 'uk-ua/weather/forecast',
  vi_VN: 'vi-vn/weather/forecast',
  zh_CN: 'zh-cn/weather/forecast',
  zh_TW: 'zh-tw/weather/forecast',
};

const ICONS: Record<string, string> = {
  d000: 'SunnyDayV3',
  d100: 'MostlySunnyDay',
  d200: 'D200PartlySunnyV2',
  d210: 'D210LightRainShowersV2',
  d211: 'D211LightRainSowShowersV2',
  d212: 'D212LightSnowShowersV2',
  d220: 'LightRainShowerDay',
  d221: 'D221RainSnowShowersV2',
  d222: 'SnowShowersDayV2',
  d240: 'D240TstormsV2',
  d300: 'MostlyCloudyDayV2',
  d310: 'D310LightRainShowersV2',
  d311: 'D311LightRainSnowShowersV2',
  d312: 'LightSnowShowersDay',
  d320: 'RainShowersDayV2',
  d321: 'D321RainSnowShowersV2',
  d322: 'SnowShowersDayV2',
  d340: 'D340TstormsV2',
  d400: 'CloudyV3',
  d410: 'LightRainV3',
  d411: 'RainSnowV2',
  d412: 'LightSnowV2',
  d420: 'HeavyDrizzle',
  d421: 'RainSnowV2',
  d422: 'Snow',
  d430: 'ModerateRainV2',
  d431: 'RainSnowV2',
  d432: 'HeavySnowV2',
  d440: 'Thunderstorm',
  d500: 'MostlyCloudyDayV2',
  d600: 'FogV2',
  d603: 'FreezingRainV2',
  d605: 'IcePelletsV2',
  d705: 'BlowingHailV2',
  d900: 'Haze',
  d905: 'BlowingHailV2',
  d907: 'Haze',
  n000: 'ClearNightV3',
  n100: 'MostlyClearNight',
  n200: 'PartlyCloudyNightV2',
  n210: 'N210LightRainShowersV2',
  n211: 'N211LightRainSnowShowersV2',
  n212: 'N212LightSnowShowersV2',
  n220: 'LightRainShowerNight',
  n221: 'N221RainSnowShowersV2',
  n222: 'N222SnowShowersV2',
  n240: 'N240TstormsV2',
  n300: 'MostlyCloudyNightV2',
  n310: 'N310LightRainShowersV2',
  n311: 'N311LightRainSnowShowersV2',
  n312: 'LightSnowShowersNight',
  n320: 'RainShowersNightV2',
  n321: 'N321RainSnowShowersV2',
  n322: 'N322SnowShowersV2',
  n340: 'N340TstormsV2',
  n400: 'CloudyV3',
  n410: 'LightRainV3',
  n411: 'RainSnowV2',
  n412: 'LightSnowV2',
  n420: 'HeavyDrizzle',
  n421: 'RainSnowShowersNightV2',
  n422: 'N422SnowV2',
  n430: 'ModerateRainV2',
  n431: 'RainSnowV2',
  n432: 'HeavySnowV2',
  n440: 'Thunderstorm',
  n500: 'PartlyCloudyNightV2',
  n600: 'FogV2',
  n603: 'FreezingRainV2',
  n605: 'BlowingHailV2',
  n705: 'BlowingHailV2',
  n900: 'Hazy-Night',
  n905: 'BlowingHailV2',
  n907: 'Hazy-Night',
};

const NUMBERED_ICONS: Record<number, string> = {
  1: 'd000',
  2: 'd100',
  3: 'd200',
  4: 'd300',
  5: 'd400',
  19: 'd410',
  20: 'd412',
  22: 'd430',
  28: 'n000',
  29: 'n100',
  30: 'n200',
  31: 'n300',
  32: 'n400',
  46: 'n410',
  47: 'n412',
  49: 'n430',
  50: 'n420',
};

function getMsnBaseUrl(route: WeatherRequestOptions['route']): string {
  return route === 'msn-cn' ? 'https://assets.msn.cn' : 'https://assets.msn.com';
}

export function getMsnWeatherOrigin(route: WeatherRequestOptions['route']): string {
  return `${getMsnBaseUrl(route)}/*`;
}

export function getMsnForecastUrl(language: string, unit: WeatherUnit): string {
  const path = WEATHER_PATHS[language] || WEATHER_PATHS.en_US;
  const degrees = unit.toLowerCase() === 'c' ? 'C' : 'F';
  return `https://www.msn.com/${path}/?weadegreetype=${degrees}&uxmode=ruby`;
}

export function getMsnWeatherIcon(
  symbol: string | undefined,
  icon: number | undefined,
  route: WeatherRequestOptions['route'],
): string {
  const code = symbol?.toLowerCase().slice(0, 4);
  const name = (code && ICONS[code]) || (icon !== undefined && ICONS[NUMBERED_ICONS[icon]]) || 'CloudyV3';
  return `${getMsnBaseUrl(route)}/weathermapdata/1/static/weather/Icons/taskbar_v10/Condition_Card/${name}.svg`;
}

export function getActiveMsnWeatherAlert(alerts: WeatherAlert[] | undefined, now: number): WeatherAlert | undefined {
  return alerts?.find(({ end }) => !end || Date.parse(end) > now);
}

export function getWeatherRoute(): WeatherRequestOptions['route'] {
  return localStorage.getItem('weatherRoute') === 'msn-cn' ? 'msn-cn' : 'msn';
}

export function isWeatherLocationInferred(): boolean {
  return localStorage.getItem(WEATHER_INFER_LOCATION_KEY) !== 'false';
}

export function getWeatherRequestOptions(): WeatherRequestOptions {
  return {
    route: getWeatherRoute(),
    locale: (localStorage.getItem('userLanguage') || 'en_US').replace('_', '-').toLowerCase(),
    unit: localStorage.getItem('weatherUnit') === 'f' ? 'f' : 'c',
  };
}

export function getWeatherRequestKey(city: CityData | null, options: WeatherRequestOptions): string {
  const location = city ? [city.lat, city.lon] : 'ip-location';
  return JSON.stringify([options.route, options.locale, options.unit, location]);
}

async function request(
  path: string,
  options: WeatherRequestOptions,
  params: Record<string, string>,
  cache: RequestCache,
): Promise<unknown> {
  const url = new URL(path, getMsnBaseUrl(options.route));
  url.search = new URLSearchParams({ apikey: API_KEY, ...params }).toString();
  const response = await fetch(url, { cache });
  if (!response.ok) throw new Error(`MSN Weather ${path}: HTTP ${response.status} ${response.statusText}`);
  return response.json();
}

export async function getMsnWeather(
  city: CityData | null,
  options: WeatherRequestOptions,
): Promise<WeatherSnapshot | 'location-unavailable'> {
  let location: CityData | null = city;
  if (!location) {
    const locations = await request('/service/v1/news/users/me/locations', options, { cm: options.locale }, 'no-store');
    const inferred = first(locations);
    location = parseCity(inferred?.city, parseCoordinates(inferred?.latitude, inferred?.longitude));
    if (!location) return 'location-unavailable';
  }

  const data = await request('/service/weather/overview', options, {
    lat: String(location.lat),
    lon: String(location.lon),
    locale: options.locale,
    region: options.locale.split('-')[1] || 'us',
    units: options.unit.toUpperCase(),
    days: '10',
    hours: '24',
    includenowcasting: 'true',
    includemapsmetadata: 'true',
    includestorm: 'true',
    includeLifeActivity: 'true',
    wrapodata: 'false',
  }, 'default');
  const response = first(record(data)?.responses);

  return { city: location, options, weather: parseWeather(first(response?.weather)) };
}

export async function searchMsnCities(query: string, options: WeatherRequestOptions): Promise<CityData[]> {
  const origin = getMsnWeatherOrigin(options.route);
  if (!(await checkPermission([origin]))) throw new Error(`MSN Weather city search requires permission for ${origin}`);

  const data = await request('/service/weather/locations/search', options, {
    query,
    locale: options.locale,
    count: '10',
  }, 'default');
  return parseCitySearch(data);
}

function record(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

function first(value: unknown): Record<string, unknown> | undefined {
  return Array.isArray(value) ? record(value[0]) : undefined;
}

function text(value: unknown): string | undefined {
  return typeof value === 'string' ? value.trim() || undefined : undefined;
}

function parseCoordinates(lat: unknown, lon: unknown): Coordinates | null {
  if (
    typeof lat !== 'number' || !(lat >= -90 && lat <= 90) ||
    typeof lon !== 'number' || !(lon >= -180 && lon <= 180)
  ) return null;
  return { lat, lon };
}

function parseCity(name: unknown, coordinates: Coordinates | null): CityData | null {
  return typeof name === 'string' && name.trim() && coordinates ? { name, ...coordinates } : null;
}

function parseCitySearch(data: unknown): CityData[] {
  const response = first(first(record(data)?.value)?.responses);
  if (!Array.isArray(response?.locations)) return [];
  return response.locations.flatMap((entry: unknown) => {
    const location = record(entry);
    const coordinates = record(location?.coordinates);
    const city = parseCity(location?.name, parseCoordinates(coordinates?.lat, coordinates?.lon));
    return city ? [city] : [];
  });
}

function parseWeather(weather: Record<string, unknown> | undefined): WeatherApiResponse {
  const current = record(weather?.current);
  if (typeof current?.temp !== 'number' || !Number.isFinite(current.temp)) {
    throw new TypeError('MSN Weather overview has no valid current temperature');
  }

  const alerts: unknown[] = Array.isArray(weather?.alerts) ? weather.alerts : [];
  return {
    current_weather: {
      temperature: current.temp,
      symbol: text(current.symbol),
      icon: typeof current.icon === 'number' ? current.icon : undefined,
      description: text(current.cap) || text(current.pvdrCap),
    },
    alerts: alerts.flatMap((entry): WeatherAlert[] => {
      const alert = record(entry);
      const title = text(alert?.title) || text(alert?.shortCap) || text(alert?.eventName);
      return title ? [{ title, end: text(alert?.end) }] : [];
    }),
  };
}
