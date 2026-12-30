const GEOCODING_ENDPOINT = 'https://geocoding-api.open-meteo.com/v1/search';
const FORECAST_ENDPOINT = 'https://api.open-meteo.com/v1/forecast';

export async function findWeatherLocation(query, { signal } = {}) {
  const clean = String(query || '').trim();
  if (clean.length < 2) throw new Error('请输入至少两个字的城市或地区名称。');
  const url = new URL(GEOCODING_ENDPOINT);
  url.search = new URLSearchParams({ name: clean, count: '8', language: 'zh', format: 'json' });
  const response = await fetch(url, { signal, headers: { Accept: 'application/json' } });
  if (!response.ok) throw new Error(`城市查询失败（${response.status}）。`);
  const payload = await response.json();
  return (payload.results || []).map(place => ({
    id: `${place.id || place.name}-${place.latitude}-${place.longitude}`,
    name: place.name,
    admin1: place.admin1 || '',
    country: place.country || '',
    latitude: place.latitude,
    longitude: place.longitude,
    timezone: place.timezone || 'auto'
  }));
}

export async function fetchCurrentWeather(location, { signal } = {}) {
  if (!location || !Number.isFinite(location.latitude) || !Number.isFinite(location.longitude)) {
    throw new Error('尚未选择有效的天气地点。');
  }
  const url = new URL(FORECAST_ENDPOINT);
  url.search = new URLSearchParams({
    latitude: String(location.latitude), longitude: String(location.longitude),
    current: 'temperature_2m,relative_humidity_2m,apparent_temperature,is_day,precipitation,weather_code,wind_speed_10m',
    daily: 'weather_code,temperature_2m_max,temperature_2m_min',
    forecast_days: '1', timezone: location.timezone || 'auto'
  });
  const response = await fetch(url, { signal, headers: { Accept: 'application/json' } });
  if (!response.ok) throw new Error(`天气获取失败（${response.status}）。`);
  const payload = await response.json();
  if (!payload.current) throw new Error('天气服务没有返回当前天气。');
  return {
    location: { name: location.name, admin1: location.admin1, country: location.country },
    fetchedAt: Date.now(), timezone: payload.timezone,
    current: payload.current,
    daily: payload.daily || null
  };
}

export function describeWeatherCode(code) {
  const n = Number(code);
  if (n === 0) return '晴';
  if ([1, 2].includes(n)) return '多云转晴';
  if (n === 3) return '阴';
  if ([45, 48].includes(n)) return '雾';
  if ([51, 53, 55, 56, 57].includes(n)) return '毛毛雨';
  if ([61, 63, 65, 66, 67, 80, 81, 82].includes(n)) return '下雨';
  if ([71, 73, 75, 77, 85, 86].includes(n)) return '下雪';
  if ([95, 96, 99].includes(n)) return '雷雨';
  return '天气信息暂缺';
}
