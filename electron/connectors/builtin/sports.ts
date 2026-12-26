/**
 * Live Sports data for Hollo AI, Morning Brief, and Calendar sync.
 * Uses free public JSON endpoints from 365Scores (Israeli Premier League, UEFA Champions League,
 * European football) and ESPN (NBA, major leagues) — no API key required.
 */
import { HolloConnector } from '../types';
import { getStore } from '../../store';
import { addEvents } from '../../calendarHub';
import { localDate, localTime } from '../../engine/calendar';
import { resolveKnownTeam } from '../../engine/teamIntent';

export interface SportGame {
  id: string;
  league: string;
  startMs: number;
  date: string;
  time: string;
  home: string;
  away: string;
  homeScore?: number;
  awayScore?: number;
  status: 'pre' | 'in' | 'post';
  statusText: string;
  venue?: string;
}

export interface StandingRow {
  rank: number;
  team: string;
  played: number;
  gd?: number | string;
  points?: number | string;
  record?: string;
}

interface LeagueSpec {
  id: string;
  name: string;
  aliases: string[];
  source: '365' | 'espn';
  compId365?: number;
  espnSport?: string;
  espnLeague?: string;
  durationMinutes: number;
}

const LEAGUES: LeagueSpec[] = [
  {
    id: 'champions_league',
    name: 'UEFA Champions League',
    aliases: ['champions league', 'ucl', 'uefa champions league', 'ליגת האלופות', 'אלופות'],
    source: '365',
    compId365: 572,
    durationMinutes: 115,
  },
  {
    id: 'israeli_premier_league',
    name: 'Israeli Premier League',
    aliases: ['israeli premier league', 'ligat haal', "ligat ha'al", 'israel', 'isr.1', 'ליגת העל', 'הליגה הישראלית', 'ליגה ישראלית'],
    source: '365',
    compId365: 42,
    durationMinutes: 115,
  },
  {
    id: 'nba',
    name: 'NBA',
    aliases: ['nba', 'basketball', 'אן בי איי', 'נבא'],
    source: 'espn',
    espnSport: 'basketball',
    espnLeague: 'nba',
    durationMinutes: 150,
  },
  {
    id: 'premier_league',
    name: 'Premier League',
    aliases: ['premier league', 'epl', 'eng.1', 'פרמייר ליג', 'הליגה האנגלית'],
    source: '365',
    compId365: 7,
    durationMinutes: 115,
  },
  {
    id: 'la_liga',
    name: 'LaLiga',
    aliases: ['la liga', 'laliga', 'esp.1', 'לה ליגה', 'הליגה הספרדית'],
    source: '365',
    compId365: 11,
    durationMinutes: 115,
  },
  {
    id: 'serie_a',
    name: 'Serie A',
    aliases: ['serie a', 'ita.1', 'סריה א', 'הליגה האיטלקית'],
    source: '365',
    compId365: 17,
    durationMinutes: 115,
  },
  {
    id: 'europa_league',
    name: 'UEFA Europa League',
    aliases: ['europa league', 'uel', 'הליגה האירופית'],
    source: '365',
    compId365: 573,
    durationMinutes: 115,
  },
];

/** Player-to-team shortcuts so natural requests ("Deni Avdija games", "משחקים של דני אבדיה") resolve cleanly. */
const PLAYER_TEAMS: Array<[RegExp, string]> = [
  [/\bdeni\s+avdija\b|\bavdija\b|דני\s+אבדיה|אבדיה/i, 'Portland Trail Blazers'],
  [/\b(?:steph|stephen)\s+curry\b|קארי/i, 'Golden State Warriors'],
  [/\blebron\b|לברון/i, 'Los Angeles Lakers'],
  [/\bluka\s+doncic\b|לוקה\s+דונצ'?יץ'?/i, 'Los Angeles Lakers'],
  [/\bmbappe\b|אמבפה/i, 'Real Madrid'],
  [/\byamal\b|יאמאל/i, 'Barcelona'],
];

/** Canonical NBA team abbreviations for ESPN team schedules. */
const NBA_ABBR: Record<string, string> = {
  'portland trail blazers': 'por',
  'los angeles lakers': 'lal',
  'golden state warriors': 'gsw',
  'boston celtics': 'bos',
  'denver nuggets': 'den',
  'washington wizards': 'wsh',
  'miami heat': 'mia',
  'new york knicks': 'ny',
  'oklahoma city thunder': 'okc',
  'dallas mavericks': 'dal',
  'milwaukee bucks': 'mil',
  'phoenix suns': 'phx',
  'san antonio spurs': 'sa',
};

const fetchJson = async <T = any>(url: string, timeoutMs = 8000): Promise<T> => {
  const res = await fetch(url, {
    headers: { 'User-Agent': 'Hollo-Personal-Assistant/1.0', Accept: 'application/json' },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return (await res.json()) as T;
};

export function resolveLeague(raw: string): LeagueSpec | null {
  const q = String(raw || '').toLowerCase().trim();
  if (!q) return null;
  for (const lg of LEAGUES) {
    if (lg.id === q || lg.name.toLowerCase() === q) return lg;
    if (lg.aliases.some((a) => q.includes(a) || a.includes(q))) return lg;
  }
  return null;
}

export function resolveTeamOrPlayer(raw: string): string {
  const s = String(raw || '').trim();
  for (const [re, team] of PLAYER_TEAMS) {
    if (re.test(s)) return team;
  }
  const known = resolveKnownTeam(s);
  return known ? known.name : s;
}

function map365Game(g: any, fallbackLeague: string): SportGame | null {
  const startMs = Date.parse(g.startTime || '');
  if (!startMs) return null;
  const stGroup = Number(g.statusGroup || 0);
  const status: 'pre' | 'in' | 'post' = stGroup === 4 ? 'post' : stGroup === 3 ? 'in' : 'pre';
  const hs = typeof g.homeCompetitor?.score === 'number' && g.homeCompetitor.score >= 0 ? g.homeCompetitor.score : undefined;
  const as = typeof g.awayCompetitor?.score === 'number' && g.awayCompetitor.score >= 0 ? g.awayCompetitor.score : undefined;
  return {
    id: `s365-${g.id}`,
    league: g.competitionDisplayName || fallbackLeague,
    startMs,
    date: localDate(startMs),
    time: localTime(startMs),
    home: g.homeCompetitor?.name || 'Home',
    away: g.awayCompetitor?.name || 'Away',
    homeScore: status === 'pre' ? undefined : hs,
    awayScore: status === 'pre' ? undefined : as,
    status,
    statusText: g.shortStatusText || g.statusText || (status === 'post' ? 'FT' : status === 'in' ? 'LIVE' : ''),
    venue: g.venue?.name || undefined,
  };
}

function mapEspnEvent(ev: any, fallbackLeague: string): SportGame | null {
  const comp = (ev.competitions || [])[0] || {};
  const cs = Array.isArray(comp.competitors) ? comp.competitors : [];
  const homeC = cs.find((c: any) => c.homeAway === 'home') || cs[0];
  const awayC = cs.find((c: any) => c.homeAway === 'away') || cs[1];
  if (!homeC || !awayC) return null;
  const startMs = Date.parse(comp.date || ev.date || '');
  if (!startMs) return null;
  const st = comp.status || ev.status || {};
  const type = st.type || {};
  const state: 'pre' | 'in' | 'post' = type.state === 'post' || type.completed ? 'post' : type.state === 'in' ? 'in' : 'pre';
  const parseScore = (s: any) => {
    const v = s && typeof s === 'object' ? (s.value ?? s.displayValue) : s;
    return v !== undefined && v !== null && v !== '' ? Number(v) : undefined;
  };
  return {
    id: `espn-${ev.id || comp.id}`,
    league: ev.league?.name || fallbackLeague,
    startMs,
    date: localDate(startMs),
    time: localTime(startMs),
    home: homeC.team?.displayName || homeC.team?.name || 'Home',
    away: awayC.team?.displayName || awayC.team?.name || 'Away',
    homeScore: state === 'pre' ? undefined : parseScore(homeC.score),
    awayScore: state === 'pre' ? undefined : parseScore(awayC.score),
    status: state,
    statusText: type.shortDetail || type.description || '',
    venue: comp.venue?.fullName || undefined,
  };
}

/** Recent results and upcoming fixtures for a league (Champions League, NBA, Israeli Premier League, etc.). */
export async function fetchLeagueGames(leagueQuery: string, daysBack = 4): Promise<{ league: string; results: SportGame[]; upcoming: SportGame[] }> {
  const lg = resolveLeague(leagueQuery) || LEAGUES[0];
  const cutoff = Date.now() - Math.max(1, Math.min(14, daysBack)) * 86_400_000;
  if (lg.source === '365' && lg.compId365) {
    const [pastRes, nextRes] = await Promise.all([
      fetchJson(`https://webws.365scores.com/web/games/results/?appTypeId=5&langId=1&competitions=${lg.compId365}`).catch(() => ({ games: [] })),
      fetchJson(`https://webws.365scores.com/web/games/fixtures/?appTypeId=5&langId=1&competitions=${lg.compId365}`).catch(() => ({ games: [] })),
    ]);
    const results = ((pastRes.games || []) as any[])
      .map((g) => map365Game(g, lg.name))
      .filter((g): g is SportGame => g !== null && g.startMs >= cutoff)
      .sort((a, b) => b.startMs - a.startMs);
    const upcoming = ((nextRes.games || []) as any[])
      .map((g) => map365Game(g, lg.name))
      .filter((g): g is SportGame => g !== null && g.startMs >= Date.now() - 3600_000)
      .sort((a, b) => a.startMs - b.startMs)
      .slice(0, 16);
    return { league: lg.name, results, upcoming };
  }

  // ESPN (NBA etc.): fetch last few days + today + tomorrow
  const dayStrs: string[] = [];
  for (let d = -Math.min(4, daysBack); d <= 2; d++) {
    const dt = new Date(Date.now() + d * 86_400_000);
    dayStrs.push(`${dt.getFullYear()}${String(dt.getMonth() + 1).padStart(2, '0')}${String(dt.getDate()).padStart(2, '0')}`);
  }
  const pages = await Promise.all(
    dayStrs.map((ds) =>
      fetchJson(`https://site.api.espn.com/apis/site/v2/sports/${lg.espnSport}/${lg.espnLeague}/scoreboard?dates=${ds}`).catch(() => ({ events: [] }))
    )
  );
  const all: SportGame[] = [];
  const seen = new Set<string>();
  for (const p of pages) {
    for (const ev of (p.events || []) as any[]) {
      const g = mapEspnEvent(ev, lg.name);
      if (g && !seen.has(g.id)) {
        seen.add(g.id);
        all.push(g);
      }
    }
  }
  return {
    league: lg.name,
    results: all.filter((g) => g.status === 'post').sort((a, b) => b.startMs - a.startMs),
    upcoming: all.filter((g) => g.status !== 'post').sort((a, b) => a.startMs - b.startMs),
  };
}

/** Live league standings table. */
export async function fetchLeagueStandings(leagueQuery: string): Promise<{ league: string; rows: StandingRow[] }> {
  const lg = resolveLeague(leagueQuery) || LEAGUES[0];
  if (lg.source === '365' && lg.compId365) {
    const data = await fetchJson(`https://webws.365scores.com/web/standings/?appTypeId=5&langId=1&competitions=${lg.compId365}`);
    const rows = ((data.standings?.[0]?.rows || []) as any[]).map((r, i) => ({
      rank: Number(r.position) || i + 1,
      team: String(r.competitor?.name || ''),
      played: Number(r.gamePlayed || 0),
      gd: r.ratio ?? r.pointsDiff ?? '',
      points: r.points ?? '',
    }));
    return { league: lg.name, rows };
  }
  const data = await fetchJson(`https://site.api.espn.com/apis/v2/sports/${lg.espnSport}/${lg.espnLeague}/standings`);
  const rows: StandingRow[] = [];
  const walk = (n: any) => {
    if (!n) return;
    if (n.standings?.entries) {
      for (const e of n.standings.entries) {
        const stat = (k: string) => (e.stats || []).find((s: any) => s.name === k || s.abbreviation === k)?.displayValue ?? '';
        rows.push({
          rank: Number(stat('playoffSeed') || stat('rank') || rows.length + 1),
          team: e.team?.displayName || e.team?.name || '',
          played: Number(stat('wins') || 0) + Number(stat('losses') || 0),
          record: `${stat('wins') || 0}-${stat('losses') || 0}`,
          points: stat('winPercent'),
        });
      }
    }
    if (Array.isArray(n.children)) n.children.forEach(walk);
  };
  walk(data);
  return { league: lg.name, rows: rows.slice(0, 30) };
}

/** Team schedule (recent results + upcoming fixtures) — works for NBA (ESPN) and football/Israeli league (365Scores). */
export async function fetchTeamSchedule(rawTeam: string): Promise<{ team: string; league: string; durationMinutes: number; results: SportGame[]; upcoming: SportGame[] }> {
  const team = resolveTeamOrPlayer(rawTeam);
  const nbaAbbr = NBA_ABBR[team.toLowerCase()];
  if (nbaAbbr) {
    const data = await fetchJson(`https://site.api.espn.com/apis/site/v2/sports/basketball/nba/teams/${nbaAbbr}/schedule`);
    const games = ((data.events || []) as any[])
      .map((ev) => mapEspnEvent(ev, 'NBA'))
      .filter((g): g is SportGame => Boolean(g));
    return {
      team: data.team?.displayName || team,
      league: 'NBA',
      durationMinutes: 150,
      results: games.filter((g) => g.status === 'post').sort((a, b) => b.startMs - a.startMs).slice(0, 10),
      upcoming: games.filter((g) => g.status !== 'post' && g.startMs >= Date.now() - 3600_000).sort((a, b) => a.startMs - b.startMs),
    };
  }

  // Search 365Scores (covers Maccabi Haifa, AC Milan, Real Madrid, Premier League, Champions League, etc.)
  const search = await fetchJson(`https://webws.365scores.com/web/search/?appTypeId=5&langId=1&query=${encodeURIComponent(team)}`);
  const candidates = ((search.competitors || []) as any[]).filter((c) => !/\(W\)|U19|U21|U17|Women|Reserves/i.test(c.name || ''));
  const picked = candidates[0] || (search.competitors || [])[0];
  if (!picked?.id) {
    return { team, league: '', durationMinutes: 115, results: [], upcoming: [] };
  }
  const [pastRes, nextRes] = await Promise.all([
    fetchJson(`https://webws.365scores.com/web/games/results/?appTypeId=5&langId=1&competitors=${picked.id}`).catch(() => ({ games: [] })),
    fetchJson(`https://webws.365scores.com/web/games/fixtures/?appTypeId=5&langId=1&competitors=${picked.id}`).catch(() => ({ games: [] })),
  ]);
  const results = ((pastRes.games || []) as any[])
    .map((g) => map365Game(g, ''))
    .filter((g): g is SportGame => Boolean(g))
    .sort((a, b) => b.startMs - a.startMs)
    .slice(0, 10);
  const upcoming = ((nextRes.games || []) as any[])
    .map((g) => map365Game(g, ''))
    .filter((g): g is SportGame => g !== null && g.startMs >= Date.now() - 3600_000)
    .sort((a, b) => a.startMs - b.startMs);
  return {
    team: picked.name || team,
    league: results[0]?.league || upcoming[0]?.league || '',
    durationMinutes: picked.sportId === 2 ? 150 : 115,
    results,
    upcoming,
  };
}

/** Recent results (last 36h) for followed teams & Champions League / NBA for Morning Brief. */
export async function morningSportsHighlights(followedTeams: Array<{ name: string; nameHe?: string }>): Promise<string[]> {
  const since = Date.now() - 36 * 3600_000;
  const lines: string[] = [];
  const teamJobs = followedTeams.slice(0, 4).map((t) => fetchTeamSchedule(t.name).catch(() => null));
  const [ucl, ...teams] = await Promise.all([fetchLeagueGames('champions_league', 2).catch(() => null), ...teamJobs]);
  for (const res of teams) {
    if (!res) continue;
    const recent = res.results.filter((g) => g.startMs >= since);
    for (const g of recent.slice(0, 1)) {
      lines.push(`${g.home} ${g.homeScore}–${g.awayScore} ${g.away} (${g.league || res.league})`);
    }
  }
  if (ucl?.results?.length) {
    const uclRecent = ucl.results.filter((g) => g.startMs >= since).slice(0, 4);
    if (uclRecent.length) {
      // one line per game, so a game already told in an earlier brief can be left out on its own
      for (const g of uclRecent) {
        const game = `${g.home} ${g.homeScore}–${g.awayScore} ${g.away}`;
        if (!lines.some((l) => l.startsWith(game))) lines.push(`${game} (Champions League)`);
      }
    }
  }
  return lines;
}

const formatGameLine = (g: SportGame) =>
  g.status === 'post'
    ? `${g.date} · **${g.home} ${g.homeScore}–${g.awayScore} ${g.away}** (${g.league})`
    : g.status === 'in'
      ? `LIVE (${g.statusText}) · **${g.home} ${g.homeScore ?? 0}–${g.awayScore ?? 0} ${g.away}** (${g.league})`
      : `${g.date} ${g.time} · **${g.home} vs ${g.away}**${g.venue ? ` · ${g.venue}` : ''} (${g.league})`;

export const sportsConnector: HolloConnector = {
  id: 'sports',
  name: 'Live Sports',
  category: 'media',
  tier: 'core',
  description: 'Live scores, recent results, standings, schedules and calendar sync for football (Champions League, Israeli Premier League, Europe) and NBA.',
  configSchema: [],
  actions: [
    {
      name: 'league_results',
      permission: 'read',
      description: 'Recent results and upcoming fixtures for a league (Champions League, NBA, Israeli Premier League, Premier League, LaLiga, Serie A)',
      paramsSchema: { league: 'string', days: 'number?' },
    },
    {
      name: 'league_standings',
      permission: 'read',
      description: 'Live standings table for a league (Israeli Premier League, Champions League, NBA, Premier League, Serie A, LaLiga)',
      paramsSchema: { league: 'string' },
    },
    {
      name: 'team_schedule',
      permission: 'read',
      description: 'Recent results and upcoming schedule for a sports team or player (e.g. Maccabi Haifa, Deni Avdija / Portland Trail Blazers, AC Milan, Real Madrid)',
      paramsSchema: { team: 'string' },
    },
    {
      name: 'add_team_games_to_calendar',
      permission: 'write',
      description: 'Fetch a team\'s upcoming games (e.g. Deni Avdija / Portland Trail Blazers, Maccabi Haifa) and add them all to a dedicated Hollo Calendar in one step',
      paramsSchema: { team: 'string', limit: 'number?', homeOnly: 'boolean?' },
    },
  ],
  promptInstructions: () => {
    const followed = (getStore().getState().profile?.teams || []).map((t) => t.name).join(', ');
    return [
      `- connector="sports" gives LIVE, exact scores, schedules & standings (prefer it over web_search for sports!${followed ? ` User follows: ${followed}.` : ''})`,
      '- connector="sports", action="league_results", params={"league":"champions_league|nba|israeli_premier_league|premier_league|serie_a|la_liga","days":4} — Exact recent results (both days of Champions League, NBA scores, Israeli Premier League) and upcoming games.',
      '- connector="sports", action="league_standings", params={"league":"israeli_premier_league|champions_league|nba|..."} — Live league table.',
      '- connector="sports", action="team_schedule", params={"team":"Maccabi Haifa|Portland Trail Blazers|Deni Avdija|AC Milan|..."} — A team\'s recent scores & upcoming fixtures with exact local times.',
      '- connector="sports", action="add_team_games_to_calendar", params={"team":"Portland Trail Blazers","limit":25,"homeOnly":false} — Fetch ALL upcoming games for a team (also resolves player names like "Deni Avdija" / "דני אבדיה") and add them directly to Hollo Calendar in one call.',
    ];
  },
  async healthCheck() {
    return { status: 'online', detail: 'Live scores & schedules (365Scores + ESPN)' };
  },
  async execute(action, params) {
    try {
      if (action === 'league_results') {
        const league = String(params.league || 'champions_league');
        const days = Math.max(1, Math.min(14, Number(params.days) || 4));
        const res = await fetchLeagueGames(league, days);
        const resLines = res.results.slice(0, 24).map(formatGameLine);
        const upLines = res.upcoming.slice(0, 12).map(formatGameLine);
        return {
          ok: true,
          summary: `${res.league}: ${res.results.length} recent result(s), ${res.upcoming.length} upcoming game(s)`,
          data: { league: res.league, results: resLines, upcoming: upLines },
        };
      }
      if (action === 'league_standings') {
        const res = await fetchLeagueStandings(String(params.league || 'israeli_premier_league'));
        return {
          ok: res.rows.length > 0,
          summary: res.rows.length ? `${res.league} standings (${res.rows.length} teams)` : `No standings found for ${res.league}`,
          data: { league: res.league, standings: res.rows.slice(0, 20) },
        };
      }
      if (action === 'team_schedule') {
        const team = String(params.team || '').trim();
        if (!team) return { ok: false, summary: 'Specify a team or player name.' };
        const res = await fetchTeamSchedule(team);
        if (!res.results.length && !res.upcoming.length) {
          return { ok: false, summary: `Could not find schedule data for “${team}”.` };
        }
        return {
          ok: true,
          summary: `${res.team} (${res.league}): ${res.results.length} recent results, ${res.upcoming.length} upcoming games`,
          data: {
            team: res.team,
            league: res.league,
            recentResults: res.results.slice(0, 6).map(formatGameLine),
            upcomingGames: res.upcoming.slice(0, 15).map(formatGameLine),
          },
        };
      }
      if (action === 'add_team_games_to_calendar') {
        const rawTeam = String(params.team || '').trim();
        if (!rawTeam) return { ok: false, summary: 'Specify a team or player name.' };
        const res = await fetchTeamSchedule(rawTeam);
        const homeOnly = params.homeOnly === true;
        const limit = Math.max(1, Math.min(60, Number(params.limit) || 25));
        const filtered = res.upcoming
          .filter((g) => !homeOnly || g.home.toLowerCase().includes(res.team.toLowerCase().split(' ').slice(-1)[0]))
          .slice(0, limit);
        if (!filtered.length) {
          return { ok: false, summary: `No upcoming games found to add for “${res.team}”.` };
        }
        const calName = `${res.team} games`;
        const events = filtered.map((g) => ({
          title: `${g.home} vs ${g.away}`,
          start: `${g.date} ${g.time}`,
          end: `${localDate(g.startMs + res.durationMinutes * 60_000)} ${localTime(g.startMs + res.durationMinutes * 60_000)}`,
          location: g.venue || '',
          notes: `${g.league || res.league}`,
        }));
        const added = await addEvents(events, { newCalendar: calName });
        if ('error' in added) return { ok: false, summary: added.error };
        return {
          ok: true,
          summary: `Added ${added.events.length} upcoming ${res.team} game(s) to “${calName}” in your Hollo Calendar${added.skipped.length ? ` (${added.skipped.length} already there)` : ''}.`,
          data: { calendar: calName, added: added.events.length, skipped: added.skipped.length, firstGames: filtered.slice(0, 5).map(formatGameLine) },
        };
      }
      return { ok: false, summary: `Unknown sports action: ${action}` };
    } catch (err) {
      return { ok: false, summary: 'Could not fetch live sports data', error: err instanceof Error ? err.message : String(err) };
    }
  },
};
