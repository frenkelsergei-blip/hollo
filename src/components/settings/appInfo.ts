/**
 * What the Gallery says about each app: two sentences for its card, and on its own page what it
 * connects to, what it does and what you can ask. Say only what the app really does.
 */
export interface AppInfo {
  summary: string;
  /** What the Gallery filters by */
  tags: string[];
  /** What it reads from or talks to */
  connects: Array<{ name: string; note: string }>;
  does: string[];
  /** Things to say to Hollo once it is added. Empty: Hollo can't use it in chat yet */
  asks: string[];
}

const APPS: Record<string, AppInfo> = {
  'needs-you': {
    summary: 'Makes sense of your WhatsApp and Telegram: who is waiting for a reply, events from your groups, deals and posts from your channels. Also collects the photos and documents people sent you.',
    tags: ['Messages'],
    connects: [
      { name: 'WhatsApp', note: 'Mac only. Reads the WhatsApp app on this Mac.' },
      { name: 'Telegram', note: 'Mac and Windows. You sign in to your own account.' },
    ],
    does: [
      'Shows who is waiting for your reply, and reminds you about the people you choose',
      'Picks out events from the groups you follow, ready to add to your calendar',
      'Brings deals and posts from your channels',
      'Saves photos and documents from the chats you choose',
      'Puts what matters in your morning brief',
      'Only reads, with models on this computer. It sends nothing',
    ],
    asks: ['Who is waiting for my reply?', 'What happened in the parents group today?'],
  },
  projects: {
    summary: 'All your projects in one place, from this computer and GitHub, with their status. Ask about any of them, or hand a coding job to Claude Code or Codex.',
    tags: ['Work'],
    connects: [
      { name: 'Your projects folder', note: 'The projects on this computer.' },
      { name: 'GitHub', note: 'Optional. Your repositories, through the gh tool.' },
      { name: 'Claude Code or Codex', note: 'Needed for coding jobs.' },
    ],
    does: [
      'Lists your projects and their git status',
      'Runs a coding job on a separate branch: your folder isn’t touched and nothing is pushed',
      'Shows each step live, and surfaces active or finished jobs in your morning brief',
    ],
    asks: ['Which projects have unfinished changes?', 'Fix the failing test in my website project'],
  },
  meetings: {
    summary: 'Records a meeting or a call, or takes a recording you have, and writes the summary, decisions and action items. Later, just ask what was decided.',
    tags: ['Work'],
    connects: [
      { name: 'Microphone', note: 'Records you.' },
      { name: 'The computer’s sound', note: 'The others on Zoom, Meet or Teams. A Mac asks permission once.' },
      { name: 'Speech recognition', note: 'On this computer, after a one-time download.' },
    ],
    does: [
      'Writes notes and action items, saves them to Memory, and includes recent action items in your morning brief',
      'Imports recordings, also on its own from a folder you pick',
      'On a Mac, adds action items to Reminders',
    ],
    asks: ['Record this meeting', 'What did we decide about the launch?'],
  },
  'mac-apps': {
    summary: 'Lets Hollo read your calendar, reminders, contacts and mail when you ask, and add or move events. Works with Apple’s apps on a Mac and Outlook on Windows.',
    tags: ['Calendar & mail'],
    connects: [
      { name: 'Apple Calendar, Reminders, Notes, Contacts, Mail', note: 'On a Mac.' },
      { name: 'Outlook', note: 'On Windows.' },
    ],
    does: ['Answers questions about your day and your mail', 'Adds and moves events, and asks before deleting one', 'Reads mail with models on this computer only'],
    asks: ['What’s on tomorrow?', 'Did anyone email me about the invoice?'],
  },
  discover: {
    summary: 'A reading feed built around the topics you follow. It has its own screen, a card on Today, and answers in chat.',
    tags: ['News'],
    connects: [{ name: 'News and feeds', note: 'No account needed.' }],
    does: ['Picks stories on your interests', 'Lets you read them inside Hollo', 'Answers questions about your feed and topics in chat'],
    asks: ['What’s new in Discover?', 'Any good reads on my topics today?'],
  },
  'this-computer': {
    summary: 'Shows how full your computer is and what takes the space. Suggests what to clean, and deletes only after you say yes.',
    tags: ['Computer'],
    connects: [{ name: 'This computer', note: 'Nothing to set up.' }],
    does: ['Shows disk space, your biggest files and your apps', 'Cleans up and moves files to the Trash, after you confirm'],
    asks: ['How much space do I have left?', 'What are my biggest files?'],
  },
  sports: {
    summary: 'Follows your teams: scores, next games and league tables. Can put their games in your calendar and tells you results in the morning brief.',
    tags: ['News'],
    connects: [{ name: 'ESPN and 365Scores', note: 'Public sports data, no account needed.' }],
    does: ['Shows your teams on Today', 'Adds their games to your calendar'],
    asks: ['When does my team play next?', 'Show me the league table'],
  },
  'english-practice': {
    summary: 'Practice speaking or writing English with your companion on any topic. Gives gentle phrasing tips and saves your progress privately.',
    tags: ['Personal'],
    connects: [{ name: 'Voice & chat', note: 'No extra account needed.' }],
    does: ['Starts a guided English conversation by voice or text', 'Reviews phrasing and vocabulary at the end of a session'],
    asks: ['Let’s practice English for 5 minutes', 'Open my English practice tracker'],
  },
  habits: {
    summary: 'Track daily habits with a simple checklist on its own screen or just by telling Hollo in chat. Stored privately on this computer.',
    tags: ['Personal'],
    connects: [{ name: 'Local records', note: 'Saved on this computer; nothing sent to the cloud.' }],
    does: ['Keeps a daily checklist of habits', 'Logs and checks off habits from chat or voice'],
    asks: ['Log that I meditated today', 'Which habits did I complete this week?'],
  },
  expenses: {
    summary: 'Log everyday spending by category and watch weekly totals on a chart. Ask Hollo to add an expense or summarize your month.',
    tags: ['Personal'],
    connects: [{ name: 'Local records', note: 'Saved on this computer; nothing sent to the cloud.' }],
    does: ['Tracks expenses by category and date', 'Shows total logged and weekly spending chart'],
    asks: ['Log $24 for groceries today', 'How much did I spend on food this week?'],
  },
  groceries: {
    summary: 'A shared-style grocery checklist stored privately on your computer and reachable from your phone. Add items by voice while cooking.',
    tags: ['Personal'],
    connects: [{ name: 'Local records', note: 'Saved on this computer; reachable on your paired phone.' }],
    does: ['Organizes grocery items by aisle', 'Lets you add and check off items from chat or phone'],
    asks: ['Add milk and eggs to my grocery list', 'What’s on my grocery list?'],
  },
  workouts: {
    summary: 'Log runs, gym sessions and recovery with duration and weekly minutes charts. Everything stays private on this computer.',
    tags: ['Personal'],
    connects: [{ name: 'Local records', note: 'Saved on this computer; nothing sent to the cloud.' }],
    does: ['Logs workouts with minutes and how it felt', 'Charts total weekly training minutes'],
    asks: ['Log a 35 minute run today, felt great', 'How many minutes did I work out this week?'],
  },
  'reading-list': {
    summary: 'Save books, articles and papers you want to read, track what you are reading now, and keep short takeaways.',
    tags: ['Personal'],
    connects: [{ name: 'Local records', note: 'Saved on this computer; nothing sent to the cloud.' }],
    does: ['Tracks books and articles by status (want, reading, done)', 'Saves notes and recommendations from chat'],
    asks: ['Add “Designing Data-Intensive Applications” to my reading list', 'What am I currently reading?'],
  },
  'travel-trips': {
    summary: 'Keep packing checklists organized by trip and category. Ask Hollo to add items before you fly and check them off on your phone.',
    tags: ['Personal'],
    connects: [{ name: 'Local records', note: 'Saved on this computer; reachable on your paired phone.' }],
    does: ['Organizes packing items by trip and category', 'Checks items off from chat or phone'],
    asks: ['Add passport and charger to my Athens packing list', 'What is left to pack for Athens?'],
  },
  'hacker-news': {
    summary: 'Search Hacker News stories and check the front page from chat, plus add startup and programming stories to Discover.',
    tags: ['News'],
    connects: [{ name: 'hn.algolia.com', note: 'Public Hacker News search API, no key needed.' }],
    does: ['Searches Hacker News stories and front page from chat', 'Adds Startups and Programming topics to Discover'],
    asks: ['What’s on the Hacker News front page?', 'Search Hacker News for local LLMs'],
  },
  wikipedia: {
    summary: 'Look up people, places and topics on Wikipedia right from chat and get clean opening summaries.',
    tags: ['News'],
    connects: [{ name: 'en.wikipedia.org', note: 'Public Wikipedia API, no key needed.' }],
    does: ['Searches Wikipedia articles from chat', 'Fetches concise article summaries'],
    asks: ['Look up the history of Haifa on Wikipedia', 'Summarize the Wikipedia article on WebAssembly'],
  },
};

/** An app we have no page for (from the community, say): its own description, and the site it talks to */
export function appInfo(id: string, description: string, opts: { baseUrl?: string; tag?: string } = {}): AppInfo {
  if (APPS[id]) return APPS[id];
  let host = '';
  try {
    host = opts.baseUrl ? new URL(opts.baseUrl).host : '';
  } catch {
    /* no site to name */
  }
  return {
    summary: description.split(/(?<=\.)\s/).slice(0, 2).join(' '),
    tags: [opts.tag || 'More'],
    connects: host ? [{ name: host, note: 'The only site it talks to.' }] : [],
    does: [description],
    asks: [],
  };
}
