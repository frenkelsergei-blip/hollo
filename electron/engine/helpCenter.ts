/**
 * Help: what Hollo can do, what each feature needs, and the helper that answers "how do I…?" from
 * the user guide and the plugin guide. Pure (the feature map, finding the right part of the guides,
 * the helper's prompt and reading the buttons out of its answer), shared by the Mac and the windows,
 * so it is tested. The model call and reading the guide files happen in main.ts.
 */

/** Where a button in Help (or in a helper answer) can take you. */
/** The computer's system, in the app (main process) and in the screen that shows Help (renderer) */
const _rawOs = (typeof process !== 'undefined' && process.platform) || (globalThis as { hollo?: { platform?: unknown } }).hollo?.platform;
const HOST_OS: string = typeof _rawOs === 'string' ? _rawOs : '';

export const HELP_PLACES: Record<string, { label: string; view: string }> = {
  today: { label: 'Open Today', view: 'dashboard' },
  discover: { label: 'Open Discover', view: 'discover' },
  routines: { label: 'Open Routines', view: 'automations' },
  watches: { label: 'Open Watches', view: 'watches' },
  helpers: { label: 'Open Helpers', view: 'helpers' },
  plugins: { label: 'Open Plugins', view: 'plugins' },
  spaces: { label: 'Open Apps', view: 'plugins' },
  usage: { label: 'Open Usage', view: 'usage' },
  calendar: { label: 'Open Calendar', view: 'calendar' },
  computer: { label: HOST_OS === 'win32' ? 'Open This PC' : HOST_OS === 'darwin' ? 'Open This Mac' : 'Open Computer', view: 'computer' },
  needs: { label: 'Open Inbox', view: 'needs' },
  projects: { label: 'Open Projects', view: 'projects' },
  meetings: { label: 'Open Meetings', view: 'meetings' },
  chatfiles: { label: 'Open Inbox → Files', view: 'needs' },
  history: { label: 'Open Chats', view: 'conversations' },
  memory: { label: 'Open Memory', view: 'brain' },
  connections: { label: 'Open Connections', view: 'connections' },
  'settings:general': { label: 'Open Settings → Profile', view: 'settings:general' },
  'settings:brain': { label: 'Open Settings → Brain & learning', view: 'settings:brain' },
  'settings:voice': { label: 'Open Settings → Voice', view: 'settings:voice' },
  'settings:personality': { label: 'Open Settings → Personality', view: 'settings:personality' },
  'settings:models': { label: 'Open Settings → AI models', view: 'settings:models' },
  'settings:routing': { label: 'Open Settings → Routing', view: 'settings:routing' },
  'settings:appearance': { label: 'Open Settings → Experience', view: 'settings:appearance' },
  'settings:navigation': { label: 'Open Settings → Features', view: 'settings:navigation' },
  'settings:permissions': { label: 'Open Settings → Permissions', view: 'settings:permissions' },
  'settings:plugins': { label: 'Open app settings', view: 'settings:plugins' },
  'settings:private': { label: 'Open Settings → Messages privacy', view: 'settings:private' },
  'settings:phone': { label: 'Open Settings → Phone pairing', view: 'settings:phone' },
  'settings:device': { label: 'Open Settings → This computer', view: 'settings:device' },
  'settings:updates': { label: 'Open Settings → Updates', view: 'settings:updates' },
};

/** What a feature needs before it works. Any one of `anyOf` is enough. */
export interface FeatureNeed {
  /** A connector that must be on (Connections) */
  connector?: string;
  /** A plugin that must be active (More → Apps) */
  plugin?: string;
  /** A coding agent's command-line tool (Claude Code, Codex…) */
  codingAgent?: boolean;
  /** The `claude` command-line tool */
  claudeCli?: boolean;
}

export interface HelpFeature {
  id: string;
  title: string;
  /** One sentence: what it does for you */
  summary: string;
  /** Things to say or type to use it */
  tryIt: string[];
  /** Where to set it up or see it (a key of HELP_PLACES) */
  place?: string;
  /** How to get it working, when it needs something */
  howTo?: string;
  needs?: FeatureNeed[];
  /** HOST_OS values it works on; all when left out */
  platforms?: string[];
  /** Words that point a question at this feature (any language), and the guide section about it */
  keywords: string[];
  guide: string;
}

/** Everything Hollo can do, in the order a new user meets it. */
export const HELP_FEATURES: HelpFeature[] = [
  {
    id: 'chat',
    title: 'Ask anything',
    summary: 'Type or talk in the chat. Hollo picks a model for each question and says when it used the web.',
    tryIt: ['What should I know about the James Webb telescope?', 'Explain this error message to me'],
    place: 'settings:routing',
    keywords: ['chat', 'ask', 'question', 'model', 'answer', 'web', 'שאלה', 'לשאול', 'צ׳אט', 'צאט', 'מודל'],
    guide: '4. Talking to Hollo',
  },
  {
    id: 'actions',
    title: 'Get things done',
    summary: 'Open apps, set timers, add reminders, send email, run Shortcuts or control the smart home. Anything that changes something waits for your OK.',
    tryIt: ['Set a timer for 10 minutes', 'Remind me to call the bank tomorrow at 9', 'Open Spotify'],
    place: 'connections',
    howTo: 'Turn on Mac Control (PC Control on Windows) in Connections. Email, Google and Home Assistant have their own cards there.',
    needs: [{ connector: 'mac_system' }],
    keywords: ['timer', 'reminder', 'open app', 'email', 'shortcut', 'smart home', 'lights', 'טיימר', 'תזכורת', 'אימייל', 'מייל', 'אור', 'לפתוח'],
    guide: '4. Talking to Hollo',
  },
  {
    id: 'chats',
    title: 'Find any conversation',
    summary: 'Chats turns what you talked about into stories (a trip, a party) with who, when and what is still open, linked to the chats that belong to it. Search everything and continue where you left off.',
    tryIt: ['What did we say about the Athens trip?', 'More → Chats'],
    place: 'history',
    howTo: 'Open More → Chats: search words, people or dates, open a story to see what Hollo knows so far, and press Continue this chat to pick it up again.',
    keywords: ['chats', 'history', 'conversation', 'conversations', 'story', 'stories', 'continue', 'search chats', 'past chat', 'שיחות', 'היסטוריה', 'שיחה קודמת', 'להמשיך', 'סיפור'],
    guide: '4. Talking to Hollo',
  },
  {
    id: 'permissions',
    title: 'Choose what Hollo has and may do',
    summary: 'Every feature can be shown, hidden or switched off, and every permission set to Allow, Ask me or Never. Never holds everywhere, in chat too.',
    tryIt: ['Settings → Privacy → Permissions → Delete files and apps → Never', 'Settings → Privacy → Features → Helpers → Off'],
    place: 'settings:permissions',
    howTo: 'Open Settings → Privacy → Features to show, hide or switch off a feature (hidden still works from chat; off stops it and its chat tools). Open Settings → Privacy → Permissions and pick Careful, Balanced or Hands-free, then change any line: Allow, Ask me or Never. Hollo can’t switch a permission on by itself, and even with Allow it asks when a request comes from the phone or from something it read.',
    keywords: ['permission', 'permissions', 'allow', 'not allowed', 'never', 'turn off', 'disable', 'hide', 'feature', 'features', 'delete files', 'customize', 'הרשאות', 'הרשאה', 'לכבות', 'להסתיר', 'לא לאפשר', 'אסור', 'קסטומיזציה', 'פיצרים', 'למחוק קבצים'],
    guide: '12. Settings, section by section',
  },
  {
    id: 'layout',
    title: 'Arrange your screen',
    summary: 'Screens open beside the chat, wide or full, and the ones you use every day can be pinned as tabs on top: up to 7 on the computer and 5 on the phone.',
    tryIt: ['Drag the edge of a panel to make it wider', 'Settings → Privacy → Features → Tabs on top'],
    place: 'settings:navigation',
    howTo: 'On the computer, the dots at the top of a panel switch between Beside the chat, Wide and Full; you can also drag its left edge. Pin an app with the ··· menu on its tile in More → Apps; Settings → Privacy → Features sets how many tabs show.',
    keywords: ['panel', 'wide', 'full screen', 'fullscreen', 'bigger', 'tabs', 'tab bar', 'pin', 'layout', 'פאנל', 'רחב', 'מסך מלא', 'לשונית', 'לשוניות', 'טאבים', 'להצמיד'],
    guide: '3. The home screen',
  },
  {
    id: 'voice',
    title: 'Talk out loud',
    summary: 'Press the microphone to say one thing, or start a call and talk hands-free. Hollo answers in the voice you pick.',
    tryIt: ['Press the microphone next to the chat box'],
    place: 'settings:voice',
    howTo: 'Settings → Voice: pick how Hollo listens (local Whisper, a speech server, Azure or OpenAI) and how it speaks. Each has a Test button.',
    keywords: ['voice', 'speak', 'microphone', 'mic', 'call', 'whisper', 'listen', 'hear', 'קול', 'מיקרופון', 'שיחה', 'לדבר', 'שומע', 'קולי'],
    guide: '5. Voice',
  },
  {
    id: 'wake-word',
    title: 'Say "Hey Hollo"',
    summary: 'Start talking without a click: say the wake phrase and ask in the same breath. It listens on this computer only and records nothing.',
    tryIt: ['Hey Hollo, what\'s the weather today?'],
    place: 'settings:voice',
    howTo: 'Settings → Voice → On this computer: turn on the wake phrase (a 17 MB download). Change the phrase or the sensitivity there.',
    keywords: ['hey hollo', 'wake word', 'wake phrase', 'hands-free', 'hands free', 'hotword', 'היי הולו', 'מילת הפעלה', 'בלי ידיים'],
    guide: '5. Voice',
  },
  {
    id: 'local-voice',
    title: 'A free local voice for each character',
    summary: 'Kokoro speaks English replies offline, and each character has its own voice. Hebrew replies keep using Azure or Edge.',
    tryIt: ['Settings → Voice → On this computer → Try'],
    place: 'settings:voice',
    howTo: 'Settings → Voice → On this computer: Download the local English voice (334 MB, once). With the voice engine on Auto, English replies use it.',
    keywords: ['kokoro', 'local voice', 'offline voice', 'character voice', 'free voice', 'קול מקומי', 'קול של הדמות', 'קוקורו'],
    guide: '5. Voice',
  },
  {
    id: 'memory',
    title: 'Remember you',
    summary: 'The Brain keeps what Hollo learns about you as linked notes in a folder you own: people, projects, preferences.',
    tryIt: ['Remember that I’m allergic to peanuts', 'What do you know about me?'],
    place: 'memory',
    howTo: 'Memory shows the Brain. Settings → Brain & learning chooses its folder and whether Hollo learns from conversations. You can also import a ChatGPT export.',
    keywords: ['memory', 'brain', 'remember', 'forget', 'notes', 'obsidian', 'import', 'chatgpt', 'זיכרון', 'מוח', 'לזכור', 'תזכור', 'לשכוח', 'ייבוא'],
    guide: '6. The Brain',
  },
  {
    id: 'today',
    title: 'See your day',
    summary: 'Today is a dashboard of cards: weather and calendar, things that need you, teams, stocks, routines and more.',
    tryIt: ['What’s on tomorrow?', 'Give me my morning brief'],
    place: 'today',
    howTo: 'Open Today and press Customize to add, resize and reorder cards.',
    keywords: ['today', 'dashboard', 'cards', 'widget', 'calendar', 'weather', 'brief', 'morning', 'היום', 'דשבורד', 'כרטיס', 'יומן', 'מזג', 'בוקר'],
    guide: '7. Today, Calendar, Discover and Routines',
  },
  {
    id: 'weather-fx',
    title: 'Weather around your companion',
    summary: 'When it rains, snows, blows hard, is very hot or freezing in your city right now, a little of it shows around the character by the chat, then settles to a few quiet traces.',
    tryIt: ['Settings → You → Appearance → Weather → Try it'],
    place: 'settings:appearance',
    howTo: 'Set your city in Settings → You → Profile. Settings → You → Appearance → Weather picks Moments (the default), Always, Still or Off; the weather line on Today switches it too.',
    keywords: ['weather', 'rain', 'snow', 'wind', 'effects', 'animation', 'מזג אוויר', 'גשם', 'שלג', 'רוח', 'אפקטים', 'אנימציה'],
    guide: '7. Today, Calendar, Discover and Routines',
  },
  {
    id: 'discover',
    title: 'Follow what you care about',
    summary: 'Discover gathers news, videos, posts and podcasts on your topics and the channels you follow.',
    tryIt: ['Follow Formula 1', 'Stop showing me crypto news'],
    place: 'discover',
    howTo: 'Follow topics by asking, in Discover → Follow a topic, or in Settings → Profile. Add YouTube channels, X accounts and podcasts in Connections → Feeds.',
    needs: [{ connector: 'feeds' }],
    keywords: ['discover', 'news', 'follow', 'youtube', 'podcast', 'feed', 'topic', 'twitter', 'חדשות', 'לעקוב', 'יוטיוב', 'פודקאסט', 'נושא', 'פיד'],
    guide: '7. Today, Calendar, Discover and Routines',
  },
  {
    id: 'routines',
    title: 'Run things on a schedule',
    summary: 'Routines run a prompt on a schedule (a morning brief, an evening wrap-up, a watch on an account) and tell you the result.',
    tryIt: ['Every weekday at 8, tell me the weather and my first meeting'],
    place: 'routines',
    howTo: 'Open Routines → Reminders & routines → New routine: pick when it runs, what it may read and which model answers.',
    keywords: ['routine', 'automation', 'schedule', 'every day', 'cron', 'recurring', 'אוטומציה', 'שגרה', 'כל יום', 'מתוזמן', 'קבוע'],
    guide: '7. Today, Calendar, Discover and Routines',
  },
  {
    id: 'watches',
    title: 'Watch for something',
    summary: 'Ask Hollo to keep an eye on something (a price, a release, a news item). It checks in the background on its own schedule and stays quiet until the thing happens, then tells you, also on Telegram.',
    tryIt: ['Tell me when flights to Rome drop under $300', 'Let me know when the new iPhone comes out', 'What are you watching?'],
    place: 'helpers',
    howTo: 'Start a sentence with “tell me when…”, “let me know if…” or “keep an eye on…”. Watches live with your helpers: a helper’s watch is on its card, the rest are under Quick watches on Routines → Helpers, where you see the last checks and pause, change or delete them.',
    keywords: ['watch', 'track', 'monitor', 'alert', 'notify', 'price', 'drop', 'release', 'background', 'מעקב', 'לעקוב', 'תעדכן', 'תגיד לי כש', 'התראה', 'מחיר', 'משימת רקע'],
    guide: '7. Today, Calendar, Discover and Routines',
  },
  {
    id: 'helpers',
    title: 'Helpers that work for you',
    summary: 'Little assistants with a name, a job and a character of their own. They keep checking the web or the chats you pick, or take on a coding job, and report to Hollo in the chat.',
    tryIt: ['Make me a helper that hunts cheap flights to Rome', 'Zip, what did you find?'],
    place: 'helpers',
    howTo: 'Ask in chat, or open Routines → Helpers → New helper: give it a job, pick how often it checks, how it reports, which model it uses and what it may read. Make its own dresses a character just for it.',
    keywords: ['helper', 'helpers', 'agent', 'agents', 'sub-assistant', 'zip', 'hunt', 'עוזר', 'עוזרים', 'סוכן', 'סוכנים', 'זיפ'],
    guide: '7. Today, Calendar, Discover and Routines',
  },
  {
    id: 'spaces',
    title: 'Keep your own records',
    summary: 'Make an app for yourself: a training log, a reading list, or a screen of your own. Tell Hollo what to add and ask about it later.',
    tryIt: ['Build me a tracker for my half-marathon training', 'I ran 8 km today in 46 minutes', 'How far did I run this month?'],
    place: 'plugins',
    howTo: 'Ask for one in chat, or More → Apps → Make an app. Change it by asking (“add heart rate to my runs”); your records are kept. It is in Apps → My apps (marked Built by you), also on the phone. Share, in its ··· menu, saves it as a file others can add.',
    keywords: ['app', 'apps', 'make an app', 'space', 'spaces', 'tracker', 'records', 'reading list', 'shopping list', 'habit', 'רשימה', 'רשימת קניות', 'יומן אימונים', 'רישום'],
    guide: '8. Apps',
  },
  {
    id: 'research',
    title: 'Deep research',
    summary: 'Say “deep research” or “dig into” and Hollo hands the question to Claude Code with web search, then brings back a sourced answer.',
    tryIt: ['Deep research: which e-bikes under $1500 have the best range?'],
    place: 'settings:models',
    howTo: 'Needs the claude command-line tool (Claude Code) signed in on this computer. Not used in Local only mode or in private conversations.',
    needs: [{ claudeCli: true }],
    keywords: ['research', 'deep', 'sources', 'investigate', 'תחקיר', 'מחקר', 'לעומק', 'תחקור', 'מקורות'],
    guide: '4. Talking to Hollo',
  },
  {
    id: 'pictures',
    title: 'Ask about a picture or a file',
    summary: 'Attach, paste or drop a picture, PDF, Excel, Word or CSV file and ask about it. A model on this computer reads it first; the cloud only when none can and the chat isn’t private.',
    tryIt: ['What plant is this?', 'Total the second column of this sheet', 'Summarise this PDF in five points'],
    place: 'settings:models',
    howTo: 'Press the paperclip next to the microphone, paste, or drop files on the chat. For pictures on this computer, load a vision model in LM Studio or Ollama (for example Gemma or Qwen-VL).',
    keywords: ['picture', 'image', 'photo', 'screenshot', 'camera', 'file', 'pdf', 'excel', 'xlsx', 'word', 'docx', 'csv', 'attach', 'vision', 'תמונה', 'צילום', 'קובץ', 'מסמך', 'אקסל', 'לצרף', 'צילום מסך'],
    guide: '4. Talking to Hollo',
  },
  {
    id: 'files',
    title: 'Find your files',
    summary: 'Ask for a document, PDF, sheet or screenshot by its name or by words inside it. Hollo finds it on this computer, reads it with a local model, opens it or shows where it is.',
    tryIt: ['Find my rental contract', 'Screenshots from today', 'What does the insurance PDF say about the deductible?'],
    howTo: 'Just ask in chat. On a Mac it uses Spotlight, on Windows Windows Search (keep indexing on for your folders in Settings → Search → Searching Windows).',
    keywords: ['file', 'files', 'document', 'pdf', 'find', 'search', 'screenshot', 'contract', 'invoice', 'spotlight', 'קובץ', 'קבצים', 'מסמך', 'חיפוש', 'למצוא', 'איפה שמרתי', 'חוזה', 'קבלה'],
    guide: '4. Talking to Hollo',
  },
  {
    id: 'computer',
    title: HOST_OS === 'win32' ? 'Look after this PC' : HOST_OS === 'darwin' ? 'Look after this Mac' : 'Look after this computer',
    summary: 'See how full the disk is, what takes the space, which apps you have (and which you never open), and clear old downloads, installers, caches or the Trash. Nothing is deleted without your OK.',
    tryIt: ['How much space do I have left?', 'What can I clean up?', 'Which apps haven’t I opened in months?'],
    place: 'computer',
    howTo: HOST_OS === 'win32' ? 'More → This PC, or ask in chat. Apps are uninstalled from Windows Settings, which Hollo opens for you.' : HOST_OS === 'darwin' ? 'More → This Mac, or ask in chat. Cleaned files go to the Trash first; only emptying the Trash removes them for good.' : 'More → Computer, or ask in chat. Cleaned files go to the Trash / Recycle Bin first.',
    keywords: ['disk', 'space', 'storage', 'clean', 'cleanup', 'trash', 'recycle bin', 'apps', 'uninstall', 'big files', 'מקום', 'דיסק', 'אחסון', 'לנקות', 'ניקוי', 'פח', 'אפליקציות', 'להסיר', 'קבצים גדולים'],
    guide: '4. Talking to Hollo',
  },
  {
    id: 'needs',
    title: 'Never miss a reply',
    summary: 'Inbox shows who is waiting for your answer on WhatsApp or Telegram and what came up in the groups you follow, read on this computer by local models only.',
    tryIt: ['Who is waiting for my reply?'],
    place: 'needs',
    howTo: 'Turn on WhatsApp (macOS) or Telegram in Settings → Privacy → Messages privacy, then choose what to follow, chat by chat, in Inbox → Following.',
    needs: [{ plugin: 'needs-you' }],
    keywords: ['whatsapp', 'telegram', 'reply', 'messages', 'waiting', 'groups', 'וואטסאפ', 'ווטסאפ', 'טלגרם', 'הודעות', 'מחכה', 'קבוצות', 'לענות'],
    guide: '8. Apps',
  },
  {
    id: 'coding',
    title: 'Code with agents',
    summary: 'Projects lists your projects with their status. Ask about one, or hand a coding job to Claude Code, Codex, Antigravity or a local model; it works on a new branch in its own folder.',
    tryIt: ['Add a dark mode toggle in my-app with Claude Code', 'What changed in my-app this week?'],
    place: 'projects',
    howTo: 'Set your projects folder in Settings → Brain & learning, and install Claude Code or Codex. Their paths can be set in Settings → AI models.',
    needs: [{ plugin: 'projects' }],
    keywords: ['code', 'coding', 'project', 'claude code', 'codex', 'branch', 'git', 'github', 'job', 'קוד', 'פרויקט', 'סוכן', 'בראנץ׳', 'גיט'],
    guide: '8. Apps',
  },
  {
    id: 'meetings',
    title: 'Notes of meetings and calls',
    summary: 'Record a meeting (your microphone and the call’s sound) or import a recording. Whisper on this computer writes it out, then Hollo writes the summary, decisions and action items into the Brain.',
    tryIt: ['Record this meeting', 'What did we decide about the launch?', 'What did I promise in yesterday’s call?'],
    place: 'meetings',
    howTo: 'Open Meetings and press Start recording, or drop a recording there. On a Mac, allow Hollo under Privacy & Security → Screen & System Audio Recording to include the other side of a call. Phone calls: record them in the iPhone’s Phone app (Notes → Call Recordings) or the Android recorder, and share the file to the watched folder.',
    needs: [{ plugin: 'meetings' }],
    keywords: ['meeting', 'meetings', 'record', 'recording', 'transcript', 'transcribe', 'minutes', 'call notes', 'zoom', 'teams', 'action items', 'פגישה', 'פגישות', 'הקלטה', 'להקליט', 'תמלול', 'סיכום', 'סיכומי', 'שיחת טלפון', 'זום'],
    guide: '8. Apps',
  },
  {
    id: 'chatfiles',
    title: 'Files people send you',
    summary: 'Inbox → Files finds the photos and documents people sent you on WhatsApp and Telegram and saves them in a folder on this computer, sorted by chat: on its own, or after asking you, as you set for each chat. From chats you don’t follow, only files that look important come up.',
    tryIt: ['What files did I get on WhatsApp this week?', 'Keep the PDF Tom sent'],
    place: 'needs',
    howTo: 'Open Inbox → Files and turn files on. Set each chat to Auto-save, Ask me or Off in Inbox → Following. It looks every few hours; choose Keep or Skip there or in chat. WhatsApp files work on a Mac; Telegram files on Mac and Windows.',
    needs: [{ plugin: 'needs-you' }],
    keywords: ['files', 'photos', 'documents', 'pdf', 'attachments', 'sent me', 'save', 'whatsapp', 'telegram', 'קבצים', 'תמונות', 'מסמכים', 'שלחו לי', 'קובץ', 'לשמור', 'צרופות'],
    guide: '8. Apps',
  },
  {
    id: 'mac-apps',
    title: 'Your Mac apps',
    summary: 'Hollo reads Calendar, Reminders, Notes, Contacts and Mail when you ask. Mail is read by local models only.',
    tryIt: ['What’s on my calendar on Thursday?', 'Find my note about the trip'],
    place: 'settings:plugins',
    howTo: 'Turn on Mac Control in Connections and the Mac apps plugin. macOS asks before the first use of each app.',
    needs: [{ plugin: 'mac-apps' }],
    platforms: ['darwin'],
    keywords: ['calendar', 'reminders', 'notes', 'contacts', 'mail', 'יומן', 'תזכורות', 'פתקים', 'אנשי קשר'],
    guide: '8. Apps',
  },
  {
    id: 'telegram',
    title: 'A private line on Telegram',
    summary: 'Talk to Hollo from Telegram through your own bot: questions, and Yes/No buttons for actions.',
    tryIt: ['Send /pair to your bot with the code from Connections'],
    place: 'connections',
    howTo: 'Make a bot with @BotFather, paste its token into Connections → Telegram Bot, then pair your chat with the code shown there.',
    needs: [{ connector: 'telegram' }],
    keywords: ['telegram', 'bot', 'botfather', 'pair', 'טלגרם', 'בוט'],
    guide: '11. Telegram: a private line to Hollo',
  },
  {
    id: 'phone',
    title: 'Hollo on your phone',
    summary: 'Use Hollo from your phone as a private app served by this computer, at home on Wi-Fi or anywhere with Tailscale.',
    tryIt: ['Scan the code in Settings → Devices → Phone pairing'],
    place: 'settings:phone',
    howTo: 'Settings → Devices → Phone pairing: turn it on and scan the code. For anywhere, install Tailscale on both devices.',
    keywords: ['phone', 'mobile', 'iphone', 'android', 'tailscale', 'remote', 'pair', 'טלפון', 'נייד', 'אייפון', 'מרחוק'],
    guide: '10. Hollo on your phone',
  },
  {
    id: 'plugins',
    title: 'Add apps',
    summary: 'Everything you add to Hollo is an app. Get one from the Gallery (free), or make your own; both end up in Apps → My apps, where you open them, pin them as tabs, or share the ones you built.',
    tryIt: ['More → Apps → Gallery', 'Add an app from a file'],
    place: 'plugins',
    howTo: 'More → Apps has My apps (every app you have: open it, pin it, or share one you built from its ··· menu) and the Gallery (add one, or add one from a file). Make an app asks three questions; the AI here or a coding agent builds it, and you review it first. Its ··· menu turns each one on or off.',
    keywords: ['app', 'apps', 'gallery', 'plugin', 'extension', 'mcp', 'install', 'connect', 'add', 'integration', 'api', 'פלאגין', 'תוסף', 'להתקין', 'לחבר', 'חיבור', 'אינטגרציה'],
    guide: '8. Apps',
  },
  {
    id: 'calendar',
    title: 'Keep one calendar, with holidays',
    summary: 'Calendar is one place for your own events (kept in Hollo, copied to Google, Microsoft 365 or this computer’s calendar if you choose), every connected calendar and app, and the holidays you follow, in English and Hebrew.',
    tryIt: ['Add dinner with Dana on Friday at 20:00', 'When is Hanukkah?', 'More → Calendar → Choose holidays…'],
    place: 'calendar',
    howTo: 'More → Calendar. + Event adds one (or ask in chat). A calendar’s ··· sets its name, colour and Also copy to. Tick a calendar to show or hide it. Choose holidays… picks the traditions you follow and the chat notes the day before and on the day.',
    keywords: ['calendar', 'event', 'events', 'holiday', 'holidays', 'schedule', 'google calendar', 'outlook', 'יומן', 'לוח שנה', 'אירוע', 'חג', 'חגים', 'לוח'],
    guide: '7. Today, Calendar, Discover and Routines',
  },
  {
    id: 'usage',
    title: 'See what your models cost',
    summary: 'Usage shows every call to every model, local and cloud: calls, tokens, answer time, cost, what ran on this computer, and which features use which models. Only numbers are kept, never what you asked.',
    tryIt: ['More → Usage'],
    place: 'usage',
    howTo: 'Open More → Usage and pick a day, week or month. Overview, Sources, Features and Routing each show one side of it; Export CSV downloads every call.',
    keywords: ['usage', 'cost', 'costs', 'price', 'tokens', 'spend', 'bill', 'statistics', 'stats', 'שימוש', 'עלות', 'עלויות', 'טוקנים', 'סטטיסטיקה', 'כמה עולה'],
    guide: '2. Choosing your AI',
  },
  {
    id: 'updates',
    title: 'Stay up to date',
    summary: 'Hollo checks its releases, updates itself (on a Mac without Apple signing it opens the new version for you to drag in), backs up your settings first, and can go back to the version before.',
    tryIt: ['Settings → About & updates → Check now'],
    place: 'settings:updates',
    howTo: 'Settings → About & updates on the computer: Check now, What’s new, automatic updates on or off, Stable or Beta, and Go back. A copy run from source updates with git pull.',
    keywords: ['update', 'updates', 'upgrade', 'new version', 'version', 'release', 'go back', 'rollback', 'downgrade', 'עדכון', 'עדכונים', 'גרסה', 'גרסה חדשה', 'לחזור לגרסה'],
    platforms: ['darwin', 'win32'],
    guide: '1. Install and first launch',
  },
];

/** How to connect each built-in connector, in one line (for Help's list). */
export const CONNECT_HOW: Record<string, string> = {
  mac_system: 'Turn it on. macOS asks for permission the first time Hollo opens or reads an app.',
  weather: 'Turn it on and set your city in Settings → Profile. No key needed.',
  web_search: 'Turn it on. Works without a key; a search API key gives better results.',
  feeds: 'Turn it on, then add YouTube channels, X accounts, podcasts or RSS feeds in its settings.',
  music: 'Turn it on and choose Spotify or YouTube Music.',
  email: 'Add your SMTP server, user and an app password in its settings.',
  google_workspace: 'Sign in with Google in its settings to read Calendar and Gmail.',
  home_assistant: 'Enter your Home Assistant address and a long-lived access token.',
  telegram: 'Create a bot with @BotFather, paste its token, then pair your chat with the code shown.',
  whatsapp: 'Enter a WhatsApp Cloud API token and number, or a webhook bridge address.',
  whatsapp_self: 'macOS: turn it on and give Hollo Accessibility permission. Start a message in “Message yourself” with Hollo’s name.',
  whatsapp_line: 'Mac or Windows: add your Business number’s ID, token and app secret, set up the relay with a Cloudflare token, then paste the Callback URL and Verify token in your Meta app.',
  projects: 'Set your projects folder in Settings → Brain & learning, and install Claude Code or Codex.',
};

// ---------- Finding the right part of the guides ----------

export interface GuideSection {
  doc: string;
  heading: string;
  text: string;
}

/** The guide split at its ## and ### headings (the text before the first heading is left out). */
export function splitGuide(markdown: string, doc: string): GuideSection[] {
  const out: GuideSection[] = [];
  let current: GuideSection | null = null;
  let inFence = false;
  for (const line of markdown.split(/\r?\n/)) {
    if (/^```/.test(line)) inFence = !inFence;
    const m = !inFence && /^(#{2,3})\s+(.+)$/.exec(line);
    if (m) {
      if (current) out.push(current);
      current = { doc, heading: m[2].trim(), text: '' };
      continue;
    }
    if (current) current.text += line + '\n';
  }
  if (current) out.push(current);
  return out.map((s) => ({ ...s, text: s.text.trim() })).filter((s) => s.text);
}

const STOP = new Set('the and for with that this what how can does you your are not from have will into when where which who why use using about there their them then than its just make need want get set any all one out add'.split(' '));

export function words(text: string): string[] {
  return (text.toLowerCase().match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu) || [])
    .map((w) => w.replace(/['’]s$/, ''))
    .filter((w) => w.length >= 3 && !STOP.has(w));
}

/** The features a question is about, best first (keywords in any language). */
export function featuresFor(question: string, features: HelpFeature[] = HELP_FEATURES): HelpFeature[] {
  const q = ` ${question.toLowerCase()} `;
  return features
    .map((f) => ({ f, score: f.keywords.filter((k) => q.includes(k.toLowerCase())).length }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .map((x) => x.f);
}

/** The guide sections that best answer a question. */
export function pickSections(question: string, sections: GuideSection[], max = 3): GuideSection[] {
  const qWords = new Set(words(question));
  const boosted = new Set(featuresFor(question).map((f) => f.guide));
  const scored = sections.map((s, i) => {
    const head = new Set(words(s.heading));
    const body = words(s.text);
    let score = 0;
    for (const w of qWords) {
      if (head.has(w)) score += 4;
      const hits = body.filter((b) => b === w || (w.length > 4 && b.startsWith(w))).length;
      score += Math.min(hits, 5);
    }
    if (boosted.has(s.heading)) score += 8;
    return { s, score, i };
  });
  return scored
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score || a.i - b.i)
    .slice(0, max)
    .map((x) => x.s);
}

// ---------- The helper ----------

export interface HelpStatus {
  platform?: string;
  /** Plugins with their state ("On", "Off", "Waiting for WhatsApp or Telegram") */
  plugins: Array<{ id: string; name: string; state: string; source: 'builtin' | 'user' | 'personal' }>;
  /** Ready-made plugins not installed yet */
  catalog: Array<{ id: string; name: string; description: string }>;
  connectors: Array<{ id: string; name: string; enabled: boolean; status: string }>;
  codingAgents: string[];
}

/** The live state, short, so the helper knows what is already set up. */
export function statusBlock(s: HelpStatus): string {
  const lines = [
    `Computer: ${s.platform === 'darwin' ? 'macOS' : s.platform === 'win32' ? 'Windows' : s.platform || 'unknown'}.`,
    `Plugins: ${s.plugins.map((p) => `${p.name} [${p.id}] (${p.state}${p.source === 'user' ? ', installed by the user' : ''})`).join('; ') || 'none'}.`,
    `Ready-made plugins not installed yet: ${s.catalog.map((c) => `${c.name} [${c.id}]: ${c.description}`).join('; ') || 'none'}.`,
    `Connections: ${s.connectors.map((c) => `${c.name} [${c.id}] (${c.enabled ? (c.status === 'online' ? 'connected' : `on, ${c.status}`) : 'off'})`).join('; ') || 'none'}.`,
    `Coding agents on this computer: ${s.codingAgents.join(', ') || 'none'}.`,
  ];
  return lines.join('\n');
}

export function helpSystem(assistantName: string): string {
  return `You are ${assistantName}, a personal assistant app, answering in its Help screen. The user asks how to use the app, what it can do, how to connect things or how to add plugins.

Rules:
- Answer from the GUIDE and STATUS below only. If they don't say, say you're not sure and point to the closest place in the app. Never invent settings, buttons or plugins.
- Answer in the language the user writes in. Keep names of screens and buttons in English, as the app shows them.
- Be short and practical: numbered steps when there are steps, at most about 120 words.
- Use STATUS: say when something is already connected or on, and what is missing.
- End with up to 3 buttons, each on its own line, chosen from these only:
  [[open:PLACE]] where PLACE is one of: ${Object.keys(HELP_PLACES).join(', ')}
  [[install:ID]] for a ready-made plugin that is not installed yet (ID from STATUS)
  [[build]] when the user wants a plugin or integration that doesn't exist yet (the app then offers to write it, or have a coding agent build it)
  [[try:TEXT]] a short thing the user can say in the chat to try a feature`;
}

export interface HelpTurn {
  role: 'user' | 'assistant';
  text: string;
}

export function helpUser(question: string, sections: GuideSection[], status: string, features: HelpFeature[], history: HelpTurn[] = []): string {
  const map = features.map((f) => `- ${f.title}: ${f.summary}${f.howTo ? ` How: ${f.howTo}` : ''}${f.place ? ` (place: ${f.place})` : ''}`).join('\n');
  const guide = sections.map((s) => `### ${s.heading} (${s.doc})\n${s.text.slice(0, 2600)}`).join('\n\n');
  const past = history.slice(-6).map((t) => `${t.role === 'user' ? 'User' : 'You'}: ${t.text.slice(0, 600)}`).join('\n');
  return [
    `FEATURES\n${map}`,
    guide ? `GUIDE\n${guide}` : '',
    `STATUS\n${status}`,
    past ? `EARLIER IN THIS HELP CHAT\n${past}` : '',
    `QUESTION\n${question.trim().slice(0, 1200)}`,
  ].filter(Boolean).join('\n\n');
}

export type HelpAction =
  | { kind: 'open'; place: string; label: string; view: string }
  | { kind: 'install'; id: string }
  | { kind: 'build' }
  | { kind: 'try'; text: string };

/** The answer without its button tags, and the buttons (unknown places and plugins are dropped). */
export function parseHelpAnswer(answer: string, installable: string[] = []): { text: string; actions: HelpAction[] } {
  const actions: HelpAction[] = [];
  const seen = new Set<string>();
  const text = answer.replace(/\[\[\s*(open|install|build|try)\s*(?::\s*([^\]]*?))?\s*\]\]/gi, (_m, kind: string, arg = '') => {
    const k = kind.toLowerCase();
    const a = String(arg).trim();
    const key = `${k}:${a.toLowerCase()}`;
    if (seen.has(key) || actions.length >= 4) return '';
    if (k === 'open' && HELP_PLACES[a.toLowerCase()]) {
      const p = HELP_PLACES[a.toLowerCase()];
      actions.push({ kind: 'open', place: a.toLowerCase(), label: p.label, view: p.view });
    } else if (k === 'install' && installable.includes(a.toLowerCase())) {
      actions.push({ kind: 'install', id: a.toLowerCase() });
    } else if (k === 'build') {
      actions.push({ kind: 'build' });
    } else if (k === 'try' && a) {
      actions.push({ kind: 'try', text: a.slice(0, 200) });
    } else return '';
    seen.add(key);
    return '';
  });
  return { text: text.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim(), actions };
}

/** Whether a feature works here, and if not, what is missing (for its status chip). */
export function featureState(
  f: HelpFeature,
  ctx: { platform?: string; activePlugins: string[]; enabledConnectors: string[]; codingAgents: string[] },
): { ready: boolean; supported: boolean } {
  const supported = !f.platforms?.length || !ctx.platform || f.platforms.includes(ctx.platform);
  if (!supported) return { ready: false, supported };
  if (!f.needs?.length) return { ready: true, supported };
  const ready = f.needs.some((n) =>
    n.connector ? ctx.enabledConnectors.includes(n.connector)
      : n.plugin ? ctx.activePlugins.includes(n.plugin)
        : n.codingAgent ? ctx.codingAgents.length > 0
          : n.claudeCli ? ctx.codingAgents.includes('claude')
            : true);
  return { ready, supported };
}
