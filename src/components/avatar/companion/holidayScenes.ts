import { useEffect, useMemo, useState } from 'react';
import { HOLIDAYS, homeGuess, type CalendarState } from '../../../../electron/engine/calendar';
import { addDays, dayOfHoliday, guessPrefs, holidaysBetween, sunset } from '../../../../electron/engine/holidays';
import type { AppearanceSettings, CompanionLook } from '../../../types/hollo';
import { localDay } from '../../../utils/brief';

export const HOLIDAY_SCENES = [
  ['christmas', 'Christmas'],
  ['hanukkah', 'Hanukkah'],
  ['purim', 'Purim'],
  ['halloween', 'Halloween'],
  ['passover', 'Passover'],
  ['thanksgiving', 'Thanksgiving'],
  ['rosh-hashanah', 'Rosh Hashanah'],
  ['yom-kippur', 'Yom Kippur'],
  ['sukkot', 'Sukkot'],
  ['simchat-torah', 'Simchat Torah'],
  ['tu-bishvat', 'Tu BiShvat'],
  ['shavuot', 'Shavuot'],
  ['lag-baomer', 'Lag BaOmer'],
  ['yom-haatzmaut', 'Israeli Independence Day'],
  ['tu-bav', 'Tu B’Av'],
  ['remembrance', 'Remembrance and fast days'],
  ['easter', 'Easter'],
  ['ramadan', 'Ramadan'],
  ['eid', 'Eid'],
] as const;

export type HolidaySceneId = typeof HOLIDAY_SCENES[number][0];
export type HolidayScene = { id: HolidaySceneId; candles?: number };
export type ActiveHolidayScene = HolidayScene & { occurrence: string; name: string };
export type HolidayOutfitMode = NonNullable<AppearanceSettings['companionHolidayOutfits']>;
export type NightStyle = NonNullable<AppearanceSettings['companionNightStyle']>;
export type BackdropId = HolidaySceneId | 'night' | 'starfield';

export const NIGHT_STYLES = [
  ['classic', 'Classic'],
  ['moonlit', 'Moonlit hills'],
  ['starfield', 'Starfield'],
] as const;

export function nightStyleOf(appearance?: Partial<AppearanceSettings>): NightStyle {
  return appearance?.companionNightStyle ?? (appearance?.companionNightSky === false ? 'classic' : 'moonlit');
}

export function nightBackdropOf(appearance?: Partial<AppearanceSettings>): BackdropId | undefined {
  const style = nightStyleOf(appearance);
  return style === 'moonlit' ? 'night' : style === 'starfield' ? 'starfield' : undefined;
}

export function holidayBackgroundsOn(appearance?: Partial<AppearanceSettings>): boolean {
  return appearance?.companionHolidayBackgrounds ?? (appearance?.companionHolidays !== 'off');
}

export function holidayOutfitModeOf(appearance?: Partial<AppearanceSettings>): HolidayOutfitMode {
  if (appearance?.companionHolidayOutfits) return appearance.companionHolidayOutfits;
  const legacy = appearance?.companionHolidays;
  return legacy === 'off' || legacy === 'background' ? 'off' : legacy ?? 'ask';
}

const calendarScenes: Partial<Record<string, HolidaySceneId>> = {
  christmas: 'christmas',
  'christmas-eve': 'christmas',
  'orthodox-christmas': 'christmas',
  hanukkah: 'hanukkah',
  purim: 'purim',
  'shushan-purim': 'purim',
  halloween: 'halloween',
  passover: 'passover',
  thanksgiving: 'thanksgiving',
  'rosh-hashanah': 'rosh-hashanah',
  'yom-kippur': 'yom-kippur',
  sukkot: 'sukkot',
  'shemini-atzeret': 'simchat-torah',
  'simchat-torah': 'simchat-torah',
  'tu-bishvat': 'tu-bishvat',
  shavuot: 'shavuot',
  'lag-baomer': 'lag-baomer',
  'yom-haatzmaut': 'yom-haatzmaut',
  'yom-yerushalayim': 'yom-haatzmaut',
  'tu-bav': 'tu-bav',
  'fast-gedaliah': 'remembrance',
  'asara-btevet': 'remembrance',
  'taanit-esther': 'remembrance',
  'yom-hashoah': 'remembrance',
  'yom-hazikaron': 'remembrance',
  'fast-tammuz': 'remembrance',
  'tisha-bav': 'remembrance',
  easter: 'easter',
  'easter-monday': 'easter',
  'orthodox-easter': 'easter',
  ramadan: 'ramadan',
  'laylat-al-qadr': 'ramadan',
  'eid-al-fitr': 'eid',
  'eid-al-adha': 'eid',
};

export function activeHolidayScene(calendar: CalendarState | undefined, now: Date, language: string, zone: string): ActiveHolidayScene | undefined {
  if (calendar?.calendars.some((c) => c.id === HOLIDAYS && !c.shown)) return;
  const day = localDay(now);
  const tomorrow = addDays(day, 1);
  // The calendar can give a local sunset for Israel. In other time zones use 6 pm local time.
  const evening = /^Asia\/(Jerusalem|Tel_Aviv)$/.test(zone)
    ? now >= sunset(32.08, 34.78, day, -now.getTimezoneOffset() / 60)
    : now.getHours() >= 18;
  const home = homeGuess(language, zone, false);
  const prefs = calendar?.holidays ?? guessPrefs(home.language, home.country);
  let ongoing: ActiveHolidayScene | undefined;
  for (const holiday of holidaysBetween(day, tomorrow, prefs)) {
    const id = calendarScenes[holiday.id];
    if (!id) continue;
    const n = dayOfHoliday(holiday, holiday.eve && evening ? tomorrow : day);
    if (n) {
      // Consecutive dates in one observance share the same outfit choice.
      const joined = holiday.id === 'christmas' || holiday.id === 'shushan-purim';
      const first = joined ? addDays(holiday.date, -1) : holiday.date;
      const scene = { id, occurrence: `${id}:${first}`, name: HOLIDAY_SCENES.find(([key]) => key === id)![1],
        ...(id === 'hanukkah' ? { candles: n } : {}) };
      if (holiday.days === 1) return scene;
      ongoing ??= scene;
    }
  }
  return ongoing;
}

export function useHolidayScene(calendar: CalendarState | undefined, enabled: boolean): ActiveHolidayScene | undefined {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    if (!enabled) return;
    const update = () => setNow(new Date());
    update();
    const timer = window.setInterval(update, 60_000);
    window.addEventListener('focus', update);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', update);
    };
  }, [enabled]);
  return useMemo(() => enabled
    ? activeHolidayScene(calendar, now, navigator.language, Intl.DateTimeFormat().resolvedOptions().timeZone)
    : undefined, [calendar, enabled, now]);
}

export function hasHolidayOutfit(id: HolidaySceneId): boolean {
  return id === 'christmas' || id === 'purim' || id === 'halloween';
}

export function holidayOutfitFor(scene: ActiveHolidayScene | undefined, appearance: AppearanceSettings | undefined) {
  if (!scene || !hasHolidayOutfit(scene.id)) return;
  const mode = holidayOutfitModeOf(appearance);
  const choice = appearance?.companionHolidayChoice;
  if (mode === 'full' || (mode === 'ask' && choice?.occurrence === scene.occurrence && choice.wear)) return scene.id;
}

export function holidayLook(look: CompanionLook, id: HolidaySceneId): CompanionLook {
  if (id === 'christmas') {
    return { ...look, head: 'santa', neck: 'none', shirt: 'elf-knit', shirtColor: undefined, shirtText: undefined };
  }
  if (id === 'halloween') {
    return { ...look, head: 'witch', neck: 'cape', capeColor: '#2e203c', face: 'none', lantern: 'paper' };
  }
  if (id === 'purim') {
    return { ...look, neck: 'cape', capeColor: '#764886', face: 'masquerade' };
  }
  return look;
}
