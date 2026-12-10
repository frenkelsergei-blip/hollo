import { TaskCategory, TaskClassification } from '../types';

export interface CategoryRule {
  category: TaskCategory;
  patterns: RegExp[];
  weight: number;
  connectors?: string[];
}

const CATEGORY_RULES: CategoryRule[] = [
  {
    category: 'mission_delegation',
    patterns: [
      /תאציל|האצלה|סוכנים במקביל|צוות סוכנים|תפרק למשימות/,
      /\b(delegate|multi-agent|agent mission|dispatch (?:a )?mission|dispatch agents|team of agents|run qa and build|parallel agents)\b/i,
      /\b(plan and execute|break down into tasks|assign to models|orchestrate)\b/i,
    ],
    weight: 4,
  },
  {
    category: 'home_family',
    patterns: [
      /לוח (?:ה)?משפחה|יומן (?:ה)?משפחה|לו"?ז|ביומן|היומן|יומן שלי|המשימות שלי|רשימת (?:ה)?קניות|קניות|איסוף מ?(?:ה)?גן|ארוחת ערב משפחתית|משק הבית|פגיש(?:ה|ות)|אירוע(?:ים)?|מה יש לי (?:היום|מחר|השבוע|בשבוע|ב?סופ"?ש|הערב|הבוקר|אחה"?צ)|מה מתוכנן|מה התוכניות|מה בתוכנית|האם אני פנוי|מתי אני פנוי/,
      /\b(family schedule|family calendar|my schedule|my calendar|my tasks|my events|my day|my agenda|agenda|appointments?|meetings? (?:today|tomorrow|this week)|our home|groceries|shopping list|kinder|pickup|family dinner|household|smart home)\b/i,
      /\bwhat(?:'s| is| do i have| have i got)? (?:on |planned )?(?:for )?(?:today|tomorrow|tonight|this (?:morning|afternoon|evening|week|weekend))\b|\bam i (?:free|busy)\b/i,
    ],
    weight: 3.8,
    // 'calendar' = whichever calendar source is connected (an extension, Google, the Mac)
    connectors: ['calendar'],
  },
  {
    category: 'messaging',
    patterns: [
      /וואטסאפ|ווטסאפ|טלגרם|מייל|אימייל|דואר|הודעה ל|תשלח הודעה|תענה ל|תנסח מייל|המיילים/,
      /\b(telegram|whatsapp|email|e-mail|mail|inbox|send a message|message to|reply to|draft email|notify on)\b/i,
    ],
    weight: 3.4,
    connectors: ['telegram', 'email', 'whatsapp'],
  },
  {
    category: 'coding',
    patterns: [
      /קוד|באג|דיבאג|תכנות|פונקציה|סקריפט|ריפקטור|קומפיל|שגיאת (?:קומפילציה|ריצה)|ריפו|גיט/,
      /\b(code|bug|debug|refactor|typescript|javascript|python|rust|react|three\.js|electron|tauri|sql|api|endpoint|compile|stack trace|unit test|git|repo|dockerfile)\b/i,
      /```[\s\S]*```/,
    ],
    // Above research: "debug the game loop" is coding even though "game" is a research word
    weight: 3.3,
  },
  {
    category: 'architecture',
    patterns: [
      /ארכיטקטורה|תכנון מערכת|יתרונות וחסרונות|סקיילביליות|ביקורת אבטחה|השוואת גישות/,
      /\b(architecture|system design|trade-?off|scalability|microservices|protocol|security audit|rfc|blueprint|compare approaches|deep analysis)\b/i,
    ],
    weight: 3.1,
  },
  {
    category: 'automation',
    patterns: [
      /אוטומציה|תאטמט|כל בוקר|כל יום ב|כל שבוע|תזמן|תתזמן|טריגר|וובהוק/,
      /\b(automate|automation|workflow|cron|every morning|every day|trigger|pipeline|webhook|mcp server|connect to)\b/i,
    ],
    weight: 2.8,
  },
  {
    category: 'research',
    patterns: [
      /\b(research|summarize|analyze|compare|benchmark|market|literature|explain in detail|investigate|report on)\b/i,
      /\b(nba|nfl|mlb|nhl|ufc|f1|premier league|champions league|score|game|match|standings|playoffs|who won|stock price|bitcoin|crypto|news|latest|what happened|release date|exchange rate)\b/i,
      /תוצא(ה|ות)|משחק|ניצח|ליגה|טבלה|חדשות|מה קרה|מחיר|מניה|מניות|ביטקוין|שער הדולר|מחקר|השוואה|תסכם|סכם לי/,
    ],
    weight: 3.2,
  },
  {
    category: 'creative',
    patterns: [
      /תכתוב (?:לי )?(?:סיפור|שיר|פוסט)|שיר על|סיפור על|סיעור מוחות|סלוגן|מצגת|פוסט לבלוג/,
      /\b(write a story|poem|brainstorm|tagline|design concept|copywriting|blog post|presentation|pitch)\b/i,
    ],
    weight: 2.3,
  },
];

/** Hebrew gershayim and curly quotes ("לו״ז", Whisper writes them) count as a plain quote */
/** Extensions add words that point at their own connectors (see electron/extensions.ts). */
export function registerClassifierRules(rules: CategoryRule[]): void {
  CATEGORY_RULES.unshift(...rules);
}

export function normalizeQuotes(text: string): string {
  return text.replace(/[\u05F4\u201C\u201D\u201E]/g, '"').replace(/[\u05F3\u2018\u2019]/g, "'");
}

export function classifyTask(prompt: string): TaskClassification {
  const trimmed = normalizeQuotes(prompt.trim());
  const estimatedTokens = Math.max(4, Math.ceil(trimmed.length / 4));
  const scores = new Map<TaskCategory, number>();
  const signals: string[] = [];
  const connectorSet = new Set<string>();

  for (const rule of CATEGORY_RULES) {
    let score = 0;
    for (const pattern of rule.patterns) {
      const match = trimmed.match(pattern);
      if (match) {
        score += rule.weight;
        signals.push(`${rule.category} ("${match[0].slice(0, 28)}")`);
      }
    }
    if (score > 0) {
      scores.set(rule.category, (scores.get(rule.category) || 0) + score);
      if (rule.connectors) {
        for (const c of rule.connectors) {
          if (c === 'telegram' && !/telegram/i.test(trimmed)) continue;
          if (c === 'whatsapp' && !/whatsapp/i.test(trimmed)) continue;
          if (c === 'email' && !/(email|e-mail|mail|inbox)/i.test(trimmed)) continue;
          connectorSet.add(c);
        }
      }
    }
  }

  if (/\b(mac|mac mini|cpu|ram|disk|system status|tailscale|open app)\b/i.test(trimmed)) {
    connectorSet.add('mac_system');
  }

  if (
    /\b(weather|forecast|temperature|rain|raining|sunny|cloudy|humid|wind|degrees|outside today)\b/i.test(trimmed) ||
    /מזג(\s|-)?ה?אוויר|תחזית|גשם|טמפרטורה|מעלות|שרב|קר בחוץ|חם בחוץ/.test(trimmed)
  ) {
    connectorSet.add('weather');
  }

  // The user's own files ("find the PDF from the bank", "איפה שמרתי את החוזה"): the Files tool, never the web
  if (
    (/\b(find|where|open|locate|look for|search for|my)\b/i.test(trimmed) && /\b(files?|documents?|docs?|pdfs?|screenshots?|spreadsheets?|presentations?|contract|invoice|receipt|scan(ned)?)\b/i.test(trimmed)) ||
    /\bon (my|this) (computer|mac|pc|laptop|desktop)\b/i.test(trimmed) ||
    /(קובץ|קבצים|מסמך|מסמכים|פי ?די ?אף|pdf|צילום מסך|צילומי מסך|קבלה|חשבונית|חוזה|מצגת|טבלת אקסל)/i.test(trimmed) && /(תמצא|מצא|חפש|תחפש|איפה|תפתח|פתח|שמרתי|במחשב|שלי)/.test(trimmed)
  ) {
    connectorSet.add('files');
  }

  // Files people sent in the chats ("what photos did I get on WhatsApp", "שמור את הקובץ שדנה שלחה"): the Chat files plugin
  if (
    (/\b(whats ?app|telegram|chats?|sent me|sent to me)\b/i.test(trimmed) && /\b(files?|documents?|docs?|pdfs?|photos?|pictures?|images?|attachments?)\b/i.test(trimmed)) ||
    (/(וואטסאפ|ווטסאפ|ווצאפ|טלגרם|בצ'?אט|בקבוצה|שלח(ה|ו)? לי)/.test(trimmed) && /(קובץ|קבצים|מסמך|מסמכים|תמונה|תמונות|צרופה|צרופות|pdf)/i.test(trimmed))
  ) {
    connectorSet.add('chat_files');
  }

  // Computer care: disk space, cleanup, installed apps on this computer
  if (
    /\b(disk|storage|free space|space left|running out of space|clean ?up|clear space|installed apps|apps (i|do i) (don'?t|never) use|uninstall|big(gest)? files|recycle bin|empty (the )?trash)\b/i.test(trimmed) ||
    /(מקום (פנוי|בדיסק|במחשב|נשאר)|כמה מקום|מה תופס|הדיסק|נגמר (לי )?המקום|תנקה|לנקות|ניקוי|פח האשפה|לרוקן|אפליקציות (מותקנות|שלא)|להסיר (את )?(האפליקציה|התוכנה)|קבצים (גדולים|כבדים))/.test(trimmed)
  ) {
    connectorSet.add('computer');
  }

  const isPersonalOnly =
    connectorSet.has('computer') ||
    connectorSet.has('files') ||
    connectorSet.has('chat_files') ||
    connectorSet.has('calendar') ||
    connectorSet.has('weather') ||
    connectorSet.has('mac_system') ||
    /\b(my |our |telegram|whatsapp|email)\b/i.test(trimmed) ||
    /הלו"ז שלי|ביומן שלי|המשימות שלי|רשימת קניות|בבית שלנו/.test(trimmed);

  const needsLiveWeb =
    /\b(search|searching|search the web|google|look up|find online|latest|news|current|scores?|games?|match(?:es)?|results?|nba|nfl|mlb|nhl|ufc|f1|soccer|football|basketball|premier league|champions league|who won|what happened|price|prices|stock|bitcoin|btc|eth|crypto|exchange rate|release date|how much|benchmark|compare latest|standings|playoffs|yesterday|the day before|two days ago|last night|this morning|today morning|tonight|right now|2025|2026|league|table|ranking|ranked|position|place in|top scorer|fixtures?|lineup|line-up|injur(y|ed|ies)|transfer|coach|manager of|president of|ceo of|weather in|forecast|open now|opening hours|release|launched|announced|election|polls?|vs\.?|versus|flights?|airfare|hotels?|booking)\b/i.test(
      trimmed
    );

  // Hebrew has no \b word boundaries in JS regex — match Hebrew keywords separately
  const needsLiveWebHe =
    /חדשות|תוצא(ה|ות)|משחק|ניצח|ניצחה|אתמול|הבוקר|הערב|עכשיו|עדכני|אחרון|אחרונה|מחיר|שער ה|מניה|מניות|ביטקוין|קריפטו|בחירות|מה קרה|מה חדש|חפש|תחפש|תבדוק ברשת|באינטרנט|מתי יוצא|כמה עולה|ליגה|טבלה|מקום ה|באיזה מקום|דירוג|מלך השערים|הרכב|פציעה|העברה|מאמן|שעות פתיחה|פתוח עכשיו|הודיע|הכריז|סקר|טיס(ה|ות)|כרטיס טיסה|מלון|מלונות/.test(
      trimmed
    );

  const aboutMyTeam = /\bmy team\b|\bmy club\b|הקבוצה שלי/i.test(trimmed);
  if (aboutMyTeam) scores.set('research', (scores.get('research') || 0) + 4);

  if (((needsLiveWeb || needsLiveWebHe) && !isPersonalOnly) || aboutMyTeam) {
    connectorSet.add('web_search');
  }

  let bestCategory: TaskCategory = 'quick_chat';
  let bestScore = 0;
  for (const [cat, score] of scores.entries()) {
    if (score > bestScore) {
      bestScore = score;
      bestCategory = cat;
    }
  }

  // Web by default (like Perplexity / ChatGPT search): questions that ask for information go to
  // the web, unless they are about the user's own things, small talk, or work needing no outside facts.
  const smallTalk =
    trimmed.length < 40 &&
    (/^(hi|hey|hello|yo|thanks|thank you|ok|okay|cool|nice|great|good (morning|night|evening|afternoon)|how are you|what'?s up|can you hear me|are you there|testing)\b/i.test(trimmed) ||
      /^(אתה שומע אותי|אתה שם|שומע אותי|בדיקה)/.test(trimmed) ||
      // The whole message, not its start: "מה קורה בבורסה היום" is a question for the web
      /^(שלום|היי|הי|תודה(?: רבה)?|בוקר טוב|לילה טוב|ערב טוב|מה נשמע|מה קורה|מה שלומך|מה המצב|מה העניינים|מה איתך|מה הולך|אחלה|סבבה|יופי)(?:\s+\S+)?\s*[?!.]*$/.test(trimmed));
  const assistantMeta =
    /\b(can you (hear|see|help|add|do|remind|set|send|track|remember|answer|talk|chat|work)|what can you do|how do you work|are you (able|ready|working)|tell me what you can)\b/i.test(trimmed) ||
    /אתה יכול (להוסיף|לעזור|להזכיר|לשלוח|לעקוב|לזכור|לענות|לעבוד)|מה אתה יכול לעשות|איך אתה עובד/.test(trimmed);
  const localTopic =
    isPersonalOnly ||
    assistantMeta ||
    /\b(remember|you know about me|about me|my (projects?|files?|notes?|brain|tasks?|calendar|schedule|day|family|wife|kids))\b/i.test(trimmed) ||
    /תזכור|מה אתה יודע עליי|עליי|הפרויקטים שלי|הקבצים שלי|לו"ז|לוז|יומן|משימות|יש לי |שלי(?=[\s?.!,]|$)|אשתי|הילדים|בבית/.test(trimmed);
  const selfContained =
    ['coding', 'creative', 'architecture', 'automation', 'mission_delegation', 'messaging'].includes(bestCategory) ||
    /\b(write|draft|translate|rewrite|rephrase|summari[sz]e this|fix this|explain this code|calculate|convert)\b/i.test(trimmed) ||
    /תכתוב|כתוב לי|תנסח|תתרגם|תרגם|תסכם את|תחשב|חשב לי/.test(trimmed) ||
    /^[\d\s+\-*/().,%=^x×÷]+$/.test(trimmed) ||
    /\d+(\.\d+)?\s*[-+*/×÷x%^]\s*\d+/.test(trimmed);
  const isQuestion =
    /\?\s*$/.test(trimmed) ||
    /^(what|who|when|where|which|why|how|is|are|was|were|do|does|did|can|could|will|would|should|tell me|any news|give me)\b/i.test(trimmed) ||
    /^(מה|מי|מתי|איפה|איזה|איזו|אילו|למה|איך|כמה|האם|יש |תגיד|ספר לי|תן לי)/.test(trimmed);
  if (isQuestion && !smallTalk && !localTopic && !selfContained) connectorSet.add('web_search');

  let complexity: 'low' | 'medium' | 'high' = 'low';
  if (
    estimatedTokens > 180 ||
    bestCategory === 'architecture' ||
    bestCategory === 'mission_delegation' ||
    /\b(step by step|comprehensive|production|full implementation|multi-step|complex)\b/i.test(trimmed)
  ) {
    complexity = 'high';
  } else if (estimatedTokens > 45 || bestCategory === 'coding' || bestCategory === 'research' || bestCategory === 'automation') {
    complexity = 'medium';
  }

  const shouldDelegate =
    bestCategory === 'mission_delegation' ||
    (complexity === 'high' && /\b(and also|then|multiple|parallel|both)\b/i.test(trimmed));

  const confidence = bestScore === 0 ? 0.65 : Math.min(0.98, 0.62 + bestScore * 0.08);

  return {
    category: bestCategory,
    complexity,
    estimatedTokens,
    shouldDelegate,
    suggestedConnectors: Array.from(connectorSet),
    confidence: Number(confidence.toFixed(2)),
    signals: signals.length > 0 ? signals.slice(0, 4) : ['general conversational intent'],
  };
}
