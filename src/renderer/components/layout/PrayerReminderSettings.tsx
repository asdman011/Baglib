'use client';
import React, { useId, useMemo, useRef, useState } from 'react';
import { useThemeLanguage } from '../context/WorkspaceContext';
import { Button } from '../ui';
import { AnchoredPopup } from '../ui/Layer';
import { useToast } from '../ui/Toast';
import {
  CALCULATION_METHOD_PRESETS,
  CUSTOM_ANGLE_MAX,
  CUSTOM_ANGLE_MIN,
  DEFAULT_CUSTOM_FAJR_ANGLE,
  DEFAULT_CUSTOM_ISHA_ANGLE,
  PRAYER_LABELS,
  calculateAstronomicalPrayerTimes,
  formatPrayerTime,
  resolveDefaultCalculationMethodForLocation,
} from '../../../shared/athan-calculator';
import {
  DEFAULT_DHIKR_REMINDERS,
  PRAYERS,
  isValidIanaTimezone,
  validateReminderSettings,
  type DhikrReminder,
} from '../../../shared/notifications';
import {
  distanceKm,
  findExactPrayerPlaces,
  findNearestPrayerPlace,
  formatPrayerPlace,
  prayerPlaceCountryName,
  searchPrayerPlaces,
  type PrayerPlace,
} from '../../../shared/prayer-places';
import type { AthanSettings, CalculationMethodId, MandatoryPrayerName, PrayerName } from '../../../shared/types/athan';
import type { useAthan } from '../../hooks/useAthan';
import { placeName } from '../../utils/place-names';

const field =
  'w-full min-w-0 rounded-[10px] border border-border bg-surface p-2 text-text leading-loose focus-visible:outline-2 focus-visible:outline-focus';

const FIVE_PRAYERS: readonly MandatoryPrayerName[] = ['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'];

const ALL_TIMEZONES: readonly string[] = (() => {
  try {
    const supported = (Intl as typeof Intl & { supportedValuesOf?: (key: string) => string[] }).supportedValuesOf;
    const list = typeof supported === 'function' ? supported('timeZone') : [];
    return list.includes('UTC') ? list : [...list, 'UTC'];
  } catch {
    return ['UTC'];
  }
})();

function toLocaleDigits(value: string, lang: 'ar' | 'en'): string {
  if (lang !== 'ar') return value;
  return value.replace(/\d/g, (digit) => '٠١٢٣٤٥٦٧٨٩'[Number(digit)]);
}

function parseCustomAngle(raw: string): number | null {
  const normalized = raw
    .trim()
    .replace(/[٠-٩]/g, (digit) => String(digit.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (digit) => String(digit.charCodeAt(0) - 0x06f0))
    .replace(/٫/g, '.');
  if (!normalized) return null;
  const num = Number(normalized);
  if (!Number.isFinite(num) || num < CUSTOM_ANGLE_MIN || num > CUSTOM_ANGLE_MAX) return null;
  return num;
}

/** A town's name may only stand on coordinates that lie there; otherwise the name says one place and the times another. */
const SAME_TOWN_KM = 50;
const liesElsewhere = (places: readonly PrayerPlace[], lat: number, lon: number) =>
  places.length > 0 && places.every((place) => distanceKm(lat, lon, place.lat, place.lon) > SAME_TOWN_KM);

function initialCityInput(settings: AthanSettings, lang: 'ar' | 'en'): string {
  const active =
    settings.locationMode === 'auto' && settings.autoLocationCache
      ? settings.autoLocationCache
      : settings.manualLocation;
  const rawCity = (active.cityName ?? '').trim();
  if (!rawCity) return '';
  if (lang === 'ar') {
    const label = active.countryName ? `${rawCity}, ${active.countryName}` : rawCity;
    const localized = placeName(label, 'ar');
    return localized.split('،')[0]?.trim() || rawCity;
  }
  return rawCity;
}

export function PrayerReminderSettings({ athan }: { athan: ReturnType<typeof useAthan> }) {
  const { t, lang, dir } = useThemeLanguage();
  const { showToast } = useToast();
  const uiLang: 'ar' | 'en' = lang === 'ar' ? 'ar' : 'en';

  const [draft, setDraft] = useState<AthanSettings>(() => {
    const cloned = structuredClone(athan.snapshot.settings);
    cloned.methodConfiguredByUser = Boolean(cloned.methodConfiguredByUser);
    if (cloned.locationMode === 'auto' && cloned.autoLocationCache) {
      cloned.manualLocation = {
        latitude: cloned.autoLocationCache.latitude,
        longitude: cloned.autoLocationCache.longitude,
        elevation: 0,
        timezone: cloned.autoLocationCache.timezone,
        cityName: cloned.autoLocationCache.cityName,
        countryName: cloned.autoLocationCache.countryName,
      };
    }
    return cloned;
  });

  const [cityQuery, setCityQuery] = useState<string>(() => initialCityInput(athan.snapshot.settings, uiLang));
  const [cityDirty, setCityDirty] = useState(false);
  const [coordsEditedManually, setCoordsEditedManually] = useState(false);
  const [latText, setLatText] = useState<string>(() => String(draft.manualLocation.latitude));
  const [lonText, setLonText] = useState<string>(() => String(draft.manualLocation.longitude));
  const [fajrAngleText, setFajrAngleText] = useState<string>(() =>
    String(Number.isFinite(draft.customFajrAngle) ? draft.customFajrAngle : DEFAULT_CUSTOM_FAJR_ANGLE)
  );
  const [ishaAngleText, setIshaAngleText] = useState<string>(() =>
    String(Number.isFinite(draft.customIshaAngle) ? draft.customIshaAngle : DEFAULT_CUSTOM_ISHA_ANGLE)
  );
  const [manualOpen, setManualOpen] = useState(false);
  const [timezoneEdited, setTimezoneEdited] = useState(false);

  const [suggestionsOpen, setSuggestionsOpen] = useState(false);
  const [ambiguousChoices, setAmbiguousChoices] = useState<PrayerPlace[] | null>(null);
  const [activeIndex, setActiveIndex] = useState(0);
  const [popupWidth, setPopupWidth] = useState<number | undefined>(undefined);

  const [cityError, setCityError] = useState<'not-found' | 'ambiguous' | null>(null);
  const [tzError, setTzError] = useState(false);
  const [coordsError, setCoordsError] = useState(false);
  const [anglesError, setAnglesError] = useState(false);
  const [locateError, setLocateError] = useState(false);
  const [locating, setLocating] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  const cityInputRef = useRef<HTMLInputElement>(null);
  const listboxId = useId();
  const cityErrorId = useId();
  const tzListId = useId();
  const tzErrorId = useId();
  const anglesErrorId = useId();

  const suggestions = useMemo(() => {
    if (ambiguousChoices) return ambiguousChoices.slice(0, 8);
    return searchPrayerPlaces(cityQuery, 8);
  }, [ambiguousChoices, cityQuery]);

  const openSuggestions = () => {
    const rect = cityInputRef.current?.getBoundingClientRect?.();
    if (rect && rect.width > 0) setPopupWidth(rect.width);
    setSuggestionsOpen(true);
  };

  const applyPlace = (place: PrayerPlace, base: AthanSettings): AthanSettings => {
    const nextLocation = {
      latitude: place.lat,
      longitude: place.lon,
      elevation: 0,
      timezone: place.tz,
      cityName: place.en,
      countryName: prayerPlaceCountryName(place.country, 'en'),
    };
    const nextMethod = base.methodConfiguredByUser
      ? base.calculationMethod
      : resolveDefaultCalculationMethodForLocation(nextLocation);
    return {
      ...base,
      locationMode: 'manual',
      manualLocation: nextLocation,
      calculationMethod: nextMethod,
    };
  };

  const selectPlace = (place: PrayerPlace) => {
    setDraft((prev) => applyPlace(place, prev));
    setCityQuery(uiLang === 'ar' ? place.ar : place.en);
    setLatText(String(place.lat));
    setLonText(String(place.lon));
    setCityDirty(false);
    setCoordsEditedManually(false);
    setAmbiguousChoices(null);
    setCityError(null);
    setTzError(false);
    setCoordsError(false);
    setAnglesError(false);
    setLocateError(false);
    setSuggestionsOpen(false);
    setActiveIndex(0);
  };

  /** Name and time zone for coordinates typed by hand. A name of one's own stays; the name of a town far away does not. */
  const handPlaced = (lat: number, lon: number): { cityName: string | undefined; countryName: string | undefined; timezone?: string } => {
    const typed = cityQuery.trim();
    const elsewhere = liesElsewhere(findExactPrayerPlaces(typed), lat, lon);
    const near = findNearestPrayerPlace(lat, lon, 250)?.place;
    const zone = timezoneEdited ? undefined : near?.tz;
    return {
      cityName: elsewhere ? findNearestPrayerPlace(lat, lon, 30)?.place.en : typed || undefined,
      countryName: near ? prayerPlaceCountryName(near.country, 'en') : undefined,
      ...(zone ? { timezone: zone } : {}),
    };
  };

  const handleFindMyPlace = async () => {
    setLocating(true);
    setLocateError(false);
    setCityError(null);
    setAmbiguousChoices(null);
    setSuggestionsOpen(false);
    try {
      const res = await athan.detectLocation();
      if (!res?.ok || !res.location) {
        setLocateError(true);
        return;
      }
      const found = res.location;
      const nearest = findNearestPrayerPlace(found.latitude, found.longitude, 30);
      const cityName = nearest ? nearest.place.en : found.cityName?.trim() || undefined;
      let countryName = nearest
        ? prayerPlaceCountryName(nearest.place.country, 'en')
        : found.countryName?.trim() || undefined;
      if (!nearest && countryName && /^[A-Za-z]{2}$/.test(countryName)) {
        countryName = prayerPlaceCountryName(countryName, 'en');
      }
      const timezone = isValidIanaTimezone(found.timezone)
        ? found.timezone.trim()
        : nearest?.place.tz ?? draft.manualLocation.timezone;

      const nextLocation = {
        latitude: found.latitude,
        longitude: found.longitude,
        elevation: 0,
        timezone,
        cityName,
        countryName,
      };
      setDraft((prev) => ({
        ...prev,
        locationMode: 'manual',
        manualLocation: nextLocation,
        calculationMethod: prev.methodConfiguredByUser
          ? prev.calculationMethod
          : resolveDefaultCalculationMethodForLocation(nextLocation),
      }));
      setLatText(String(found.latitude));
      setLonText(String(found.longitude));
      if (nearest) {
        setCityQuery(uiLang === 'ar' ? nearest.place.ar : nearest.place.en);
      } else if (cityName) {
        setCityQuery(uiLang === 'ar' ? placeName(cityName, 'ar') : cityName);
      } else {
        setCityQuery('');
      }
      setCityDirty(false);
      setCoordsEditedManually(!nearest);
      setTzError(!isValidIanaTimezone(timezone));
      setCoordsError(false);
    } catch {
      setLocateError(true);
    } finally {
      setLocating(false);
    }
  };

  const preview = useMemo(() => {
    const loc = draft.manualLocation;
    if (
      !Number.isFinite(loc.latitude) ||
      Math.abs(loc.latitude) > 90 ||
      !Number.isFinite(loc.longitude) ||
      Math.abs(loc.longitude) > 180 ||
      !isValidIanaTimezone(loc.timezone)
    ) {
      return null;
    }
    const times = calculateAstronomicalPrayerTimes(new Date(), loc, draft);
    const rawLabel = loc.cityName
      ? `${loc.cityName}${loc.countryName ? `, ${loc.countryName}` : ''}`
      : `${loc.latitude.toFixed(2)}°, ${loc.longitude.toFixed(2)}°`;
    const displayLabel = loc.cityName ? placeName(rawLabel, uiLang) : toLocaleDigits(rawLabel, uiLang);
    const preset = CALCULATION_METHOD_PRESETS[draft.calculationMethod] ?? CALCULATION_METHOD_PRESETS.MWL;
    const methodLabel = uiLang === 'ar' ? preset.nameAr : preset.nameEn;
    const timeFormat = draft.localization.timeFormat ?? '12h';
    const prayerList = FIVE_PRAYERS.map((prayer) => ({
      prayer,
      label: PRAYER_LABELS[prayer][uiLang],
      time: toLocaleDigits(formatPrayerTime(times[prayer], timeFormat, uiLang), uiLang),
    }));
    return { displayLabel, methodLabel, prayerList };
  }, [draft, uiLang]);

  const reminders = draft.dhikrReminders ?? DEFAULT_DHIKR_REMINDERS;
  const dhikrTitle = (reminder: DhikrReminder) => {
    if (reminder.kind === 'afterPrayer' && reminder.prayer) {
      return t('notificationAfterPrayerNamed', { prayer: PRAYER_LABELS[reminder.prayer][uiLang] });
    }
    return {
      morning: t('notificationMorning'),
      evening: t('notificationEvening'),
      afterPrayer: t('notificationAfterPrayer'),
      custom: reminder.title || t('notificationCustom'),
    }[reminder.kind];
  };
  const changeReminder = (id: string, partial: Partial<DhikrReminder>) =>
    setDraft({
      ...draft,
      dhikrReminders: reminders.map((item) => (item.id === id ? { ...item, ...partial } : item)),
    });

  const soundOptions = (
    <>
      <option value="">{t('notificationInherit')}</option>
      <option value="madinah-recorded">{t('athanSoundMadinah')}</option>
      <option value="adhan-recorded">{t('athanSoundShort')}</option>
    </>
  );

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setFailed(false);
    setCityError(null);
    setTzError(false);
    setCoordsError(false);
    setAnglesError(false);
    setLocateError(false);

    let toSave = draft;

    // C. Text typed in city search without picking a suggestion
    // (the name typed last wins over coordinates that lie in another place)
    const exact = cityDirty && cityQuery.trim() ? findExactPrayerPlaces(cityQuery.trim()) : [];
    if (cityDirty && (!coordsEditedManually || liesElsewhere(exact, Number(latText), Number(lonText)))) {
      if (exact.length === 1) {
        const place = exact[0];
        toSave = applyPlace(place, draft);
        setDraft(toSave);
        setCityQuery(uiLang === 'ar' ? place.ar : place.en);
        setLatText(String(place.lat));
        setLonText(String(place.lon));
        setCityDirty(false);
        setCoordsEditedManually(false);
        setAmbiguousChoices(null);
        setSuggestionsOpen(false);
      } else if (exact.length > 1) {
        setCityError('ambiguous');
        setAmbiguousChoices(exact);
        setActiveIndex(0);
        openSuggestions();
        cityInputRef.current?.focus();
        return;
      } else {
        setCityError('not-found');
        setSuggestionsOpen(false);
        cityInputRef.current?.focus();
        return;
      }
    } else if (coordsEditedManually) {
      const parsedLat = Number(latText.trim());
      const parsedLon = Number(lonText.trim());
      if (
        latText.trim() === '' ||
        lonText.trim() === '' ||
        !Number.isFinite(parsedLat) ||
        Math.abs(parsedLat) > 90 ||
        !Number.isFinite(parsedLon) ||
        Math.abs(parsedLon) > 180
      ) {
        setManualOpen(true);
        setCoordsError(true);
        return;
      }
      const { cityName, countryName } = handPlaced(parsedLat, parsedLon);
      setCityQuery(cityName ? (uiLang === 'ar' ? placeName(cityName, 'ar') : cityName) : '');
      toSave = {
        ...toSave,
        locationMode: 'manual',
        manualLocation: {
          ...toSave.manualLocation,
          latitude: parsedLat,
          longitude: parsedLon,
          elevation: 0,
          cityName,
          countryName,
        },
      };
    }

    // D. Hand-typed timezone must be a valid IANA name
    const tzTrimmed = toSave.manualLocation.timezone.trim();
    if (!isValidIanaTimezone(tzTrimmed)) {
      setManualOpen(true);
      setTzError(true);
      return;
    }
    if (tzTrimmed !== toSave.manualLocation.timezone) {
      toSave = {
        ...toSave,
        manualLocation: { ...toSave.manualLocation, timezone: tzTrimmed },
      };
    }

    // E. Custom calculation method angles must stay in sensible range (9° to 21°)
    if (toSave.calculationMethod === 'Custom') {
      const parsedFajr = parseCustomAngle(fajrAngleText);
      const parsedIsha = parseCustomAngle(ishaAngleText);
      if (parsedFajr === null || parsedIsha === null) {
        setAnglesError(true);
        return;
      }
      toSave = {
        ...toSave,
        customFajrAngle: parsedFajr,
        customIshaAngle: parsedIsha,
      };
    }

    setBusy(true);
    try {
      validateReminderSettings(toSave);
      await athan.updateSettings(toSave);
      setDraft(toSave);
      setCityDirty(false);
      showToast({ message: t('notificationSaved'), type: 'success' });
    } catch (err) {
      if (err instanceof Error && err.message === 'invalid-timezone') {
        setManualOpen(true);
        setTzError(true);
      } else if (err instanceof Error && err.message === 'invalid-location') {
        setManualOpen(true);
        setCoordsError(true);
      } else if (err instanceof Error && err.message === 'invalid-angles') {
        setAnglesError(true);
      } else {
        setFailed(true);
      }
    } finally {
      setBusy(false);
    }
  };

  const activeOptionId =
    suggestionsOpen && activeIndex >= 0 && suggestions[activeIndex]
      ? `${listboxId}-opt-${activeIndex}`
      : undefined;

  return (
    <form
      noValidate
      data-prayer-reminder-settings
      className="space-y-5 text-start leading-loose"
      onSubmit={handleSubmit}
    >
      <fieldset disabled={busy} className="min-w-0 space-y-4">
        {/* City search + Find my place */}
        <div className="space-y-2">
          <label htmlFor={`${listboxId}-input`} className="block text-sm font-medium text-text">
            {t('athanCityLabel')}
          </label>
          <div className="flex flex-wrap items-stretch gap-2">
            <div className="relative min-w-[14rem] flex-1">
              <input
                ref={cityInputRef}
                id={`${listboxId}-input`}
                data-prayer-city
                type="text"
                dir="auto"
                autoComplete="off"
                role="combobox"
                aria-autocomplete="list"
                aria-expanded={suggestionsOpen && suggestions.length > 0}
                aria-controls={listboxId}
                aria-activedescendant={activeOptionId}
                aria-invalid={cityError ? 'true' : undefined}
                aria-describedby={cityError ? cityErrorId : undefined}
                placeholder={t('athanCityPlaceholder')}
                className={field}
                value={cityQuery}
                onFocus={() => {
                  if (suggestions.length > 0 && (cityDirty || ambiguousChoices)) {
                    openSuggestions();
                  }
                }}
                onChange={(event) => {
                  const next = event.target.value;
                  setCityQuery(next);
                  setCityDirty(true);
                  setAmbiguousChoices(null);
                  setCityError(null);
                  setLocateError(false);
                  setActiveIndex(0);
                  if (coordsEditedManually) {
                    setDraft((prev) => ({
                      ...prev,
                      locationMode: 'manual',
                      manualLocation: {
                        ...prev.manualLocation,
                        cityName: next.trim() || undefined,
                      },
                    }));
                  }
                  if (next.trim()) {
                    openSuggestions();
                  } else {
                    setSuggestionsOpen(false);
                  }
                }}
                onKeyDown={(event) => {
                  if (event.key === 'ArrowDown') {
                    if (suggestions.length === 0) return;
                    event.preventDefault();
                    if (!suggestionsOpen) {
                      openSuggestions();
                      setActiveIndex(0);
                    } else {
                      setActiveIndex((prev) => (prev + 1) % suggestions.length);
                    }
                  } else if (event.key === 'ArrowUp') {
                    if (suggestions.length === 0) return;
                    event.preventDefault();
                    if (!suggestionsOpen) {
                      openSuggestions();
                      setActiveIndex(suggestions.length - 1);
                    } else {
                      setActiveIndex((prev) => (prev - 1 + suggestions.length) % suggestions.length);
                    }
                  } else if (event.key === 'Enter' && suggestionsOpen && suggestions[activeIndex]) {
                    event.preventDefault();
                    selectPlace(suggestions[activeIndex]);
                  } else if (event.key === 'Escape' && suggestionsOpen) {
                    event.preventDefault();
                    event.stopPropagation();
                    setSuggestionsOpen(false);
                  }
                }}
              />
              {suggestionsOpen && suggestions.length > 0 && (
                <AnchoredPopup
                  anchor={cityInputRef}
                  align="start"
                  onClose={() => setSuggestionsOpen(false)}
                  style={{ width: popupWidth ?? 280, minWidth: 220 }}
                  className="rounded-xl border border-border bg-surface-raised p-1 text-text shadow-lg"
                >
                  <ul
                    id={listboxId}
                    role="listbox"
                    dir={dir}
                    aria-label={t('athanCitySuggestions')}
                    className="space-y-0.5"
                  >
                    {suggestions.map((place, index) => {
                      const active = index === activeIndex;
                      return (
                        <li
                          key={`${place.country}:${place.en}`}
                          id={`${listboxId}-opt-${index}`}
                          role="option"
                          aria-selected={active}
                          data-prayer-city-option={index}
                          onMouseEnter={() => setActiveIndex(index)}
                          onMouseDown={(event) => {
                            event.preventDefault();
                            selectPlace(place);
                          }}
                          className={`cursor-pointer rounded-lg px-3 py-1.5 text-sm leading-relaxed ${
                            active
                              ? 'bg-here font-medium text-primary-text'
                              : 'text-text hover:bg-canvas'
                          }`}
                        >
                          {formatPrayerPlace(place, uiLang)}
                        </li>
                      );
                    })}
                  </ul>
                </AnchoredPopup>
              )}
            </div>
            <Button
              type="button"
              variant="secondary"
              data-prayer-find-place
              disabled={busy || locating}
              onClick={() => void handleFindMyPlace()}
              className="shrink-0"
            >
              {locating ? t('athanFindingPlace') : t('athanFindMyPlace')}
            </Button>
          </div>
          <p className="text-xs text-text-muted">{t('athanFindMyPlaceHint')}</p>
          {cityError && (
            <p id={cityErrorId} role="alert" data-prayer-city-error className="text-xs text-danger">
              {t(cityError === 'ambiguous' ? 'athanCityAmbiguous' : 'athanCityNotFound')}
            </p>
          )}
          {locateError && (
            <p role="alert" data-prayer-locate-error className="text-xs text-danger">
              {t('athanFindMyPlaceFailed')}
            </p>
          )}
          {preview && (
            <div
              data-prayer-preview
              className="rounded-xl border border-border bg-canvas/60 px-3 py-2 text-xs leading-relaxed text-text-muted"
            >
              <p className="font-medium text-text">
                <span>{preview.displayLabel}</span>
                <span> · </span>
                <span className="font-normal text-text-muted">{preview.methodLabel}</span>
              </p>
              <p className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 tabular-nums">
                {preview.prayerList.map((item) => (
                  <span key={item.prayer} data-prayer-preview-time={item.prayer}>
                    {item.label} <strong className="font-semibold text-text">{item.time}</strong>
                  </span>
                ))}
              </p>
            </div>
          )}
        </div>

        {/* Manual coordinates & timezone in a closed <details> */}
        <details
          data-prayer-manual-details
          open={manualOpen}
          onToggle={(event) => setManualOpen(event.currentTarget.open)}
          className="rounded-xl border border-border bg-surface p-3"
        >
          <summary className="cursor-pointer select-none text-sm font-medium text-text">
            {t('athanManualLocationSummary')}
          </summary>
          <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="block">
              {t('athanLatitudeLabel')}
              <input
                data-prayer-lat
                type="number"
                step="any"
                min={-90}
                max={90}
                dir="ltr"
                className={field}
                value={latText}
                onChange={(event) => {
                  const val = event.target.value;
                  setLatText(val);
                  setCoordsEditedManually(true);
                  setCityDirty(false);
                  setCoordsError(false);
                  setCityError(null);
                  const num = Number(val);
                  if (val.trim() !== '' && Number.isFinite(num)) {
                    setDraft((prev) => {
                      const nextLocation = {
                        ...prev.manualLocation,
                        latitude: num,
                        elevation: 0,
                        ...handPlaced(num, prev.manualLocation.longitude),
                      };
                      return {
                        ...prev,
                        locationMode: 'manual',
                        manualLocation: nextLocation,
                        calculationMethod: prev.methodConfiguredByUser
                          ? prev.calculationMethod
                          : resolveDefaultCalculationMethodForLocation(nextLocation),
                      };
                    });
                  }
                }}
              />
            </label>
            <label className="block">
              {t('athanLongitudeLabel')}
              <input
                data-prayer-lon
                type="number"
                step="any"
                min={-180}
                max={180}
                dir="ltr"
                className={field}
                value={lonText}
                onChange={(event) => {
                  const val = event.target.value;
                  setLonText(val);
                  setCoordsEditedManually(true);
                  setCityDirty(false);
                  setCoordsError(false);
                  setCityError(null);
                  const num = Number(val);
                  if (val.trim() !== '' && Number.isFinite(num)) {
                    setDraft((prev) => {
                      const nextLocation = {
                        ...prev.manualLocation,
                        longitude: num,
                        elevation: 0,
                        ...handPlaced(prev.manualLocation.latitude, num),
                      };
                      return {
                        ...prev,
                        locationMode: 'manual',
                        manualLocation: nextLocation,
                        calculationMethod: prev.methodConfiguredByUser
                          ? prev.calculationMethod
                          : resolveDefaultCalculationMethodForLocation(nextLocation),
                      };
                    });
                  }
                }}
              />
            </label>
            <label className="block sm:col-span-2">
              {t('athanTimezoneLabel')}
              <input
                data-prayer-timezone
                list={tzListId}
                dir="ltr"
                className={field}
                aria-invalid={tzError ? 'true' : undefined}
                aria-describedby={tzError ? tzErrorId : undefined}
                value={draft.manualLocation.timezone}
                onBlur={() => {
                  if (!isValidIanaTimezone(draft.manualLocation.timezone)) {
                    setTzError(true);
                  }
                }}
                onChange={(event) => {
                  const val = event.target.value;
                  setTzError(false);
                  setTimezoneEdited(true);
                  setDraft((prev) => {
                    const nextLocation = {
                      ...prev.manualLocation,
                      timezone: val,
                      elevation: coordsEditedManually ? 0 : prev.manualLocation.elevation,
                    };
                    return {
                      ...prev,
                      locationMode: 'manual',
                      manualLocation: nextLocation,
                      calculationMethod:
                        prev.methodConfiguredByUser || !isValidIanaTimezone(val)
                          ? prev.calculationMethod
                          : resolveDefaultCalculationMethodForLocation(nextLocation),
                    };
                  });
                }}
              />
              <datalist id={tzListId}>
                {ALL_TIMEZONES.map((tz) => (
                  <option key={tz} value={tz} />
                ))}
              </datalist>
              {tzError && (
                <p id={tzErrorId} role="alert" data-prayer-timezone-error className="mt-1 text-xs text-danger">
                  {t('athanTimezoneInvalid')}
                </p>
              )}
            </label>
            {coordsError && (
              <p role="alert" data-prayer-coords-error className="text-xs text-danger sm:col-span-2">
                {t('athanCoordinatesInvalid')}
              </p>
            )}
          </div>
        </details>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label>
            {t('athanCalcMethodLabel')}
            <select
              data-prayer-method
              className={field}
              value={draft.calculationMethod}
              onChange={(event) => {
                const nextMethod = event.target.value as CalculationMethodId;
                setAnglesError(false);
                if (nextMethod === 'Custom') {
                  const fajr = Number.isFinite(draft.customFajrAngle)
                    ? draft.customFajrAngle
                    : DEFAULT_CUSTOM_FAJR_ANGLE;
                  const isha = Number.isFinite(draft.customIshaAngle)
                    ? draft.customIshaAngle
                    : DEFAULT_CUSTOM_ISHA_ANGLE;
                  setFajrAngleText(String(fajr));
                  setIshaAngleText(String(isha));
                }
                setDraft({
                  ...draft,
                  calculationMethod: nextMethod,
                  methodConfiguredByUser: true,
                });
              }}
            >
              {Object.values(CALCULATION_METHOD_PRESETS).map((method) => (
                <option key={method.id} value={method.id}>
                  {uiLang === 'ar' ? method.nameAr : method.nameEn}
                </option>
              ))}
            </select>
          </label>
          <label>
            {t('athanAsrMethodLabel')}
            <select
              data-prayer-madhab
              className={field}
              value={draft.asrMethod}
              onChange={(event) =>
                setDraft({
                  ...draft,
                  asrMethod: event.target.value as AthanSettings['asrMethod'],
                })
              }
            >
              <option value="standard">{t('athanAsrStandard')}</option>
              <option value="hanafi">{t('athanAsrHanafi')}</option>
            </select>
          </label>
        </div>

        {draft.calculationMethod === 'Custom' && (() => {
          const fajrPreview = preview?.prayerList.find((item) => item.prayer === 'fajr')?.time;
          const ishaPreview = preview?.prayerList.find((item) => item.prayer === 'isha')?.time;
          return (
            <div
              data-prayer-custom-angles
              className="space-y-2 rounded-xl border border-border bg-canvas/50 p-3"
            >
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="block space-y-1 text-sm font-medium text-text">
                  <span>{t('athanCustomFajrAngleLabel')}</span>
                  <div className="relative">
                    <input
                      data-prayer-custom-fajr
                      type="number"
                      step="0.1"
                      min={CUSTOM_ANGLE_MIN}
                      max={CUSTOM_ANGLE_MAX}
                      dir="ltr"
                      aria-invalid={anglesError && parseCustomAngle(fajrAngleText) === null ? 'true' : undefined}
                      aria-describedby={anglesError ? anglesErrorId : undefined}
                      className={`${field} pe-7 tabular-nums`}
                      value={fajrAngleText}
                      onChange={(event) => {
                        const val = event.target.value;
                        setFajrAngleText(val);
                        const parsed = parseCustomAngle(val);
                        if (parsed !== null) {
                          setAnglesError(parseCustomAngle(ishaAngleText) === null);
                          setDraft((prev) => ({ ...prev, customFajrAngle: parsed }));
                        } else {
                          setAnglesError(true);
                        }
                      }}
                    />
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-y-0 end-3 flex items-center text-xs text-text-muted"
                    >
                      °
                    </span>
                  </div>
                </label>
                <label className="block space-y-1 text-sm font-medium text-text">
                  <span>{t('athanCustomIshaAngleLabel')}</span>
                  <div className="relative">
                    <input
                      data-prayer-custom-isha
                      type="number"
                      step="0.1"
                      min={CUSTOM_ANGLE_MIN}
                      max={CUSTOM_ANGLE_MAX}
                      dir="ltr"
                      aria-invalid={anglesError && parseCustomAngle(ishaAngleText) === null ? 'true' : undefined}
                      aria-describedby={anglesError ? anglesErrorId : undefined}
                      className={`${field} pe-7 tabular-nums`}
                      value={ishaAngleText}
                      onChange={(event) => {
                        const val = event.target.value;
                        setIshaAngleText(val);
                        const parsed = parseCustomAngle(val);
                        if (parsed !== null) {
                          setAnglesError(parseCustomAngle(fajrAngleText) === null);
                          setDraft((prev) => ({ ...prev, customIshaAngle: parsed }));
                        } else {
                          setAnglesError(true);
                        }
                      }}
                    />
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-y-0 end-3 flex items-center text-xs text-text-muted"
                    >
                      °
                    </span>
                  </div>
                </label>
              </div>
              {anglesError ? (
                <p id={anglesErrorId} role="alert" data-prayer-angles-error className="text-xs text-danger">
                  {t('athanCustomAnglesInvalid')}
                </p>
              ) : (
                fajrPreview && ishaPreview && (
                  <p data-prayer-custom-angles-preview className="text-xs text-text-muted tabular-nums">
                    {t('athanCustomAnglesPreview', { fajr: fajrPreview, isha: ishaPreview })}
                  </p>
                )
              )}
            </div>
          );
        })()}

        <label className="block">
          <input
            type="checkbox"
            checked={draft.notifications.enabled}
            onChange={(event) =>
              setDraft({
                ...draft,
                notifications: { ...draft.notifications, enabled: event.target.checked },
              })
            }
          />{' '}
          {t('notificationEnable')}
        </label>
        <label className="block">
          <input
            type="checkbox"
            checked={draft.notifications.preReminderEnabled}
            onChange={(event) =>
              setDraft({
                ...draft,
                notifications: { ...draft.notifications, preReminderEnabled: event.target.checked },
              })
            }
          />{' '}
          {t('athanPreReminderLabel')}
        </label>
        <h3 className="font-semibold">{t('notificationPerPrayer')}</h3>
        {PRAYERS.filter((prayer) => prayer !== 'sunrise').map((prayer) => (
          <fieldset key={prayer} data-prayer-row={prayer} className="min-w-0 rounded-xl border border-subtle p-3">
            <legend className="px-2 font-semibold">{PRAYER_LABELS[prayer][uiLang]}</legend>
            <label>
              <input
                type="checkbox"
                checked={draft.notifications.enabledPrayers[prayer]}
                onChange={(event) =>
                  setDraft({
                    ...draft,
                    notifications: {
                      ...draft.notifications,
                      enabledPrayers: {
                        ...draft.notifications.enabledPrayers,
                        [prayer]: event.target.checked,
                      },
                    },
                  })
                }
              />{' '}
              {t('settingsEnabled')}
            </label>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label>
                {t('athanPreReminderLabel')}
                <input
                  type="number"
                  min={0}
                  max={180}
                  className={field}
                  value={draft.notifications.preReminderByPrayer?.[prayer] ?? draft.notifications.preReminderMinutes}
                  onChange={(event) =>
                    setDraft({
                      ...draft,
                      notifications: {
                        ...draft.notifications,
                        preReminderByPrayer: {
                          ...draft.notifications.preReminderByPrayer,
                          [prayer]: Number(event.target.value),
                        },
                      },
                    })
                  }
                />
              </label>
              <label>
                {t('notificationSound')}
                <select
                  data-prayer-sound={prayer}
                  className={field}
                  value={draft.audio.prayerSounds?.[prayer] ?? ''}
                  onChange={(event) =>
                    setDraft({
                      ...draft,
                      audio: {
                        ...draft.audio,
                        prayerSounds: {
                          ...draft.audio.prayerSounds,
                          [prayer]: (event.target.value || undefined) as
                            | AthanSettings['audio']['soundPreset']
                            | undefined,
                        },
                      },
                    })
                  }
                >
                  {soundOptions}
                </select>
              </label>
            </div>
          </fieldset>
        ))}
        <label className="block">
          <input
            type="checkbox"
            checked={draft.audio.enabled && !draft.audio.muted}
            onChange={(event) =>
              setDraft({
                ...draft,
                audio: { ...draft.audio, enabled: event.target.checked, muted: !event.target.checked },
              })
            }
          />{' '}
          {t('athanUnmuteAudio')}
        </label>
        <label className="block">
          {t('athanVolumeLabel')}
          <input
            className="block w-full"
            type="range"
            min={0}
            max={1}
            step={0.05}
            value={draft.audio.volume}
            onChange={(event) =>
              setDraft({ ...draft, audio: { ...draft.audio, volume: Number(event.target.value) } })
            }
          />
        </label>
        {/* KEY-603: what may reach you during focus mode, for prayer times and every other source, is in Settings > Notifications. */}
        <p data-prayer-focus-moved className="text-xs text-muted">
          {t('notificationPrefsMoved')}
        </p>
        <h3 className="font-semibold">{t('notificationDhikr')}</h3>
        {reminders.map((reminder) => (
          <fieldset
            key={reminder.id}
            data-dhikr-row={reminder.id}
            className="min-w-0 space-y-2 rounded-xl border border-subtle p-3"
          >
            <legend className="px-2">{dhikrTitle(reminder)}</legend>
            <label>
              <input
                type="checkbox"
                checked={reminder.enabled}
                onChange={(event) => changeReminder(reminder.id, { enabled: event.target.checked })}
              />{' '}
              {t('settingsEnabled')}
            </label>
            {reminder.kind === 'custom' && (
              <label className="block">
                {t('notificationTitle')}
                <input
                  maxLength={200}
                  dir="auto"
                  className={field}
                  value={reminder.title}
                  onChange={(event) => changeReminder(reminder.id, { title: event.target.value })}
                />
              </label>
            )}
            <label className="block">
              {t('notificationTime')}
              <select
                className={field}
                value={reminder.prayer ?? ''}
                onChange={(event) =>
                  changeReminder(reminder.id, { prayer: (event.target.value || null) as PrayerName | null })
                }
              >
                <option value="">{t('notificationFixed')}</option>
                {PRAYERS.filter((prayer) => prayer !== 'sunrise').map((prayer) => (
                  <option key={prayer} value={prayer}>
                    {PRAYER_LABELS[prayer][uiLang]}
                  </option>
                ))}
              </select>
            </label>
            {reminder.prayer ? (
              <label className="block">
                {t('notificationOffset')}
                <input
                  required
                  type="number"
                  min={-720}
                  max={720}
                  className={field}
                  value={reminder.offsetMinutes}
                  onChange={(event) =>
                    changeReminder(reminder.id, { offsetMinutes: Number(event.target.value) })
                  }
                />
              </label>
            ) : (
              <label className="block">
                {t('notificationFixed')}
                <input
                  required
                  type="time"
                  className={field}
                  value={reminder.time}
                  onChange={(event) => changeReminder(reminder.id, { time: event.target.value })}
                />
              </label>
            )}
            {reminder.kind === 'custom' && (
              <Button
                type="button"
                variant="ghost"
                onClick={() =>
                  setDraft({ ...draft, dhikrReminders: reminders.filter((item) => item.id !== reminder.id) })
                }
              >
                {t('notificationRemove')}
              </Button>
            )}
          </fieldset>
        ))}
        <Button
          type="button"
          data-notification-add-custom
          variant="secondary"
          disabled={reminders.length >= 60}
          onClick={() =>
            setDraft({
              ...draft,
              dhikrReminders: [
                ...reminders,
                {
                  id: crypto.randomUUID(),
                  kind: 'custom',
                  title: '',
                  enabled: false,
                  time: '12:00',
                  prayer: null,
                  offsetMinutes: 0,
                },
              ],
            })
          }
        >
          {t('notificationAddCustom')}
        </Button>
      </fieldset>
      {failed && (
        <p role="alert" className="text-sm text-danger">
          {t('studyActionFailed')}
        </p>
      )}
      <Button type="submit" data-notification-save disabled={busy}>
        {t('save')}
      </Button>
    </form>
  );
}
