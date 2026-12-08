/**
 * Answers that failed the user ("I don't have live data…"): the router retries them with a web search
 * or a stronger model, and the voice doesn't start reading them aloud. Pure, shared with the renderer.
 */
const HEBREW = /[\u0590-\u05FF]/g;

/**
 * Does a (local) answer look like it failed the user? Then a stronger model gets a go.
 * Returns the reason, or null when the answer looks fine.
 */
export function weakAnswerReason(answer: string, prompt: string): string | null {
  const text = answer.replace(/\[\[ORION_ACTION:[\s\S]*?\]\]/g, '').trim();
  const hasAction = /\[\[ORION_ACTION:/.test(answer);
  if (hasAction) return null; // it is using a tool — that is the right move
  if (text.length < 6 && prompt.trim().length > 20) return 'empty answer';
  if (
    /\b(I (don't|do not|can't|cannot) (have )?(access|browse|retrieve|check)|I (am|'m) (not able|unable) to (access|browse|check|provide real)|as an AI( language model)?|my (knowledge|training) (cutoff|data)|I don't have (the )?(current|live|real-time|up-to-date))/i.test(text) ||
    /(אין לי גישה|לא יכול(ה)? לגשת|אינני יכול|אין לי מידע עדכני|כמודל שפה|לא הצלחתי (למצוא|לאמת|לקבוע)|לא מצאתי|לא אוכל לקבוע|לא ניתן לקבוע|אין לי אפשרות לבדוק|ממליץ לבדוק (את )?(האתר|באתר|באפליקציה))/.test(text) ||
    /\b(I (couldn't|could not|was unable to|am unable to) (find|verify|determine|confirm|locate)|(couldn't|could not) find (the|any|a)|no (reliable )?(information|results|data) (about|on|for)|I recommend checking)\b/i.test(text)
  ) {
    return 'said it could not answer';
  }
  if (/\[(Temperature|Your Name|insert|Name|Date|Time|City)[^\]]*\]/i.test(text)) return 'left placeholders';
  const lines = text.split('\n').map((l) => l.trim()).filter((l) => l.length > 12);
  if (lines.length >= 4 && new Set(lines).size <= lines.length / 2) return 'repeated itself';
  const promptHe = (prompt.match(HEBREW) || []).length > prompt.replace(/\s/g, '').length * 0.3;
  if (promptHe && text.length > 60 && (text.match(HEBREW) || []).length < text.replace(/\s/g, '').length * 0.2) {
    return 'answered a Hebrew question in another language';
  }
  return null;
}
