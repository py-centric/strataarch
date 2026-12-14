export type ThemeScheduleMode = 'auto' | 'dark' | 'light';
export type SunLocationSource = 'timezone' | 'geolocation' | 'manual';

export interface NightModeScheduleConfig {
  mode: ThemeScheduleMode;
  latitude: number;
  longitude: number;
  locationLabel: string;
  locationSource: SunLocationSource;
  useCustomTimes: boolean;
  customSunriseTime: string; // HH:MM 24h local
  customSunsetTime: string;  // HH:MM 24h local
}

export interface SunTimesResult {
  sunriseMs: number;
  sunsetMs: number;
  sunriseLabel: string;
  sunsetLabel: string;
  daylightMinutes: number;
  polarState: 'normal' | 'polar-day' | 'polar-night';
}

export interface ResolvedThemeSchedule {
  darkMode: boolean;
  phase: 'day' | 'night';
  mode: ThemeScheduleMode;
  sunriseMs: number;
  sunsetMs: number;
  sunriseLabel: string;
  sunsetLabel: string;
  nextTransitionKind: 'sunrise' | 'sunset';
  nextTransitionMs: number;
  nextTransitionLabel: string;
  countdownLabel: string;
  daylightDurationLabel: string;
  polarState: 'normal' | 'polar-day' | 'polar-night';
}

export interface CoordinateEstimate {
  latitude: number;
  longitude: number;
  label: string;
}

const KNOWN_TIMEZONE_COORDS: Record<string, CoordinateEstimate> = {
  'America/Los_Angeles': { latitude: 34.0522, longitude: -118.2437, label: 'Los Angeles (Pacific)' },
  'America/Vancouver': { latitude: 49.2827, longitude: -123.1207, label: 'Vancouver (Pacific)' },
  'America/Denver': { latitude: 39.7392, longitude: -104.9903, label: 'Denver (Mountain)' },
  'America/Chicago': { latitude: 41.8781, longitude: -87.6298, label: 'Chicago (Central)' },
  'America/New_York': { latitude: 40.7128, longitude: -74.006, label: 'New York (Eastern)' },
  'America/Toronto': { latitude: 43.6532, longitude: -79.3832, label: 'Toronto (Eastern)' },
  'America/Sao_Paulo': { latitude: -23.5505, longitude: -46.6333, label: 'São Paulo' },
  'Europe/London': { latitude: 51.5074, longitude: -0.1278, label: 'London (GMT/BST)' },
  'Europe/Dublin': { latitude: 53.3498, longitude: -6.2603, label: 'Dublin' },
  'Europe/Paris': { latitude: 48.8566, longitude: 2.3522, label: 'Paris (CET)' },
  'Europe/Berlin': { latitude: 52.52, longitude: 13.405, label: 'Berlin (CET)' },
  'Europe/Amsterdam': { latitude: 52.3676, longitude: 4.9041, label: 'Amsterdam (CET)' },
  'Europe/Zurich': { latitude: 47.3769, longitude: 8.5417, label: 'Zurich (CET)' },
  'Europe/Stockholm': { latitude: 59.3293, longitude: 18.0686, label: 'Stockholm (CET)' },
  'Africa/Johannesburg': { latitude: -26.2041, longitude: 28.0473, label: 'Johannesburg (SAST)' },
  'Africa/Cairo': { latitude: 30.0444, longitude: 31.2357, label: 'Cairo (EET)' },
  'Asia/Dubai': { latitude: 25.2048, longitude: 55.2708, label: 'Dubai (GST)' },
  'Asia/Kolkata': { latitude: 19.076, longitude: 72.8777, label: 'Mumbai (IST)' },
  'Asia/Singapore': { latitude: 1.3521, longitude: 103.8198, label: 'Singapore (SGT)' },
  'Asia/Shanghai': { latitude: 31.2304, longitude: 121.4737, label: 'Shanghai (CST)' },
  'Asia/Tokyo': { latitude: 35.6762, longitude: 139.6503, label: 'Tokyo (JST)' },
  'Asia/Seoul': { latitude: 37.5665, longitude: 126.978, label: 'Seoul (KST)' },
  'Australia/Sydney': { latitude: -33.8688, longitude: 151.2093, label: 'Sydney (AEST)' },
  'Pacific/Auckland': { latitude: -36.8485, longitude: 174.7633, label: 'Auckland (NZST)' },
  UTC: { latitude: 51.4769, longitude: 0.0, label: 'UTC (Greenwich)' },
  'Etc/UTC': { latitude: 51.4769, longitude: 0.0, label: 'UTC (Greenwich)' },
};

export const SOLAR_LOCATION_PRESETS: CoordinateEstimate[] = [
  { latitude: 37.7749, longitude: -122.4194, label: 'San Francisco' },
  { latitude: 40.7128, longitude: -74.006, label: 'New York' },
  { latitude: 51.5074, longitude: -0.1278, label: 'London' },
  { latitude: -26.2041, longitude: 28.0473, label: 'Johannesburg' },
  { latitude: 35.6762, longitude: 139.6503, label: 'Tokyo' },
  { latitude: -33.8688, longitude: 151.2093, label: 'Sydney' },
];

export function estimateCoordinatesFromTimezone(
  timeZone?: string,
  fallbackDate: Date = new Date(),
): CoordinateEstimate {
  const tz =
    timeZone ||
    (typeof Intl !== 'undefined'
      ? Intl.DateTimeFormat().resolvedOptions().timeZone
      : 'UTC') ||
    'UTC';

  const known = KNOWN_TIMEZONE_COORDS[tz];
  if (known) return { ...known };

  // Derive longitude from local UTC offset (~15 degrees per hour)
  const offsetHoursEast = -fallbackDate.getTimezoneOffset() / 60;
  const estimatedLon = Math.max(-180, Math.min(180, Number((offsetHoursEast * 15).toFixed(2))));
  const southernHint =
    tz.startsWith('Australia/') ||
    tz.startsWith('Pacific/Auckland') ||
    tz.startsWith('America/Argentina') ||
    tz.startsWith('Africa/Johannesburg');
  const estimatedLat = southernHint ? -30.0 : 37.5;
  const friendlyTz = tz.includes('/') ? tz.split('/').pop()!.replace(/_/g, ' ') : tz;

  return {
    latitude: estimatedLat,
    longitude: estimatedLon,
    label: `${friendlyTz} (Timezone Est.)`,
  };
}

export function createDefaultNightModeConfig(now: Date = new Date()): NightModeScheduleConfig {
  const est = estimateCoordinatesFromTimezone(undefined, now);
  return {
    mode: 'auto',
    latitude: est.latitude,
    longitude: est.longitude,
    locationLabel: est.label,
    locationSource: 'timezone',
    useCustomTimes: false,
    customSunriseTime: '06:30',
    customSunsetTime: '18:30',
  };
}

function degToRad(deg: number): number {
  return (deg * Math.PI) / 180;
}

function radToDeg(rad: number): number {
  return (rad * 180) / Math.PI;
}

function getCalendarParts(
  date: Date,
  timeZone?: string,
): { year: number; month: number; day: number } {
  if (timeZone) {
    try {
      const parts = new Intl.DateTimeFormat('en-CA', {
        timeZone,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }).formatToParts(date);
      const y = Number(parts.find((p) => p.type === 'year')?.value);
      const m = Number(parts.find((p) => p.type === 'month')?.value);
      const d = Number(parts.find((p) => p.type === 'day')?.value);
      if (Number.isFinite(y) && Number.isFinite(m) && Number.isFinite(d)) {
        return { year: y, month: m, day: d };
      }
    } catch {
      // Fall back to local calendar parts
    }
  }
  return {
    year: date.getFullYear(),
    month: date.getMonth() + 1,
    day: date.getDate(),
  };
}

export function formatLocalTimeShort(epochMs: number, timeZone?: string): string {
  try {
    return new Intl.DateTimeFormat(undefined, {
      ...(timeZone ? { timeZone } : {}),
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(new Date(epochMs));
  } catch {
    const d = new Date(epochMs);
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  }
}

export function formatDurationCompact(minutes: number): string {
  const safeMin = Math.max(0, Math.round(minutes));
  const hrs = Math.floor(safeMin / 60);
  const mins = safeMin % 60;
  if (hrs === 0) return `${mins}m`;
  if (mins === 0) return `${hrs}h`;
  return `${hrs}h ${mins}m`;
}

/**
 * Computes astronomical local sunrise and sunset timestamps using NOAA Solar Position equations
 * for standard civil sunrise/sunset zenith (90.833 deg accounting for atmospheric refraction).
 */
export function computeSunTimes(
  date: Date,
  latitude: number,
  longitude: number,
  timeZone?: string,
): SunTimesResult {
  const clampedLat = Math.max(-89.9, Math.min(89.9, Number.isFinite(latitude) ? latitude : 37.5));
  const clampedLon = Math.max(-180, Math.min(180, Number.isFinite(longitude) ? longitude : 0));

  const { year, month, day } = getCalendarParts(date, timeZone);
  const utcMidnightMs = Date.UTC(year, month - 1, day, 0, 0, 0);

  // Julian Day at 12:00 UTC on the calendar day
  const julianDay = utcMidnightMs / 86400000 + 2440587.5 + 0.5;
  const T = (julianDay - 2451545.0) / 36525.0;

  // Geometric mean longitude & anomaly of the Sun (degrees)
  const L0 = (280.46646 + T * (36000.76983 + 0.0003032 * T)) % 360;
  const M = 357.52911 + T * (35999.05029 - 0.0001537 * T);
  const e = 0.016708634 - T * (0.000042037 + 0.0000001267 * T);

  const mRad = degToRad(M);
  const eqCenter =
    Math.sin(mRad) * (1.914602 - T * (0.004817 + 0.000014 * T)) +
    Math.sin(2 * mRad) * (0.019993 - 0.000101 * T) +
    Math.sin(3 * mRad) * 0.000289;

  const sunTrueLong = L0 + eqCenter;
  const omega = 125.04 - 1934.136 * T;
  const sunApparentLong = sunTrueLong - 0.00569 - 0.00478 * Math.sin(degToRad(omega));

  // Mean & corrected obliquity of the ecliptic
  const meanObliq =
    23 + (26 + (21.448 - T * (46.815 + T * (0.00059 - T * 0.001813))) / 60) / 60;
  const obliqCorr = meanObliq + 0.00256 * Math.cos(degToRad(omega));

  // Solar declination
  const sinDecl = Math.sin(degToRad(obliqCorr)) * Math.sin(degToRad(sunApparentLong));
  const declRad = Math.asin(Math.max(-1, Math.min(1, sinDecl)));

  // Equation of Time (minutes)
  const yTan = Math.tan(degToRad(obliqCorr / 2));
  const ySq = yTan * yTan;
  const l0Rad = degToRad(L0);
  const eqTime =
    4 *
    radToDeg(
      ySq * Math.sin(2 * l0Rad) -
        2 * e * Math.sin(mRad) +
        4 * e * ySq * Math.sin(mRad) * Math.cos(2 * l0Rad) -
        0.5 * ySq * ySq * Math.sin(4 * l0Rad) -
        1.25 * e * e * Math.sin(2 * mRad),
    );

  // Hour angle for zenith = 90.833 degrees
  const latRad = degToRad(clampedLat);
  const cosHA =
    Math.cos(degToRad(90.833)) / (Math.cos(latRad) * Math.cos(declRad)) -
    Math.tan(latRad) * Math.tan(declRad);

  const solarNoonUtcMin = 720 - 4 * clampedLon - eqTime;

  if (cosHA > 1) {
    // Polar night (sun never rises)
    const noonMs = utcMidnightMs + Math.round(solarNoonUtcMin * 60000);
    return {
      sunriseMs: noonMs,
      sunsetMs: noonMs,
      sunriseLabel: 'Polar Night',
      sunsetLabel: 'Polar Night',
      daylightMinutes: 0,
      polarState: 'polar-night',
    };
  }

  if (cosHA < -1) {
    // Midnight sun (sun never sets)
    return {
      sunriseMs: utcMidnightMs,
      sunsetMs: utcMidnightMs + 86400000,
      sunriseLabel: 'Midnight Sun',
      sunsetLabel: 'Midnight Sun',
      daylightMinutes: 1440,
      polarState: 'polar-day',
    };
  }

  const haDeg = radToDeg(Math.acos(cosHA));
  const sunriseUtcMin = solarNoonUtcMin - 4 * haDeg;
  const sunsetUtcMin = solarNoonUtcMin + 4 * haDeg;

  const sunriseMs = utcMidnightMs + Math.round(sunriseUtcMin * 60000);
  const sunsetMs = utcMidnightMs + Math.round(sunsetUtcMin * 60000);
  const daylightMinutes = Math.max(0, Math.round(8 * haDeg));

  return {
    sunriseMs,
    sunsetMs,
    sunriseLabel: formatLocalTimeShort(sunriseMs, timeZone),
    sunsetLabel: formatLocalTimeShort(sunsetMs, timeZone),
    daylightMinutes,
    polarState: 'normal',
  };
}

function parseHhMmToMinutes(hhmm: string, fallbackMinutes: number): number {
  const match = /^(\d{1,2}):(\d{2})$/.exec(hhmm.trim());
  if (!match) return fallbackMinutes;
  const hh = Number(match[1]);
  const mm = Number(match[2]);
  if (hh < 0 || hh > 23 || mm < 0 || mm > 59) return fallbackMinutes;
  return hh * 60 + mm;
}

function buildCustomSunTimes(
  date: Date,
  customSunriseTime: string,
  customSunsetTime: string,
  timeZone?: string,
): SunTimesResult {
  const riseMin = parseHhMmToMinutes(customSunriseTime, 6 * 60 + 30);
  const setMin = parseHhMmToMinutes(customSunsetTime, 18 * 60 + 30);

  const localStart = new Date(date.getFullYear(), date.getMonth(), date.getDate(), 0, 0, 0, 0);
  const sunriseMs = localStart.getTime() + riseMin * 60000;
  let sunsetMs = localStart.getTime() + setMin * 60000;
  if (sunsetMs <= sunriseMs) {
    sunsetMs += 86400000;
  }
  const daylightMinutes = Math.round((sunsetMs - sunriseMs) / 60000);

  return {
    sunriseMs,
    sunsetMs,
    sunriseLabel: formatLocalTimeShort(sunriseMs, timeZone),
    sunsetLabel: formatLocalTimeShort(sunsetMs, timeZone),
    daylightMinutes,
    polarState: 'normal',
  };
}

/**
 * Resolves the active dark/light theme and upcoming sunrise/sunset transition metadata
 * from the schedule configuration and current wall-clock time.
 */
export function resolveThemeSchedule(
  config: NightModeScheduleConfig,
  nowDate: Date = new Date(),
  timeZone?: string,
): ResolvedThemeSchedule {
  const nowMs = nowDate.getTime();
  const todaySun = config.useCustomTimes
    ? buildCustomSunTimes(nowDate, config.customSunriseTime, config.customSunsetTime, timeZone)
    : computeSunTimes(nowDate, config.latitude, config.longitude, timeZone);

  const isDaylight =
    todaySun.polarState === 'polar-day'
      ? true
      : todaySun.polarState === 'polar-night'
        ? false
        : nowMs >= todaySun.sunriseMs && nowMs < todaySun.sunsetMs;

  const phase: 'day' | 'night' = isDaylight ? 'day' : 'night';

  let nextTransitionKind: 'sunrise' | 'sunset';
  let nextTransitionMs: number;

  if (nowMs < todaySun.sunriseMs) {
    nextTransitionKind = 'sunrise';
    nextTransitionMs = todaySun.sunriseMs;
  } else if (nowMs < todaySun.sunsetMs) {
    nextTransitionKind = 'sunset';
    nextTransitionMs = todaySun.sunsetMs;
  } else {
    // Past today's sunset -> compute tomorrow's sunrise
    const tomorrow = new Date(nowMs + 86400000);
    const tomorrowSun = config.useCustomTimes
      ? buildCustomSunTimes(tomorrow, config.customSunriseTime, config.customSunsetTime, timeZone)
      : computeSunTimes(tomorrow, config.latitude, config.longitude, timeZone);
    nextTransitionKind = 'sunrise';
    nextTransitionMs = tomorrowSun.sunriseMs;
  }

  const minutesUntilNext = Math.max(1, Math.round((nextTransitionMs - nowMs) / 60000));
  const darkMode =
    config.mode === 'dark' ? true : config.mode === 'light' ? false : phase === 'night';

  return {
    darkMode,
    phase,
    mode: config.mode,
    sunriseMs: todaySun.sunriseMs,
    sunsetMs: todaySun.sunsetMs,
    sunriseLabel: todaySun.sunriseLabel,
    sunsetLabel: todaySun.sunsetLabel,
    nextTransitionKind,
    nextTransitionMs,
    nextTransitionLabel:
      todaySun.polarState === 'normal'
        ? `${nextTransitionKind === 'sunrise' ? 'Sunrise' : 'Sunset'} at ${formatLocalTimeShort(
            nextTransitionMs,
            timeZone,
          )}`
        : todaySun.polarState === 'polar-day'
          ? 'Continuous daylight'
          : 'Continuous night',
    countdownLabel:
      todaySun.polarState === 'normal' ? `in ${formatDurationCompact(minutesUntilNext)}` : '',
    daylightDurationLabel: formatDurationCompact(todaySun.daylightMinutes),
    polarState: todaySun.polarState,
  };
}
