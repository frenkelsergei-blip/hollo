/**
 * The morning brief: written once a day, early, by a local model (it reads your messages),
 * then spoken the first time you talk to Hollo that morning — or at the scheduled brief time
 * if you're at the Mac.
 */
import { DailyBrief } from '../types';
import { briefFacts } from './helpers';
import { getStore } from '../store';
import { executeConnectorAction } from '../connectors/registry';
import { routeAndExecute } from './modelRouter';
import { extractAndStripActions } from './actionExecutor';
import { myDay } from '../extensions';
import { isRelevant } from './relevance';
import { mailNeedsYou } from './mailTriage';
import { assistantNameOf, userLabel, userNameOf } from './persona';
import { getWidgetData } from './widgetData';
import { cachedRecommendations, userWritesHebrew } from './recommendations';
import { morningSportsHighlights } from '../connectors/builtin/sports';
import { searchGoogleNewsRss } from '../connectors/builtin/webSearch';
import { dropAlreadyTold, rememberTold, selectBriefCodingJobs, selectBriefGroupItems, selectBriefMeetingActions, splitBriefMatches } from './briefFacts';
import { BUILTIN_PLUGINS, pluginActive } from './plugins';
import { listMeetings } from './meetings';

export function localDay(d = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function minutesOf(t: string | undefined, fallback: number): number {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(t || '').trim());
  return m ? Number(m[1]) * 60 + Number(m[2]) : fallback;
}

/** Morning = from your wake time (default 06:00) until 13:00. */
export function isMorning(now = new Date()): boolean {
  const wake = minutesOf(getStore().getState().profile.wakeTime, 6 * 60);
  const cur = now.getHours() * 60 + now.getMinutes();
  return cur >= wake && cur < 13 * 60;
}

/** Should the next conversation start with today's brief? */
export function briefDue(): boolean {
  const b = getStore().getState().dailyBrief;
  return isMorning() && !(b && b.date === localDay() && b.spokenAt);
}

export function markBriefSpoken(): void {
  getStore().updateState((d) => {
    if (d.dailyBrief && d.dailyBrief.date === localDay()) d.dailyBrief.spokenAt = Date.now();
  });
}

/** Everything the brief can mention, as plain facts. Includes private message metadata → local model only. */
async function gatherFacts(): Promise<{ facts: string[]; plain: { he: string[]; en: string[] }; links: Array<{ title: string; url: string }>; told: string[] }> {
  const state = getStore().getState();
  const today = localDay();
  const tomorrow = localDay(new Date(Date.now() + 86400000));
  const facts: string[] = [];
  const he: string[] = [];
  const en: string[] = [];
  const links: Array<{ title: string; url: string }> = [];
  // News (results, headlines, picks) goes into one brief only: what an earlier morning told is left out.
  // Your day, reminders, who waits for you and upcoming games are not news, and stay.
  const told: string[] = [];
  const notToldYet = <T,>(list: T[], text: (i: T) => string = (i) => String(i)): T[] => dropAlreadyTold(list, state.briefTold, today, text);

  // Suggestions take a model call (often a minute with a cold local model): the brief uses the
  // ones already computed and never waits for them
  const recs = cachedRecommendations();
  const [weather, day, sportsRes, newsRes, recentSportsAll, aiNewsAll] = await Promise.all([
    // your city from your profile; without it the weather connector guesses from the internet address,
    // which in Israel is usually Tel Aviv
    state.connectorEnabled.weather !== false ? executeConnectorAction('weather', 'get_weather', { city: state.profile?.city?.trim() || undefined }).catch(() => null) : null,
    myDay(state, true),
    getWidgetData('sports_next', {}).catch(() => null),
    getWidgetData('news', {}).catch(() => null),
    morningSportsHighlights(state.profile?.teams || []).catch(() => [] as string[]),
    searchGoogleNewsRss('AI artificial intelligence OpenAI Anthropic Gemini', 4, 2).catch(() => []),
  ]);

  if (weather?.ok) facts.push(`Weather: ${weather.summary}`);
  const recentSports = notToldYet(recentSportsAll);
  const aiNews = notToldYet(aiNewsAll, (a) => a.title);

  const fresh = getStore().getState();
  if (day) {
    const todayEvents = day.events.filter((e) => !e.date || e.date === today);
    const tomorrowEvents = day.events.filter((e) => e.date === tomorrow);
    const openTasks = day.tasks;
    if (!day.live) facts.push(`${day.source} is not connected right now — the calendar below may be out of date.`);
    facts.push(`Their calendar today: ${todayEvents.map((e) => `${e.time || ''} ${e.title}`.trim()).join('; ') || 'nothing'}`);
    if (tomorrowEvents.length) facts.push(`Tomorrow: ${tomorrowEvents.slice(0, 4).map((e) => `${e.time || ''} ${e.title}`.trim()).join('; ')}`);
    facts.push(`Their tasks today${day.note ? ` (${day.note})` : ''}: ${openTasks.slice(0, 8).map((t) => t.title).join('; ') || 'none'}`);
    he.push(todayEvents.length ? `ביומן היום: ${todayEvents.slice(0, 3).map((e) => `${e.title}${e.time ? ` ב-${e.time}` : ''}`).join(', ')}.` : 'אין לך היום כלום ביומן.');
    en.push(todayEvents.length ? `On your calendar today: ${todayEvents.slice(0, 3).map((e) => `${e.title}${e.time ? ` at ${e.time}` : ''}`).join(', ')}.` : 'Nothing on your calendar today.');
    if (openTasks.length) {
      he.push(`משימות שלך: ${openTasks.slice(0, 3).map((t) => t.title).join(', ')}.`);
      en.push(`Your tasks: ${openTasks.slice(0, 3).map((t) => t.title).join(', ')}.`);
    }
  }

  // Messages: who waits for you, what came up in your groups (names only — never message text)
  const items = (fresh.inbox?.items || []).filter((i) => isRelevant(i));
  const waiting = items.filter((i) => i.kind === 'reply_nudge');
  const groupDates = items.filter((i) => i.kind === 'group_event' || i.kind === 'group_note');
  const picks = notToldYet(items.filter((i) => i.kind === 'pick'), (i) => i.title);
  if (waiting.length) {
    facts.push(`Waiting for his reply: ${waiting.slice(0, 5).map((i) => i.chatName).join(', ')}`);
    he.push(`מחכים לתשובה ממך: ${waiting.slice(0, 3).map((i) => i.chatName).join(', ')}.`);
    en.push(`Waiting for your reply: ${waiting.slice(0, 3).map((i) => i.chatName).join(', ')}.`);
  }
  const mail = fresh.privacy?.mailInbox ? mailNeedsYou(fresh.mailInbox?.items || []) : [];
  if (mail.length) facts.push(`Emails that need him (sender: what is needed): ${mail.slice(0, 4).map((m) => `${m.from}: ${m.why || m.subject}`).join('; ')}`);
  const timelyGroupNotes = selectBriefGroupItems(groupDates);
  if (timelyGroupNotes.length) facts.push(`From his groups (strictly respect the day/date label): ${timelyGroupNotes.join('; ')}`);
  if (picks.length) {
    facts.push(`Deals/news picked for him: ${picks.slice(0, 3).map((i) => i.title).join('; ')}`);
    told.push(...picks.slice(0, 3).map((i) => i.title));
  }

  const pk = (fresh.packages || []).filter((p) => !p.delivered && p.lastEventAt > Date.now() - 36 * 3600_000);
  if (pk.length) facts.push(`Package updates: ${pk.slice(0, 3).map((p) => `${p.label || p.number}: ${p.status}`).join('; ')}`);

  // Meetings & Projects: surface recent action items and active/recent coding jobs when those apps are active
  const meetingsManifest = BUILTIN_PLUGINS.find((p) => p.id === 'meetings');
  if (meetingsManifest && pluginActive(fresh, meetingsManifest)) {
    const meetingActions = selectBriefMeetingActions(listMeetings(6));
    if (meetingActions.length) {
      facts.push(`Action items from recent meetings: ${meetingActions.join('; ')}`);
      he.push(`מפגישות אחרונות: ${meetingActions.slice(0, 2).join(', ')}.`);
      en.push(`From recent meetings: ${meetingActions.slice(0, 2).join(', ')}.`);
    }
  }
  const projectsManifest = BUILTIN_PLUGINS.find((p) => p.id === 'projects');
  if (projectsManifest && pluginActive(fresh, projectsManifest)) {
    const jobNotes = selectBriefCodingJobs(fresh.codingJobs || []);
    if (jobNotes.length) {
      facts.push(`Project coding jobs: ${jobNotes.join('; ')}`);
      he.push(`פרויקטים: ${jobNotes[0]}.`);
      en.push(`Projects: ${jobNotes[0]}.`);
    }
  }

  const matches = ((sportsRes?.ok ? sportsRes.data : []) as Array<{ team: string; title: string; when: string }>) || [];
  const { todayList, tomorrowList } = splitBriefMatches(matches);
  if (todayList.length) {
    facts.push(`His teams playing TODAY: ${todayList.map((m) => `${m.title} at ${m.hm} today`).join('; ')}`);
    he.push(`משחק היום: ${todayList[0].title} ב-${todayList[0].hm}.`);
    en.push(`Playing today: ${todayList[0].title} at ${todayList[0].hm}.`);
  }
  if (tomorrowList.length) {
    facts.push(`His teams playing TOMORROW (NOT today — if you mention this, you MUST say tomorrow / ${tomorrowList[0].weekday}, NEVER today): ${tomorrowList.map((m) => `${m.title} tomorrow (${m.weekday}) at ${m.hm}`).join('; ')}`);
    if (!todayList.length) {
      he.push(`מחר משחק: ${tomorrowList[0].title} ב-${tomorrowList[0].hm}.`);
      en.push(`Tomorrow: ${tomorrowList[0].title} at ${tomorrowList[0].hm}.`);
    }
  }

  if (recentSports.length) {
    facts.push(`Recent sports results (last 36h, not told before): ${recentSports.join('; ')}`);
    told.push(...recentSports);
    he.push(`תוצאות ספורט אחרונות: ${recentSports[0]}.`);
    en.push(`Recent sports: ${recentSports[0]}.`);
  }

  const headlines = notToldYet(((newsRes?.ok ? newsRes.data : []) as Array<{ title: string; url?: string }>) || [], (h) => h.title);
  if (headlines.length) {
    facts.push(`Top headlines: ${headlines.slice(0, 3).map((h) => h.title).join(' | ')}`);
    told.push(...headlines.slice(0, 3).map((h) => h.title));
    for (const h of headlines.slice(0, 2)) if (h.url) links.push({ title: h.title, url: h.url });
  }
  if (aiNews.length) {
    facts.push(`AI & tech news: ${aiNews.slice(0, 3).map((a) => a.title).join(' | ')}`);
    told.push(...aiNews.slice(0, 3).map((a) => a.title));
    for (const a of aiNews.slice(0, 3)) if (a.url) links.push({ title: a.title, url: a.url });
  }
  // What your helpers found (Zip, Moss…): Hollo passes it on in the brief
  const fromHelpers = briefFacts(fresh.helpers || []);
  if (fromHelpers.length) facts.push(`From his helpers (say the helper's name): ${fromHelpers.join('; ')}`);
  if (recs?.items?.length) facts.push(`Suggestions for him today: ${recs.items.slice(0, 2).map((r) => `${r.title} — ${r.why}`).join('; ')}`);

  return { facts, plain: { he, en }, links: links.slice(0, 5), told };
}

let inflight: Promise<DailyBrief> | null = null;

/** Today's brief: the one already written, or a new one. */
export function getTodayBrief(force = false): Promise<DailyBrief> {
  const b = getStore().getState().dailyBrief;
  if (!force && b && b.date === localDay() && b.text) return Promise.resolve(b);
  if (inflight) return inflight;
  inflight = (async () => {
    const state = getStore().getState();
    const he = userWritesHebrew();
    const name = (he ? state.persona?.addressAsHe?.trim() : '') || userNameOf(state);
    const { facts, plain, links, told } = await gatherFacts();
    const greeting = he ? (name ? `בוקר טוב ${name}.` : 'בוקר טוב.') : name ? `Good morning, ${name}.` : 'Good morning.';
    let text = '';
    try {
      const res = await routeAndExecute(
        'Write my morning brief.',
        [],
        state,
        {
          voiceMode: true,
          privateData: true, // it mentions who wrote to him — stays on local models
          extraSystemContext: [
            `You are ${assistantNameOf(state)}, ${userLabel(state)}'s personal assistant, speaking his morning brief out loud. Language: ${he ? 'Hebrew (address him in masculine)' : 'English'}.`,
            `Start with "${greeting}" Then, in natural spoken sentences (no lists, no markdown, no emoji), 80–140 words:`,
            'the weather in one short line; what is HIS today (calendar, tasks); who is waiting for his reply or LinkedIn job alerts if any; recent sports results or upcoming team match if any; one or two AI or top news headlines worth knowing; end with one helpful suggestion or question.',
            'Use only the facts below. Skip anything that is empty. Every news item below is new to him: do not bring up results or news from earlier days that are not listed. Never mention other family members’ routines. No action tags.',
            'DATE ACCURACY (strict): Never say a tomorrow game, event, or task happens today. Only items explicitly marked TODAY happen today; for anything marked TOMORROW, always say "tomorrow" (or the weekday).',
            `Today is ${new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}.`,
            'FACTS:',
            ...facts.map((f) => `- ${f}`),
          ].join('\n'),
        }
      );
      if (!res.usedOfflineFallback) text = extractAndStripActions(res.text).cleanText.trim();
    } catch (err) {
      console.warn('[Hollo morning] local model brief failed', err);
    }
    // No local model answered: still give a short, factual brief
    if (!text || text.length < 30) text = [greeting, ...(he ? plain.he : plain.en)].join(' ');
    const brief: DailyBrief = { date: localDay(), text, at: Date.now(), lang: he ? 'he' : 'en', ...(links.length ? { links } : {}) };
    getStore().updateState((d) => {
      d.dailyBrief = { ...brief, spokenAt: d.dailyBrief?.date === brief.date ? d.dailyBrief.spokenAt : undefined };
      d.briefTold = rememberTold(d.briefTold, told, brief.date);
    });
    return getStore().getState().dailyBrief as DailyBrief;
  })().finally(() => {
    inflight = null;
  });
  return inflight;
}

let timer: NodeJS.Timeout | null = null;

/** Writes the brief soon after you wake up, so it's ready the moment you say good morning. */
export function startMorningBrief(onReady: (b: DailyBrief) => void): void {
  if (timer) return;
  const tick = () => {
    const b = getStore().getState().dailyBrief;
    if (!isMorning() || (b && b.date === localDay())) return;
    void getTodayBrief()
      .then(onReady)
      .catch((err) => console.warn('[Hollo morning]', err));
  };
  timer = setInterval(tick, 5 * 60_000);
  setTimeout(tick, 20_000);
}

export function stopMorningBrief(): void {
  if (timer) clearInterval(timer);
  timer = null;
}
