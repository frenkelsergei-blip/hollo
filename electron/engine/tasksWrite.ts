/**
 * To-dos in the computer's own task list: Apple Reminders on a Mac (synced to the iPhone through
 * iCloud), Outlook tasks on Windows (the same list as Microsoft To Do when it syncs). A to-do can have
 * a due day or a due time; a due time also alerts on those devices. Pure, so it is tested; macSystem.ts
 * runs the scripts.
 */
import { parseClock } from './reminders';

export interface TaskDraft {
  title: string;
  /** ms of the due day's midnight (dueHasTime false) or of the due time */
  due?: number;
  dueHasTime: boolean;
  notes?: string;
  list?: string;
  priority?: 'high' | 'medium' | 'low';
}

export interface FoundTask {
  id: string;
  list: string;
  title: string;
  due: string; // ISO or ''
}

const HE = /[֐-׿]/;
const DATE_ONLY = /^(\d{4})-(\d{1,2})-(\d{1,2})$/;

function dayStart(s: string): number | null {
  const m = s.trim().match(DATE_ONLY);
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return d.getMonth() === Number(m[2]) - 1 ? d.getTime() : null;
}

const PRIORITIES: Record<string, TaskDraft['priority']> = { high: 'high', urgent: 'high', important: 'high', medium: 'medium', normal: 'medium', low: 'low', גבוהה: 'high', דחוף: 'high', דחופה: 'high', בינונית: 'medium', נמוכה: 'low' };

/** {title, due?: "YYYY-MM-DD" | "YYYY-MM-DD HH:mm", notes?, list?, priority?} */
export function readTaskParams(params: Record<string, unknown>, now: Date): TaskDraft | { error: string } {
  const title = String(params.title ?? params.text ?? params.task ?? '').replace(/\s+/g, ' ').trim().slice(0, 200);
  const he = HE.test(title);
  if (!title) return { error: 'What should the to-do say?' };
  const rawDue = String(params.due ?? params.dueDate ?? params.date ?? '').trim();
  let due: number | undefined;
  let dueHasTime = false;
  if (rawDue) {
    const day = dayStart(rawDue);
    if (day !== null) due = day;
    else {
      const t = parseClock(rawDue, now);
      if (t === null) return { error: he ? `לא הבנתי את תאריך היעד "${rawDue}". תן למשל 2026-12-10 או 2026-12-10 18:00.` : `I couldn't read the due date "${rawDue}". Give one like 2026-12-10 or 2026-12-10 18:00.` };
      due = t;
      dueHasTime = true;
    }
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    if ((dueHasTime ? due < now.getTime() - 60_000 : due < today)) return { error: he ? 'תאריך היעד הזה כבר עבר.' : 'That due date has already passed.' };
  }
  const opt = (v: unknown, max: number) => (v === undefined || v === null || !String(v).trim() ? undefined : String(v).trim().slice(0, max));
  const priority = PRIORITIES[String(params.priority ?? '').trim().toLowerCase()];
  return { title, due, dueHasTime, notes: opt(params.notes ?? params.body, 2000), list: opt(params.list, 80), priority };
}

export function dueText(t: TaskDraft, he: boolean): string {
  if (t.due === undefined) return '';
  const d = new Date(t.due);
  const day = d.toLocaleDateString(he ? 'he-IL' : 'en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
  return t.dueHasTime ? `${day} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}` : day;
}

const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/** The one open to-do a request means: all its words in the title; the same title twice → the one due first */
export function pickTask(found: FoundTask[], query: string): { task: FoundTask } | { error: string; candidates: FoundTask[] } {
  const he = HE.test(query);
  const words = norm(query).split(' ').filter(Boolean);
  const hits = found.filter((t) => words.length > 0 && words.every((w) => norm(t.title).includes(w)));
  if (!hits.length) return { error: he ? `לא מצאתי משימה פתוחה בשם "${query}".` : `I couldn't find an open to-do called "${query}".`, candidates: [] };
  const exact = hits.filter((t) => norm(t.title) === norm(query));
  const pool = exact.length ? exact : hits;
  if (new Set(pool.map((t) => norm(t.title))).size > 1) {
    const list = pool.slice(0, 5).map((t) => `"${t.title}"`).join(', ');
    return { error: he ? `יש כמה משימות כאלה: ${list}. איזו מהן?` : `There are several: ${list}. Which one?`, candidates: pool };
  }
  return { task: [...pool].sort((a, b) => (a.due || '9').localeCompare(b.due || '9'))[0] };
}

/** The approval card when a to-do is asked for from the phone or after web content */
export function describeTaskAction(action: string, params: Record<string, unknown>, now: Date): { label: string; preview: string } {
  const words = String(params.title ?? params.task ?? '').trim();
  const he = HE.test(words);
  if (action === 'complete_reminder') return { label: he ? `לסמן כבוצע: ${words}` : `Mark done: ${words}`, preview: '' };
  const t = readTaskParams(params, now);
  if ('error' in t) return { label: he ? 'משימה חדשה' : 'Add a to-do', preview: t.error };
  const lines = [t.due !== undefined ? (he ? `עד: ${dueText(t, true)}` : `Due: ${dueText(t, false)}`) : '', t.list ? (he ? `רשימה: ${t.list}` : `List: ${t.list}`) : '', t.notes || ''];
  return { label: he ? `משימה חדשה: ${t.title}` : `Add a to-do: ${t.title}`, preview: lines.filter(Boolean).join('\n') };
}

// ---------- Apple Reminders (JavaScript for Automation) ----------

const lit = (v: unknown) => JSON.stringify(v);
const APPLE_PRIORITY = { high: 1, medium: 5, low: 9 };

export function macCreateTaskScript(t: TaskDraft): string {
  const props = [`name: ${lit(t.title)}`];
  if (t.notes) props.push(`body: ${lit(t.notes)}`);
  if (t.priority) props.push(`priority: ${APPLE_PRIORITY[t.priority]}`);
  if (t.due !== undefined) props.push(t.dueHasTime ? `dueDate: new Date(${t.due}), remindMeDate: new Date(${t.due})` : `alldayDueDate: new Date(${t.due})`);
  return `
const R = Application('Reminders');
const want = ${lit(t.list || '')};
let l = want ? R.lists().find((x) => { try { return x.name().toLowerCase() === want.toLowerCase(); } catch (e) { return false; } }) : null;
if (want && !l) throw new Error('No Reminders list called ' + want);
if (!l) l = R.defaultList();
const r = R.Reminder({ ${props.join(', ')} });
l.reminders.push(r);
JSON.stringify({ id: r.id(), list: l.name() });`;
}

export function macFindTasksScript(list: string): string {
  return `
const R = Application('Reminders');
const lists = ${lit(list)} ? R.lists.whose({ name: ${lit(list)} })() : R.lists();
const out = [];
lists.forEach((l) => { try { l.reminders.whose({ completed: false })().slice(0, 200).forEach((r) => { try { const d = r.dueDate(); out.push({ id: r.id(), list: l.name(), title: r.name(), due: d ? d.toISOString() : '' }); } catch (e) {} }); } catch (e) {} });
JSON.stringify(out.slice(0, 400));`;
}

export function macCompleteTaskScript(id: string, list: string): string {
  return `
const R = Application('Reminders');
const l = R.lists.whose({ name: ${lit(list)} })()[0];
if (!l) throw new Error('List not found');
const r = l.reminders.whose({ id: ${lit(id)} })()[0];
if (!r) throw new Error('Reminder not found');
r.completed = true;
JSON.stringify({ ok: true });`;
}

// ---------- Outlook tasks (PowerShell + COM) ----------

const psLit = (v: string) => `'${String(v).replace(/'/g, "''")}'`;
const PS_HEAD = `$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$ol = New-Object -ComObject Outlook.Application
$ns = $ol.GetNamespace('MAPI')`;
const psTime = (ms: number) => `[DateTimeOffset]::FromUnixTimeMilliseconds(${Math.round(ms)}).LocalDateTime`;
const OUTLOOK_IMPORTANCE = { high: 2, medium: 1, low: 0 };

export function outlookCreateTaskScript(t: TaskDraft): string {
  return [
    PS_HEAD,
    '$t = $ol.CreateItem(3)',
    `$t.Subject = ${psLit(t.title)}`,
    t.notes ? `$t.Body = ${psLit(t.notes)}` : '',
    t.priority ? `$t.Importance = ${OUTLOOK_IMPORTANCE[t.priority]}` : '',
    t.due !== undefined ? `$t.DueDate = ${psTime(t.due)}.Date` : '',
    t.due !== undefined && t.dueHasTime ? `$t.ReminderSet = $true\n$t.ReminderTime = ${psTime(t.due)}` : '',
    '$t.Save()',
    "ConvertTo-Json -InputObject @{ id = $t.EntryID; list = 'Outlook tasks' } -Compress",
  ].filter(Boolean).join('\n');
}

export function outlookFindTasksScript(): string {
  return `${PS_HEAD}
$out = @()
foreach ($t in $ns.GetDefaultFolder(13).Items.Restrict('[Complete] = False')) {
  if ($out.Count -ge 400) { break }
  $due = ''
  if ($t.DueDate -and $t.DueDate.Year -lt 4000) { $due = $t.DueDate.ToUniversalTime().ToString('o') }
  $out += [pscustomobject]@{ id = [string]$t.EntryID; list = 'Outlook tasks'; title = [string]$t.Subject; due = $due }
}
ConvertTo-Json -InputObject @($out) -Compress -Depth 4`;
}

export function outlookCompleteTaskScript(id: string): string {
  return `${PS_HEAD}
$t = $ns.GetItemFromID(${psLit(id)})
$t.MarkComplete()
ConvertTo-Json -InputObject @{ ok = $true } -Compress`;
}
