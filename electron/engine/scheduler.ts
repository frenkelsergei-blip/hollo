import { AutomationRule, ChatMessage, HolloAppState } from '../types';
import { extensions, myDay } from '../extensions';
import { getStore } from '../store';
import { executeConnectorAction, getAllConnectors } from '../connectors/registry';
import { routeAndExecute } from './modelRouter';
import { extractAndStripActions } from './actionExecutor';
import { getTodayBrief } from './morning';
import { clearWidgetCache, getWidgetData } from './widgetData';
import { fetchFeedsDigest, readXProfile } from '../connectors/builtin/feeds';
import { lastDue, recordRun } from './automationSchedule';
import { addNote, helperBadge } from './helpers';
import { featureMode } from './capabilities';
import { BUILTIN_PLUGINS, pluginActive } from './plugins';
import { listMeetings } from './meetings';
import { selectBriefCodingJobs, selectBriefMeetingActions } from './briefFacts';
import { resolveRoutineConnectors } from './routineContext';

/** The morning brief automation: delivered from today's brief (one brief a day, one voice). */
export function isMorningBriefRule(rule: AutomationRule): boolean {
  if (rule.kind === 'morning_brief') return true;
  // Older saved states have earlier wordings and connector lists for the built-in brief rule.
  // Matching them exactly made the 08:00 brief fall back to a generic prompt.
  return rule.id === 'auto-1' && /\bmorning brief\b/i.test(rule.promptTemplate);
}

export { cronMatches } from './automationSchedule';

// ---------- Running an automation ----------

const BRIEFINGS_ID = 'conv-briefings';

async function gatherContext(rule: AutomationRule): Promise<{ blocks: string[]; privateData: boolean }> {
  const state = getStore().getState();
  const blocks: string[] = [];
  const text = `${rule.name} ${rule.description || ''} ${rule.promptTemplate}`;
  const allConnectors = getAllConnectors();
  const spaceLabels: Record<string, string> = {};
  const availableIds = new Set<string>(['calendar']);
  if (state.connectorEnabled.weather !== false) availableIds.add('weather');
  if (state.connectorEnabled.web_search !== false) availableIds.add('web_search');
  if (state.connectorEnabled.feeds) availableIds.add('feeds');
  if ((state.profile?.teams?.length || 0) > 0 || state.connectorEnabled.sports !== false) availableIds.add('sports');
  const builtinOn = (id: string) => {
    const manifest = BUILTIN_PLUGINS.find((p) => p.id === id);
    return Boolean(manifest && pluginActive(state, manifest));
  };
  const discoverOn = builtinOn('discover');
  const meetingsOn = builtinOn('meetings');
  const projectsOn = builtinOn('projects');
  if (discoverOn) availableIds.add('discover');
  if (meetingsOn) availableIds.add('meetings');
  if (projectsOn) availableIds.add('projects');
  for (const { connector } of allConnectors) {
    if (connector.id.startsWith('data-')) {
      availableIds.add(connector.id);
      spaceLabels[connector.id] = connector.name;
    }
  }

  const chosen = resolveRoutineConnectors(text, rule.connectorIds || [], availableIds, spaceLabels);
  const wants = (id: string) => chosen.includes(id);

  if (wants('weather') && state.connectorEnabled.weather !== false) {
    const w = await executeConnectorAction('weather', 'get_weather', {}).catch(() => null);
    if (w?.ok) blocks.push(`Live Weather: ${w.summary}`);
  }
  // Calendar (built-in Hollo calendar + any extension myDay source)
  const calendarIds = extensions().filter((x) => x.myDay).flatMap((x) => (x.connectors || []).map((c) => c.id));
  if (chosen.some((id) => id === 'calendar' || calendarIds.includes(id))) {
    const day = await myDay(state, true);
    if (day) {
      blocks.push(
        `${day.source} (${day.live ? 'live' : 'NOT CONNECTED — cached data, say so'}):\n` +
          `Their events: ${day.events.slice(0, 12).map((e) => `${e.date || 'today'} ${e.time || ''} ${e.title}`).join('; ') || 'none'}\n` +
          `Their open tasks today${day.note ? ` (${day.note})` : ''}: ${day.tasks.slice(0, 12).map((t) => t.title).join('; ') || 'none'}`
      );
    }
  }
  if (wants('meetings') && meetingsOn) {
    const recent = listMeetings(6);
    const actions = selectBriefMeetingActions(recent);
    const titles = recent.slice(0, 5).map((m) => `${m.title} (${new Date(m.startedAt).toLocaleDateString()})`);
    if (titles.length || actions.length) {
      blocks.push(
        `Recent Meetings:\n` +
          (titles.length ? `- Meetings: ${titles.join('; ')}\n` : '') +
          (actions.length ? `- Open action items: ${actions.join('; ')}` : '')
      );
    }
  }
  if (wants('projects') && projectsOn) {
    const jobs = selectBriefCodingJobs(state.codingJobs || []);
    const listRes = await executeConnectorAction('projects', 'list_projects', {}).catch(() => null);
    const lines: string[] = [];
    if (listRes?.ok && listRes.summary) lines.push(listRes.summary);
    if (jobs.length) lines.push(`Recent coding jobs: ${jobs.join('; ')}`);
    if (lines.length) blocks.push(`Projects:\n${lines.join('\n')}`);
  }
  if (wants('discover') && discoverOn) {
    const disc = await executeConnectorAction('discover', 'get_stories', { limit: 8 }).catch(() => null);
    if (disc?.ok && disc.summary) blocks.push(`Discover feed:\n${disc.summary}`);
  }
  if (wants('web_search') && state.connectorEnabled.web_search !== false) {
    const r = await executeConnectorAction('web_search', 'search', { query: rule.promptTemplate }).catch(() => null);
    const data = r?.ok ? (r.data as { formatted?: string }) : null;
    if (data?.formatted) blocks.push(`Live Web Search Results (cite like [1]):\n${data.formatted}`);
  }
  if (wants('sports')) {
    const result = await getWidgetData('sports_next');
    if (result.ok && result.data) {
      blocks.push(`Upcoming matches for followed teams: ${JSON.stringify(result.data)}`);
    }
  }
  let privateData = false;
  if (wants('feeds')) {
    const items = state.connectorEnabled.feeds ? await fetchFeedsDigest(state.connectorConfigs.feeds || {}) : [];
    privateData = items.some((item) => item.source === 'x');
    blocks.push(`Items from followed feeds: ${items.length
      ? items.slice(0, 12).map((item) => `\n- ${item.source}: ${item.title}${item.published ? ` (published ${item.published})` : ''} <${item.url}>`).join('')
      : 'none available'}`);
  }
  // Installed Space / data apps (`data-<id>`): list latest records automatically
  for (const id of chosen) {
    if (!id.startsWith('data-')) continue;
    const res = await executeConnectorAction(id, 'list', { limit: 20 }).catch(() => null);
    if (res?.ok && (res.summary || res.data)) {
      const label = spaceLabels[id] || id.replace(/^data-/, '');
      const detail = res.summary || JSON.stringify(res.data).slice(0, 1200);
      blocks.push(`App data (${label}):\n${detail}`);
    }
  }
  return { blocks, privateData };
}

interface AutomationResult {
  ok: boolean;
  output?: string;
  error?: string;
  rule?: AutomationRule;
}

const readingX = new Set<string>();

async function checkXProfile(rule: AutomationRule, profile: NonNullable<AutomationRule['xProfile']>, manual?: boolean): Promise<AutomationResult> {
  const store = getStore();
  const state = store.getState();
  if (!state.connectorEnabled.feeds || !state.connectorConfigs.feeds?.useSignedInX) {
    return { ok: false, error: profile.hebrew ? 'יש להתחבר ל-X ולהפעיל קריאה מהחשבון בחיבורי הפידים.'
      : 'Sign in to X and enable signed-in X reads in Feeds.' };
  }
  if (readingX.has(rule.id)) return { ok: false, error: 'This X profile is already being checked.' };
  readingX.add(rule.id);
  const wasEnabled = rule.enabled;
  const watched = profile.handles?.length ? profile.handles : [profile.handle];
  try {
    type ParsedPost = { title: string; url: string; author: string; published?: string; excerpt?: string; thumb?: string; id: bigint; time: number; handle: string };
    const allPosts: ParsedPost[] = [];
    const fresh: ParsedPost[] = [];
    const nextLatestIds: Record<string, string> = { ...(profile.latestPostIds || {}) };
    const failedHandles: string[] = [];

    for (const h of watched) {
      const items = await readXProfile(h).catch(() => []);
      const key = h.toLowerCase();
      const prevStr = nextLatestIds[key] ?? (key === profile.handle.toLowerCase() ? profile.latestPostId : undefined) ?? '0';
      const latestKnown = /^\d+$/.test(prevStr) ? BigInt(prevStr) : 0n;
      const posts = items.flatMap((item) => {
        const id = item.url.match(/\/status\/(\d+)$/)?.[1];
        return id && item.published && Number.isFinite(Date.parse(item.published))
          ? [{ ...item, author: item.author || `@${h}`, id: BigInt(id), time: Date.parse(item.published), handle: h }] : [];
      }).sort((a, b) => a.id > b.id ? -1 : a.id < b.id ? 1 : 0);
      if (!posts.length) {
        failedHandles.push(h);
        continue;
      }
      if (posts[0].id > latestKnown) nextLatestIds[key] = String(posts[0].id);
      for (const p of posts) {
        allPosts.push(p);
        if (p.id > latestKnown && p.time >= profile.since) fresh.push(p);
      }
    }

    allPosts.sort((a, b) => b.time - a.time);
    fresh.sort((a, b) => b.time - a.time);
    const labelTarget = watched.length === 1 ? `@${watched[0]}` : `${watched.length} חשבונות X`;
    const labelTargetEn = watched.length === 1 ? `@${watched[0]}` : `${watched.length} X profiles`;
    const error = !allPosts.length
      ? (profile.hebrew
        ? `לא הצלחתי לקרוא פוסטים מ-${labelTarget}. בדוק את החיבור ואת הגישה לפרופיל.`
        : `Could not read posts from ${labelTargetEn}. Check your X sign-in and profile access.`)
      : undefined;
    const summary = fresh.length
      ? (profile.hebrew
        ? `${fresh.length === 1 ? 'פוסט חדש' : `${fresh.length} פוסטים חדשים`} מ-${watched.length === 1 ? `@${watched[0]}` : [...new Set(fresh.map((p) => `@${p.handle}`))].join(', ')} ב-X.`
        : `${fresh.length} new ${fresh.length === 1 ? 'post' : 'posts'} from ${watched.length === 1 ? `@${watched[0]}` : [...new Set(fresh.map((p) => `@${p.handle}`))].join(', ')} on X.`)
      : profile.hebrew
        ? `אין פוסטים חדשים מ-${labelTarget}.`
        : `No new posts from ${labelTargetEn}.`;
    const postLines = fresh.slice(0, 12).map((post) => {
      const body = (post.excerpt || post.title || '').replace(/\s+/g, ' ').trim();
      const whenStr = post.published
        ? ` (${new Date(post.published).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false })})`
        : '';
      const label = profile.hebrew ? 'פתח ב-X' : 'Open on X';
      const who = watched.length > 1 ? `**@${post.handle}**: ` : '';
      return `- ${who}${body || `@${post.handle}`}${whenStr} — [${label}](${post.url})`;
    }).join('\n');
    const fullOutput = fresh.length ? `${summary}\n\n${postLines}` : summary;
    const timestamp = Date.now();
    let saved = false;
    store.updateState((draft) => {
      const current = draft.automations.find((item) => item.id === rule.id);
      if (!draft.connectorEnabled.feeds || !draft.connectorConfigs.feeds?.useSignedInX ||
        current !== rule || !current.xProfile || current.xProfile.since !== profile.since || (wasEnabled && !current.enabled)) return;
      saved = true;
      current.lastRunAt = timestamp;
      current.lastResult = error ? undefined : fullOutput.slice(0, 1200);
      current.lastError = error;
      recordRun(current, { at: timestamp, ok: !error, output: error ? undefined : fullOutput, error, manual });
      if (allPosts.length) {
        current.xProfile.items = allPosts.slice(0, 24).map(({ title, url, author, published, excerpt, thumb }) => ({ title, url, author, published, excerpt, thumb }));
        current.xProfile.latestPostIds = nextLatestIds;
        const primaryId = nextLatestIds[current.xProfile.handle.toLowerCase()];
        if (primaryId) current.xProfile.latestPostId = primaryId;
      }
      if (fresh.length) {
        const sources = fresh.map((post, index) => ({
          title: post.title || `@${post.handle} · ${index + 1}`,
          url: post.url,
        }));
        saveBriefing(draft, rule.name, fullOutput, timestamp, { sources });
      }
    });
    if (!saved || error) return { ok: false, error };
    clearWidgetCache();
    return { ok: true, output: fullOutput, rule: fresh.length ? rule : undefined };
  } finally {
    readingX.delete(rule.id);
  }
}

function saveBriefing(draft: HolloAppState, name: string, output: string, timestamp: number, details: Pick<ChatMessage, 'routing' | 'sources' | 'helperReport'>) {
  let conv = draft.conversations.find((c) => c.id === BRIEFINGS_ID);
  if (!conv) {
    conv = { id: BRIEFINGS_ID, title: 'Briefings & automations', createdAt: timestamp, updatedAt: timestamp, messages: [] };
    draft.conversations.push(conv);
  }
  conv.messages.push({ id: `msg-auto-${crypto.randomUUID()}`, role: 'assistant', content: `**${name}**

${output}`, timestamp, ...details });
  conv.messages = conv.messages.slice(-60);
  conv.updatedAt = timestamp;
}

export async function runAutomationRule(ruleId: string, opts: { manual?: boolean } = {}): Promise<AutomationResult> {
  const store = getStore();
  const rule = store.getState().automations.find((a) => a.id === ruleId);
  if (!rule) return { ok: false, error: 'Automation not found' };
  if (rule.xProfile) return checkXProfile(rule, rule.xProfile, opts.manual);

  let output: string;
  let routing: ChatMessage['routing'];
  let usedOfflineFallback = false;
  try {
  if (isMorningBriefRule(rule)) {
    const brief = await getTodayBrief();
    const linkLines = brief.links?.length
      ? `\n\n**${brief.lang === 'he' ? 'כתבות מומלצות' : 'Worth reading'}:**\n${brief.links.map((l) => `- [${l.title}](${l.url})`).join('\n')}`
      : '';
    output = `${brief.text}${linkLines}`;
  } else {
    const { blocks, privateData } = await gatherContext(rule);
    const result = await routeAndExecute(rule.promptTemplate, [], store.getState(), {
      overrideModelId: rule.preferredModelId,
      voiceMode: true,
      privateData,
      extraSystemContext: [
        `You are running the user's automation "${rule.name}" (${rule.description}). Produce the result directly — it will be shown as a notification and read aloud. No action tags.`,
        ...blocks,
      ].join('\n\n'),
    });
    output = extractAndStripActions(result.text).cleanText || result.text;
    routing = result.routing;
    usedOfflineFallback = result.usedOfflineFallback;
  }
  } catch (err) {
    // A failure is part of the rule's history too, not only a line in the console
    const error = err instanceof Error ? err.message : String(err);
    store.updateState((d) => {
      const r = d.automations.find((x) => x.id === ruleId);
      if (r) {
        r.lastError = error.slice(0, 600);
        recordRun(r, { at: Date.now(), ok: false, error, manual: opts.manual });
      }
    });
    throw err;
  }

  if (store.getState().automations.find((item) => item.id === ruleId) !== rule) {
    return { ok: false, error: 'The rule changed while running. Run it again with the current settings.' };
  }
  store.updateState((d) => {
    const r = d.automations.find((x) => x.id === ruleId);
    if (!r) return;
    if (usedOfflineFallback) {
      // No model answered: record the error, but don't file the fallback text as a briefing and
      // don't mark the slot as done, so the scheduler tries again
      r.lastError = output.slice(0, 600);
      recordRun(r, { at: Date.now(), ok: false, error: output, manual: opts.manual });
      return;
    }
    r.lastRunAt = Date.now();
    r.lastResult = output.slice(0, 1200);
    r.lastError = undefined;
    const model = routing?.selectedModel;
    recordRun(r, { at: r.lastRunAt, ok: true, output, model: model ? model.displayName || model.modelName : undefined, manual: opts.manual });
    // A routine a helper runs (Pixel's morning AI news) is its report: in its name, and in its notebook
    const helper = rule.helperId ? (d.helpers || []).find((h) => h.id === rule.helperId) : undefined;
    let helperReport: ChatMessage['helperReport'];
    if (helper) {
      const at = Date.now();
      helper.lastReport = { at, jobId: rule.id, jobTitle: rule.name, summary: output.slice(0, 600) };
      addNote(helper, output.split('\n').find((l) => l.trim())?.slice(0, 200), at);
      helperReport = { ...helper.lastReport, ...helperBadge(helper), status: 'reported' };
    }
    saveBriefing(d, helper ? `${helper.name} · ${rule.name}` : rule.name, output, Date.now(), { routing, helperReport });
  });
  return { ok: !usedOfflineFallback, output, rule, error: usedOfflineFallback ? output : undefined };
}

// ---------- Scheduler loop ----------

export { lastDue } from './automationSchedule';

let timer: NodeJS.Timeout | null = null;
const running = new Set<string>();
/** Failed attempts per rule and slot: retried every 10 minutes, at most 3 times */
const failedSlots = new Map<string, { count: number; at: number }>();

export function startScheduler(onResult: (rule: AutomationRule, output: string) => void, onChange?: () => void): void {
  if (timer) return;
  const tick = async () => {
    const now = new Date();
    const state = getStore().getState();
    for (const rule of state.automations) {
      // Settings → Features: the morning brief belongs to Today, a helper's routine to Helpers
      const feature = isMorningBriefRule(rule) ? 'today' : rule.helperId ? 'helpers' : 'routines';
      if (featureMode(state.capabilities, feature) === 'off') continue;
      if (rule.xProfile && !(state.connectorEnabled.feeds && state.connectorConfigs.feeds?.useSignedInX)) continue;
      if (!rule.enabled || rule.trigger !== 'schedule' || !rule.schedule) continue;
      // The latest time it should have run in the last 3 hours — so a Mac that was asleep or
      // an Hollo that was closed at 08:00 still delivers the 08:00 brief when it comes back
      const due = lastDue(rule.schedule, now, 180);
      if (due === null || (rule.startsAt && due < Math.floor(rule.startsAt / 60000) * 60000)) continue;
      if (rule.lastRunAt && rule.lastRunAt >= due) continue; // already ran for this slot
      if (running.has(rule.id)) continue;
      const slot = `${rule.id}@${due}`;
      const failed = failedSlots.get(slot);
      if (failed && (failed.count >= 3 || Date.now() - failed.at < 10 * 60_000)) continue;
      running.add(rule.id);
      runAutomationRule(rule.id)
        .then((res) => {
          if (res.ok && res.output && res.rule) {
            failedSlots.delete(slot);
            onResult(res.rule, res.output);
          } else {
            failedSlots.set(slot, { count: (failed?.count || 0) + 1, at: Date.now() });
            onChange?.();
          }
        })
        .catch((err) => {
          failedSlots.set(slot, { count: (failed?.count || 0) + 1, at: Date.now() });
          console.error('[Hollo scheduler]', rule.name, err);
        })
        .finally(() => running.delete(rule.id));
    }
  };
  // check twice a minute so a run is never missed
  timer = setInterval(() => void tick(), 30000);
  void tick();
}

export function stopScheduler(): void {
  if (timer) clearInterval(timer);
  timer = null;
}
