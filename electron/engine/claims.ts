/**
 * "I've prepared that email draft" with no tool behind it: a small model sometimes says a step is done
 * without calling the tool. Pure, tested.
 */

/** The request asks Hollo to do something on the computer or in an account (not just to answer) */
export function asksForAction(request: string): boolean {
  return /\b(?:draft|e-?mail|send|write (?:an? )?(?:email|note|message)|add|create|make (?:a|an) (?:note|event|task)|schedule|book|put .* (?:in|on) my|cancel|delete|move|open|mark .* (?:done|complete)|text|message)\b/i.test(request)
    || /(?:^|\s)(?:תכין|הכן|תכתוב|כתוב|תשלח|שלח|תוסיף|הוסף|תקבע|קבע|תיצור|צור|תבטל|בטל|תמחק|מחק|תזיז|הזז|תפתח|פתח|תסמן|סמן)(?=\s|$)|טיוטה|מייל/.test(request);
}

/** The reply says a step was done: drafted, prepared, opened, sent, added, scheduled… */
export function claimsActionDone(reply: string): boolean {
  return /\b(?:I(?:'ve| have)|I)\s+(?:just\s+)?(?:prepared|drafted|opened|created|sent|added|scheduled|booked|cancell?ed|deleted|moved|marked|written|saved|set up)\b|\b(?:draft|email|message|event|note|task|meeting|appointment) (?:is|has been|was) (?:ready|prepared|drafted|opened|created|sent|added|scheduled|saved|cancell?ed|deleted|moved)\b|\b(?:done|all set)[.!]/i.test(reply)
    || /(?:^|\s)(?:הכנתי|ניסחתי|פתחתי|יצרתי|שלחתי|הוספתי|קבעתי|ביטלתי|מחקתי|הזזתי|סימנתי|שמרתי|כתבתי)(?=\s|[.,!]|$)|(?:הטיוטה|המייל|ההודעה|האירוע|הפתק|המשימה|הפגישה)\s+(?:מוכ[ןנ]|נשלח|נוצר|נוסף|נקבע|נפתח|נשמר)/.test(reply);
}

/** The reply says something was read or searched ("I've read the file", "חיפשתי בתיקייה") */
export function claimsReadDone(reply: string): boolean {
  return /\b(?:I(?:'ve| have)?|I)\s+(?:just\s+)?(?:read|searched|looked (?:at|through|in)|checked|found|opened|went through|scanned)\b|\bthe file (?:says|contains|reads)\b/i.test(reply)
    || /(?:^|\s)(?:קראתי|חיפשתי|בדקתי|מצאתי|פתחתי|עברתי על)(?=\s|[.,!]|$)|בקובץ כתוב|הקובץ אומר/.test(reply);
}

export function notReadText(he: boolean): string {
  return he
    ? 'לא קראתי את הקובץ: שום כלי לא רץ, אז אין לי את התוכן שלו. תן לי את הנתיב המלא, למשל ‎~/Documents/file.txt, ואקרא אותו.'
    : "I didn't read the file: no tool ran, so I don't have its contents. Give me its full path, like ~/Documents/file.txt, and I'll read it.";
}

export function notDoneText(he: boolean): string {
  return he
    ? 'לא עשיתי את זה עדיין: לא הפעלתי שום כלי, אז שום דבר לא נוצר ולא נשלח. תבקש שוב, ואם זה חוזר, נסה מודל אחר.'
    : "I haven't done that yet: no tool ran, so nothing was created or sent. Ask again, and if it happens again, try another model.";
}

// ---------- "Saved to memory" with nothing saved ----------

/** "תזכור ש…", "remember that…": the user asks Hollo to keep something in memory (not "do you remember…?") */
export function asksToRemember(request: string): boolean {
  const t = request.trim();
  if (/\b(?:do|did|can) you remember\b|\bremember when\b|\?\s*$/i.test(t) && !/\bremember (?:that|this)\b/i.test(t)) return false;
  return /\b(?:please\s+)?remember (?:that|this|my|me|:)|\bdon'?t forget (?:that|my|this)|\b(?:save|keep|put|store|add) (?:this|that|it)? ?(?:to|in) (?:your )?memory\b|\bnote (?:that|down)\b/i.test(t)
    || /(?:^|\s)(?:תזכור|זכור|תזכרי|זכרי|תזכרו)(?=\s|[:,]|$)|אל תשכח(?:י)? ש|(?:תרשום|רשום|תשמור|שמור|תרשמי|תשמרי)\s+(?:לך|את זה|בזיכרון|ש)|(?:^|\s)(?:תשמור|שמור)\s+\S+\s+בזיכרון/.test(t);
}

/** The reply says it was kept: "שמרתי את זה בזיכרון", "I'll remember that", "Noted!" */
export function claimsMemorySaved(reply: string): boolean {
  return /\b(?:I'?ll|I will) (?:remember|keep (?:that|this|it) in mind)\b|\b(?:saved|stored|added|noted|kept|put)\b[^.!?\n]{0,25}\b(?:memory|mind)\b|\bI(?:'ve| have)? (?:noted|saved|stored|remembered)\b|\bnoted[.!]/i.test(reply)
    || /(?:^|\s)(?:שמרתי|רשמתי|זכרתי|אזכור|הוספתי לזיכרון|זה נשמר|נשמר בזיכרון|רשום אצלי|שמור אצלי)(?=\s|[.,!]|$)/.test(reply);
}

/** What to keep, from "תזכור שהחניה בקומה 3" → "החניה בקומה 3"; null if nothing is left */
export function rememberFact(request: string): { title: string; content: string } | null {
  let t = request.trim()
    .replace(/^(?:hey\s+)?(?:hollo|הולו)[,:]?\s*/i, '')
    .replace(/^(?:please\s+|בבקשה\s+)/i, '');
  t = t
    .replace(/^(?:please\s+)?(?:remember|don'?t forget|note(?: down)?|(?:save|keep|store|put) (?:this |that |it )?(?:to|in) (?:your )?memory)\s*(?:that\s+|:\s*|,\s*)?/i, '')
    .replace(/^(?:תזכור|זכור|תזכרי|זכרי|תזכרו|אל תשכח(?:י)?|(?:תרשום|רשום|תרשמי|תשמור|שמור|תשמרי)(?:\s+לך)?(?:\s+בזיכרון)?)(?:\s+ש(?=\S)|\s*[:,]\s*|\s+)/, '')
    .replace(/\s*(?:בבקשה|please)[.!]?\s*$/i, '')
    .trim();
  if (t === request.trim() || t.length < 3) return null;
  const content = t.replace(/[.!]+$/, '').trim().slice(0, 4000);
  const words = content.split(/\s+/);
  const title = (words.length > 7 ? `${words.slice(0, 7).join(' ')}…` : content).slice(0, 80);
  return { title, content };
}

export function memoryNotSavedText(he: boolean): string {
  return he
    ? 'לא שמרתי את זה בזיכרון, ושום דבר לא נשמר. תבקש שוב, למשל "תזכור ש…". אם זה חוזר, בדוק בהגדרות שהזיכרון פועל.'
    : "I didn't save that to memory, so nothing was kept. Ask again, like \"remember that…\". If it happens again, check that Memory is on in Settings.";
}

export type UnbackedClaim = 'memory' | 'reminder' | 'action';

/**
 * The reply says something was done that only a tool can do, for a request that asked for it.
 * Called only when the reply carried no tool call: then the claim has nothing behind it.
 */
export function unbackedClaim(request: string, reply: string, claimsReminder: (r: string) => boolean): UnbackedClaim | null {
  if (asksToRemember(request) && (claimsMemorySaved(reply) || claimsActionDone(reply))) return 'memory';
  if (/remind|תזכיר|תזכורת|הזכר/i.test(request) && claimsReminder(reply)) return 'reminder';
  if (asksForAction(request) && claimsActionDone(reply)) return 'action';
  return null;
}

/** One more try, told plainly: the reply said it was done, but no tool tag came with it */
export function forceToolNudge(kind: UnbackedClaim, reply: string): string {
  const said = reply.replace(/\s+/g, ' ').trim().slice(0, 160);
  const which = kind === 'memory'
    ? 'Use connector="memory", action="save" with a short title and the fact as content, in the user\'s language.'
    : kind === 'reminder'
      ? 'Use connector="reminders" to set the reminder the user asked for.'
      : 'Use the connector and action that do what the user asked.';
  return [
    'IMPORTANT, correction: your previous reply was',
    `"${said}"`,
    'but it had NO [[ORION_ACTION:...]] tag, so nothing actually happened. Saying something is saved, set, sent or created does not do it; only the tag does.',
    `Reply again now: first the [[ORION_ACTION:{"connector":"...","action":"...","params":{...}}]] tag that does it, then one short sentence. ${which}`,
    'If you truly cannot do it with the tools you have, say plainly that you did not do it.',
  ].join('\n');
}
