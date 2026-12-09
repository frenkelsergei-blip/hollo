/**
 * Writes the evening summary (engine/evening.ts has the rules and the facts) and hands it to main.ts
 * at your evening time, once a day, to be announced.
 */
import type { DailyBrief, HolloAppState } from '../types';
import { getStore } from '../store';
import { executeConnectorAction } from '../connectors/registry';
import { routeAndExecute } from './modelRouter';
import { extractAndStripActions } from './actionExecutor';
import { myDay } from '../extensions';
import { isRelevant } from './relevance';
import { briefFacts } from './helpers';
import { assistantNameOf, userLabel, userNameOf } from './persona';
import { userWritesHebrew } from './recommendations';
import { mailNeedsYou } from './mailTriage';
import { closingQuestion, eveningDue, eveningFacts, eveningGreeting, localDay, plainSummary } from './evening';

let inflight: Promise<DailyBrief> | null = null;

/** Tonight's summary: the one already written, or a new one. */
export function getEveningSummary(force = false): Promise<DailyBrief> {
  const s = getStore().getState().eveningSummary;
  if (!force && s && s.date === localDay() && s.text) return Promise.resolve(s);
  if (inflight) return inflight;
  inflight = writeSummary().finally(() => {
    inflight = null;
  });
  return inflight;
}

async function writeSummary(): Promise<DailyBrief> {
  const state: HolloAppState = getStore().getState();
  const he = userWritesHebrew();
  const name = (he ? state.persona?.addressAsHe?.trim() : '') || userNameOf(state) || undefined;
  const [weather, day] = await Promise.all([
    state.connectorEnabled.weather !== false ? executeConnectorAction('weather', 'get_weather', {}).catch(() => null) : null,
    myDay(state, true).catch(() => null),
  ]);
  const fresh = getStore().getState();
  const { facts, plain } = eveningFacts({
    now: new Date(),
    he,
    weather: weather?.ok ? weather.summary : undefined,
    calendar: day || undefined,
    reminders: fresh.reminders || [],
    inbox: (fresh.inbox?.items || []).filter((i) => isRelevant(i)),
    helpers: briefFacts(fresh.helpers || [], Date.now(), 14),
    packages: fresh.packages || [],
    mail: fresh.privacy?.mailInbox ? mailNeedsYou(fresh.mailInbox?.items || []) : [],
  });
  const greeting = eveningGreeting(he, name);
  let text = '';
  try {
    const res = await routeAndExecute('Write my evening summary.', [], state, {
      voiceMode: true,
      privateData: true, // it names who is waiting for a reply — stays on local models
      extraSystemContext: [
        `You are ${assistantNameOf(state)}, ${userLabel(state)}'s personal assistant, speaking his evening summary out loud before he winds down. Language: ${he ? 'Hebrew (address him in masculine)' : 'English'}.`,
        `Start with "${greeting}" Then, in calm, natural spoken sentences (no lists, no markdown, no emoji), 60–110 words:`,
        'one line on how the day went (what was on it); what is still open — tasks, and who is waiting for his reply (names only); what tomorrow holds: the first thing and its time, anything to prepare tonight, tomorrow\'s weather in a few words;',
        `end with one short question offering help for tomorrow, like "${closingQuestion(he)}"`,
        'Use only the facts below. Skip anything that is empty. Do not repeat the whole calendar. Never mention other family members’ routines. No action tags.',
        `Today is ${new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}, ${new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}.`,
        'FACTS:',
        ...facts.map((f) => `- ${f}`),
      ].join('\n'),
    });
    if (!res.usedOfflineFallback) text = extractAndStripActions(res.text).cleanText.trim();
  } catch (err) {
    console.warn('[Hollo evening] local model summary failed', err);
  }
  if (!text || text.length < 30) text = plainSummary(he, name, plain);
  const summary: DailyBrief = { date: localDay(), text, at: Date.now(), lang: he ? 'he' : 'en' };
  getStore().updateState((d) => {
    d.eveningSummary = { ...summary, spokenAt: d.eveningSummary?.date === summary.date ? d.eveningSummary.spokenAt : undefined };
  });
  return getStore().getState().eveningSummary as DailyBrief;
}

export function markEveningSpoken(): void {
  getStore().updateState((d) => {
    if (d.eveningSummary && d.eveningSummary.date === localDay()) d.eveningSummary.spokenAt = Date.now();
  });
}

let timer: NodeJS.Timeout | null = null;

/** Writes the summary at your evening time and hands it to onReady once (to be announced). */
export function startEveningSummary(onReady: (s: DailyBrief) => void): void {
  if (timer) return;
  const tick = () => {
    const st = getStore().getState();
    if (!eveningDue(st.profile, st.eveningSummary)) return;
    void getEveningSummary()
      .then(onReady)
      .catch((err) => console.warn('[Hollo evening]', err));
  };
  timer = setInterval(tick, 5 * 60_000);
  setTimeout(tick, 30_000);
}

export function stopEveningSummary(): void {
  if (timer) clearInterval(timer);
  timer = null;
}
