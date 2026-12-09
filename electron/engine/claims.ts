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
