import React, { useEffect, useRef, useState } from 'react';
import {
  estimateCoordinatesFromTimezone,
  NightModeScheduleConfig,
  ResolvedThemeSchedule,
  SOLAR_LOCATION_PRESETS,
  ThemeScheduleMode,
} from '../engine/nightModeSchedule';
import { MapPin, Moon, Sun, Sunrise, Sunset } from 'lucide-react';

interface NightModeControlProps {
  config: NightModeScheduleConfig;
  resolved: ResolvedThemeSchedule;
  onChangeConfig: (next: NightModeScheduleConfig) => void;
}

export const NightModeControl: React.FC<NightModeControlProps> = ({
  config,
  resolved,
  onChangeConfig,
}) => {
  const [open, setOpen] = useState<boolean>(false);
  const [geoBusy, setGeoBusy] = useState<boolean>(false);
  const [geoMessage, setGeoMessage] = useState<string | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const handleClickOutside = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  const handleSetMode = (mode: ThemeScheduleMode) => {
    onChangeConfig({ ...config, mode });
  };

  const handleRequestBrowserLocation = () => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setGeoMessage('Browser geolocation is unavailable; using timezone coordinates.');
      return;
    }
    setGeoBusy(true);
    setGeoMessage(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = Number(pos.coords.latitude.toFixed(4));
        const lon = Number(pos.coords.longitude.toFixed(4));
        onChangeConfig({
          ...config,
          mode: 'auto',
          useCustomTimes: false,
          latitude: lat,
          longitude: lon,
          locationLabel: `GPS (${lat.toFixed(2)}°, ${lon.toFixed(2)}°)`,
          locationSource: 'geolocation',
        });
        setGeoBusy(false);
        setGeoMessage('Synced local sunrise and sunset to your exact browser coordinates.');
      },
      () => {
        setGeoBusy(false);
        setGeoMessage(
          'Location permission declined or unavailable. Using timezone solar coordinates or select a city below.',
        );
      },
      { timeout: 6000, maximumAge: 600000 },
    );
  };

  const handleResetToLocalTimezone = () => {
    const est = estimateCoordinatesFromTimezone();
    onChangeConfig({
      ...config,
      mode: 'auto',
      useCustomTimes: false,
      latitude: est.latitude,
      longitude: est.longitude,
      locationLabel: est.label,
      locationSource: 'timezone',
    });
    setGeoMessage(null);
  };

  const buttonLabel =
    config.mode === 'auto'
      ? resolved.darkMode
        ? 'Auto · Night'
        : 'Auto · Day'
      : config.mode === 'dark'
        ? 'Dark'
        : 'Light';

  return (
    <div ref={containerRef} className="relative shrink-0">
      <button
        type="button"
        data-testid="night-mode-control-btn"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={`Theme and automated night mode schedule (${buttonLabel})`}
        onClick={() => setOpen((v) => !v)}
        className={`inline-flex items-center gap-1.5 px-2 py-1 rounded border text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
          open
            ? 'bg-sky-600 border-sky-600 text-white'
            : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700'
        }`}
      >
        {resolved.darkMode ? (
          <Moon className="w-3.5 h-3.5 shrink-0" />
        ) : (
          <Sun className="w-3.5 h-3.5 shrink-0" />
        )}
        <span>{buttonLabel}</span>
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Automated Night Mode Schedule"
          data-testid="night-mode-popover"
          className="absolute right-0 mt-1.5 w-[340px] max-w-[92vw] rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-xl p-4 space-y-4 z-50 text-xs text-slate-800 dark:text-slate-200"
        >
          <div className="space-y-1">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Night Mode Schedule
              </h2>
              <span className="font-mono tabular-nums text-[11px] text-slate-500 dark:text-slate-400">
                {resolved.darkMode ? 'Dark Active' : 'Light Active'}
              </span>
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
              Automatically switches between light and dark themes using your local sunrise and
              sunset times.
            </p>
          </div>

          {/* Interactive Theme Mode Segmented Control */}
          <div
            role="group"
            aria-label="Theme Schedule Mode"
            className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700"
          >
            {(
              [
                { id: 'auto', label: 'Auto (Sun)' },
                { id: 'light', label: 'Light' },
                { id: 'dark', label: 'Dark' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                data-testid={`theme-mode-btn-${opt.id}`}
                aria-pressed={config.mode === opt.id}
                onClick={() => handleSetMode(opt.id)}
                className={`px-2 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  config.mode === opt.id
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {/* Local Solar Readout */}
          <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2.5">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-0.5">
                <div className="inline-flex items-center gap-1 text-[11px] text-slate-500 dark:text-slate-400">
                  <Sunrise className="w-3.5 h-3.5 text-amber-500" />
                  <span>Local Sunrise</span>
                </div>
                <div
                  data-testid="solar-sunrise-time"
                  className="text-sm font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100"
                >
                  {resolved.sunriseLabel}
                </div>
              </div>

              <div className="space-y-0.5">
                <div className="inline-flex items-center gap-1 text-[11px] text-slate-500 dark:text-slate-400">
                  <Sunset className="w-3.5 h-3.5 text-sky-500" />
                  <span>Local Sunset</span>
                </div>
                <div
                  data-testid="solar-sunset-time"
                  className="text-sm font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100"
                >
                  {resolved.sunsetLabel}
                </div>
              </div>
            </div>

            <div className="text-[11px] font-mono tabular-nums text-slate-600 dark:text-slate-400">
              {resolved.phase === 'day' ? 'Daylight Window' : 'Night Window'} · Daylight{' '}
              {resolved.daylightDurationLabel}
              {resolved.countdownLabel
                ? ` · Next: ${resolved.nextTransitionLabel} (${resolved.countdownLabel})`
                : ''}
            </div>
          </div>

          {/* Location & Custom Schedule Controls */}
          <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                Location: <strong className="text-slate-800 dark:text-slate-200">{config.locationLabel}</strong>
              </span>
              <button
                type="button"
                data-testid="use-gps-location-btn"
                disabled={geoBusy}
                onClick={handleRequestBrowserLocation}
                className="inline-flex items-center gap-1 text-[11px] font-medium text-sky-600 dark:text-sky-400 hover:underline whitespace-nowrap shrink-0"
              >
                <MapPin className="w-3 h-3" />
                <span>{geoBusy ? 'Locating...' : 'Use GPS'}</span>
              </button>
            </div>

            {geoMessage && (
              <div className="text-[11px] text-slate-600 dark:text-slate-400 leading-relaxed">
                {geoMessage}
              </div>
            )}

            {/* Quick Location Presets */}
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={handleResetToLocalTimezone}
                className="px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-[11px] text-slate-700 dark:text-slate-300 transition-colors whitespace-nowrap shrink-0"
              >
                Local TZ
              </button>
              {SOLAR_LOCATION_PRESETS.map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => {
                    onChangeConfig({
                      ...config,
                      mode: 'auto',
                      useCustomTimes: false,
                      latitude: preset.latitude,
                      longitude: preset.longitude,
                      locationLabel: preset.label,
                      locationSource: 'manual',
                    });
                    setGeoMessage(null);
                  }}
                  className="px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-[11px] text-slate-700 dark:text-slate-300 transition-colors whitespace-nowrap shrink-0"
                >
                  {preset.label}
                </button>
              ))}
            </div>

            {/* Custom Sunrise / Sunset Time Override */}
            <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-2">
              <label className="flex items-center gap-2 cursor-pointer text-[11px] text-slate-700 dark:text-slate-300">
                <input
                  type="checkbox"
                  data-testid="custom-solar-times-toggle"
                  checked={config.useCustomTimes}
                  onChange={(e) =>
                    onChangeConfig({
                      ...config,
                      mode: 'auto',
                      useCustomTimes: e.target.checked,
                    })
                  }
                  className="rounded border-slate-300 dark:border-slate-600 text-sky-600 focus:ring-sky-500"
                />
                <span>Override with custom sunrise / sunset schedule</span>
              </label>

              {config.useCustomTimes && (
                <div className="grid grid-cols-2 gap-2 pt-1">
                  <div>
                    <label
                      htmlFor="custom-sunrise-input"
                      className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1"
                    >
                      Sunrise (Light)
                    </label>
                    <input
                      id="custom-sunrise-input"
                      data-testid="custom-sunrise-input"
                      type="time"
                      value={config.customSunriseTime}
                      onChange={(e) =>
                        onChangeConfig({
                          ...config,
                          mode: 'auto',
                          customSunriseTime: e.target.value,
                        })
                      }
                      className="w-full px-2 py-1 rounded bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 font-mono text-xs text-slate-900 dark:text-slate-100"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="custom-sunset-input"
                      className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1"
                    >
                      Sunset (Dark)
                    </label>
                    <input
                      id="custom-sunset-input"
                      data-testid="custom-sunset-input"
                      type="time"
                      value={config.customSunsetTime}
                      onChange={(e) =>
                        onChangeConfig({
                          ...config,
                          mode: 'auto',
                          customSunsetTime: e.target.value,
                        })
                      }
                      className="w-full px-2 py-1 rounded bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 font-mono text-xs text-slate-900 dark:text-slate-100"
                    />
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
