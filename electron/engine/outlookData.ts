/**
 * Reading the computer's own apps on Windows: the Outlook desktop app's calendar, tasks, contacts
 * and inbox, through its COM interface from PowerShell (the same data Mac apps reads from Apple's
 * apps). This file holds the parts that need no Windows: the scripts and turning their answers into
 * the shapes the Mac side uses. Pure, so it is tested. Outlook must be installed and set up; nothing
 * is written, and no account or cloud sign-in is involved.
 */
import type { CalEvent } from './appleData';

/** A PowerShell string literal (single quotes, which PowerShell doesn't expand) */
const psLit = (v: string) => `'${String(v).replace(/'/g, "''")}'`;

/** Every script starts the same way: UTF-8 out (Hebrew names), Outlook's MAPI namespace, stop on errors. */
const HEAD = `$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$ol = New-Object -ComObject Outlook.Application
$ns = $ol.GetNamespace('MAPI')`;

/** ConvertTo-Json gives an object, not an array, for one item; @() keeps it an array. */
const OUT = (v: string) => `ConvertTo-Json -InputObject @(${v}) -Compress -Depth 4`;

/** Outlook's Restrict wants dates in the computer's own short format ("g"), so the script formats them itself. */
export function outlookCalendarScript(from: Date, to: Date): string {
  return `${HEAD}
$from = [datetime]::Parse(${psLit(from.toISOString())}).ToLocalTime()
$to = [datetime]::Parse(${psLit(to.toISOString())}).ToLocalTime()
$items = $ns.GetDefaultFolder(9).Items
$items.IncludeRecurrences = $true
$items.Sort('[Start]')
$filter = "[Start] >= '" + $from.ToString('g') + "' AND [Start] < '" + $to.ToString('g') + "'"
$out = @()
foreach ($i in $items.Restrict($filter)) {
  if ($out.Count -ge 200) { break }
  $out += [pscustomobject]@{ calendar = 'Outlook'; title = [string]$i.Subject; start = $i.Start.ToUniversalTime().ToString('o'); end = $i.End.ToUniversalTime().ToString('o'); allDay = [bool]$i.AllDayEvent; location = [string]$i.Location }
}
${OUT('$out')}`;
}

export function outlookTasksScript(limit: number): string {
  return `${HEAD}
$out = @()
foreach ($t in $ns.GetDefaultFolder(13).Items.Restrict('[Complete] = False')) {
  if ($out.Count -ge ${limit}) { break }
  $due = ''
  if ($t.DueDate -and $t.DueDate.Year -lt 4000) { $due = $t.DueDate.ToUniversalTime().ToString('o') }
  $body = [string]$t.Body
  $out += [pscustomobject]@{ list = 'Outlook tasks'; title = [string]$t.Subject; due = $due; notes = $body.Substring(0, [Math]::Min(200, $body.Length)) }
}
${OUT('$out')}`;
}

export function outlookContactsScript(name: string, limit: number): string {
  return `${HEAD}
$q = ${psLit(name)}
$out = @()
foreach ($c in $ns.GetDefaultFolder(10).Items) {
  if ($out.Count -ge ${limit}) { break }
  if (-not ([string]$c.FullName).ToLower().Contains($q.ToLower())) { continue }
  $phones = @(@('mobile', $c.MobileTelephoneNumber), @('home', $c.HomeTelephoneNumber), @('work', $c.BusinessTelephoneNumber)) | Where-Object { $_[1] } | ForEach-Object { [pscustomobject]@{ label = $_[0]; value = [string]$_[1] } }
  $emails = @($c.Email1Address, $c.Email2Address) | Where-Object { $_ } | ForEach-Object { [pscustomobject]@{ label = 'email'; value = [string]$_ } }
  $bday = ''
  if ($c.Birthday -and $c.Birthday.Year -lt 4000) { $bday = $c.Birthday.ToString('yyyy-MM-dd') }
  $out += [pscustomobject]@{ name = [string]$c.FullName; organization = [string]$c.CompanyName; phones = @($phones); emails = @($emails); birthday = $bday }
}
${OUT('$out')}`;
}

export function outlookMailScript(count: number, unreadOnly: boolean): string {
  return `${HEAD}
$items = $ns.GetDefaultFolder(6).Items
$items.Sort('[ReceivedTime]', $true)
$out = @()
foreach ($m in $items) {
  if ($out.Count -ge ${count}) { break }
  if ($m.Class -ne 43) { continue }
  if (${unreadOnly ? '$true' : '$false'} -and -not $m.UnRead) { continue }
  $body = ([string]$m.Body) -replace '\\s+', ' '
  $out += [pscustomobject]@{ from = [string]$m.SenderName; subject = [string]$m.Subject; date = $m.ReceivedTime.ToUniversalTime().ToString('o'); unread = [bool]$m.UnRead; preview = $body.Substring(0, [Math]::Min(400, $body.Length)) }
}
${OUT('$out')}`;
}

/** The arguments to run a script without quoting trouble: PowerShell takes it as UTF-16LE base64. */
export function powershellArgs(script: string): string[] {
  return ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')];
}

/** What a run printed: one array, [] when it printed nothing usable. */
export function parseOutlookJson<T>(stdout: string): T[] {
  const text = stdout.replace(/^﻿/, '').trim();
  if (!text) return [];
  try {
    const v = JSON.parse(text);
    return (Array.isArray(v) ? v : [v]).filter((x) => x && typeof x === 'object') as T[];
  } catch {
    return [];
  }
}

/** Outlook calendar events as the Mac side's CalEvent (Outlook already expands repeating ones). */
export const outlookEvents = (stdout: string): CalEvent[] =>
  parseOutlookJson<CalEvent>(stdout).filter((e) => e.title && e.start).map((e) => ({ ...e, location: e.location || undefined }));

/** What went wrong, in words: usually Outlook isn't installed or set up. */
export function outlookErrorMessage(what: string, err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err);
  if (/80040154|Class not registered|Cannot create|ComObject/i.test(msg)) return `Outlook isn't installed on this computer, so Hollo can't read your ${what}. Connect your calendar or mail in Connections instead.`;
  if (/profile|MAPI|not been set up/i.test(msg)) return `Outlook isn't set up yet: open Outlook once and add your account, then ask again.`;
  if (/timed out|ETIMEDOUT|SIGTERM/i.test(msg)) return `Outlook took too long to answer.`;
  return `Could not read your ${what} from Outlook: ${msg.split('\n')[0].slice(0, 160)}`;
}
