/**
 * Settings → Suggestions: what Hollo brings up on its own in the chat, how much, when, and what it
 * learned from you. The rules live in electron/engine/suggestions.ts (the chat uses the same ones).
 *
 * The list of kinds builds itself: Hollo's own, then every plugin that may suggest (with the kinds
 * its manifest lists), then every helper. A plugin you install shows up here on its own.
 */
import React, { useEffect, useRef, useState } from 'react';
import { Ban, Bot, Check, Clock, ListFilter, Puzzle, ThumbsUp } from 'lucide-react';
import type { HolloAppState } from '../../types/hollo';
import {
  kindMode, levelOf, LEVELS, liveRules, removeRule,
  type KindMode, type SuggestionGroup, type SuggestionPrefs, type SuggestionRule, type SuggestLevel,
} from '../../../electron/engine/suggestions';
import { featureMode } from '../../../electron/engine/capabilities';
import { groupsFor } from '../../utils/suggestionKinds';
import { HolloMark } from '../HolloMark';
import { Note, Panel, Row, Rows, Segmented, Toggle } from './SettingsKit';
import '../../styles/suggestions.css';

const MODES: Array<{ id: KindMode; label: string; title: string }> = [
  { id: 'always', label: 'Always', title: 'Shows whatever the level' },
  { id: 'normal', label: 'Normal', title: 'As your level decides' },
  { id: 'less', label: 'Less', title: 'Only the ones that matter more' },
  { id: 'never', label: 'Never', title: 'Never, also not as a chip' },
];
const GROUP_MODES = MODES.filter((m) => m.id !== 'always');

const RULE_ICON: Record<SuggestionRule['effect'], React.ElementType> = { more: ThumbsUp, less: ListFilter, never: Ban, snooze: Clock, important: Clock };

function ago(t: number): string {
  return new Date(t).toLocaleDateString([], { day: 'numeric', month: 'short' });
}

export function SuggestionSettings({ state, onOpenPlugins }: { state: HolloAppState; onOpenPlugins?: () => void }) {
  const [prefs, setPrefs] = useState<SuggestionPrefs>(state.suggestionPrefs || {});
  const [error, setError] = useState(false);
  const mine = useRef(false);
  // another device (or the chat) changed them: follow, unless we are saving our own change
  useEffect(() => { if (!mine.current) setPrefs(state.suggestionPrefs || {}); }, [state.suggestionPrefs]);

  async function save(next: SuggestionPrefs) {
    setPrefs(next);
    setError(false);
    mine.current = true;
    try {
      const r = await window.hollo?.updateSuggestions?.({ prefs: next });
      if (!r) throw new Error('not saved');
      setPrefs(r.prefs);
    } catch {
      setError(true);
    } finally {
      mine.current = false;
    }
  }

  const featureOff = featureMode(state.capabilities, 'suggestions') === 'off';
  const level = levelOf(prefs, state.persona?.proactive);
  const groups = groupsFor(state);
  const rules = liveRules(prefs).filter((r) => r.effect !== 'snooze');
  const kindName = (id?: string) => groups.flatMap((g) => g.kinds).find((k) => k.id === id)?.label;

  const setKind = (kind: string, mode: KindMode) => save({ ...prefs, kinds: { ...prefs.kinds, [kind]: mode } });
  const setGroup = (g: SuggestionGroup, mode: KindMode) => {
    // the group's choice applies to its kinds: clear their own so it shows
    const kinds = { ...prefs.kinds };
    for (const k of g.kinds) delete kinds[k.id];
    save({ ...prefs, groups: { ...prefs.groups, [g.id]: mode }, kinds });
  };

  return (
    <div className="st-stack sg-settings">
      {featureOff && <Note tone="sand">Suggestions in chat are switched off in Settings → Features. Turn them on there to use these.</Note>}
      {error && <Note tone="rose">That didn’t save. Try again.</Note>}

      <Panel title="How much should Hollo suggest?" description="What Hollo brings up on its own in the chat: someone waiting, plans for today, ideas. You can always ask.">
        <div className="sg-levels" role="radiogroup" aria-label="How much Hollo suggests">
          {LEVELS.map((l, i) => (
            <button key={l.id} type="button" role="radio" aria-checked={l.id === level} className="sg-level" onClick={() => save({ ...prefs, level: l.id as SuggestLevel })}>
              <span className="sg-bars" data-n={i} aria-hidden><i /><i /><i /></span>
              <b>{l.label}</b>
              <small>{l.detail}</small>
            </button>
          ))}
        </div>
      </Panel>

      <Panel title="What to suggest" description="Grouped by where it comes from. Each plugin and helper you add brings its own kinds here. Always shows whatever the level; Never stops it, also as a chip.">
        <div className="sg-groups">
          {groups.map((g) => {
            const gm = prefs.groups?.[g.id] ?? 'normal';
            const Icon = g.type === 'core' ? null : g.type === 'helper' ? Bot : Puzzle;
            // one kind (a helper, a plugin that lists none): its choice sits right in the header
            const only = g.kinds.length === 1 ? g.kinds[0] : null;
            return (
              <section key={g.id} className={`sg-group${only ? ` sg-group--one sg-row--${kindMode(prefs, only.id)}` : ''}`} data-type={g.type}>
                <header className="sg-group__head">
                  <span className="sg-group__icon">{Icon ? <Icon size={16} strokeWidth={1.7} /> : <HolloMark size={15} color="currentColor" />}</span>
                  <b dir="auto">{g.name}</b>
                  <small dir="auto">{g.type === 'core' ? 'core' : g.type === 'helper' ? `helper${g.note ? ` · ${g.note}` : ''}` : `plugin${g.note ? ` · ${g.note}` : ''}`}</small>
                  {only ? (
                    <Segmented label={only.label} value={kindMode(prefs, only.id)} options={g.type === 'helper' ? GROUP_MODES : MODES} onChange={(m) => setKind(only.id, m)} />
                  ) : g.type !== 'core' && (
                    <Segmented label={`${g.name}: all of it`} value={gm} options={GROUP_MODES} onChange={(m) => setGroup(g, m)} />
                  )}
                </header>
                {!only && (
                  <Rows>
                    {g.kinds.map((k) => (
                      <Row key={k.id} title={k.label} hint={k.example ? `“${k.example}”` : k.detail} className={`sg-row--${kindMode(prefs, k.id)}`}>
                        <Segmented label={k.label} value={kindMode(prefs, k.id)} options={MODES} onChange={(m) => setKind(k.id, m)} />
                      </Row>
                    ))}
                  </Rows>
                )}
              </section>
            );
          })}
        </div>
        <p className="sg-foot">
          <Puzzle size={15} strokeWidth={1.7} /> Install a plugin or make a helper and its suggestions appear here, at Normal. A helper on Never keeps its reports in its notebook; on Less it
          {' '}reports only when it finds something. {onOpenPlugins && <button type="button" className="sg-link" onClick={onOpenPlugins}>Plugins</button>}
        </p>
      </Panel>

      <Panel title="What Hollo learned" description="From the “…” on a suggestion, from what you said in chat, and from what you skip or take up. Undo any of it.">
        {rules.length ? (
          <Rows>
            {[...rules].reverse().map((r) => {
              const Icon = RULE_ICON[r.effect];
              return (
                <Row key={r.id} icon={<Icon size={17} strokeWidth={1.7} />} tone={r.by === 'learned' ? 'lilac' : 'plain'} title={r.label}
                  hint={[r.why || (r.by === 'chat' ? 'You said it in chat' : r.by === 'you' ? 'You chose it' : 'Learned'), ago(r.at), r.kind && !r.label.toLowerCase().includes((kindName(r.kind) || '').toLowerCase()) ? kindName(r.kind) : ''].filter(Boolean).join(' · ')}>
                  <button type="button" className="sg-link" onClick={() => save(removeRule(prefs, r.id))}>Undo</button>
                </Row>
              );
            })}
          </Rows>
        ) : (
          <p className="sg-empty"><Check size={15} strokeWidth={2} /> Nothing yet. Tap “…” on a suggestion, or say “stop suggesting deals” in the chat.</p>
        )}
      </Panel>

      <Panel title="When">
        <Rows>
          <Row title="Hours" hint="Hollo brings things up only between these times. Reminders you set still come." below={(
            <span className="sg-hours">
              <input type="time" value={prefs.hours?.from ?? '07:00'} aria-label="From" onChange={(e) => e.target.value && save({ ...prefs, hours: { from: e.target.value, to: prefs.hours?.to ?? '23:00' } })} />
              <span>to</span>
              <input type="time" value={prefs.hours?.to ?? '23:00'} aria-label="To" onChange={(e) => e.target.value && save({ ...prefs, hours: { from: prefs.hours?.from ?? '07:00', to: e.target.value } })} />
            </span>
          )} />
          <Row title="Not while I’m talking or typing" hint="Only chips about what you are talking about.">
            <Toggle label="Not while I’m talking or typing" checked={prefs.notWhileTalking !== false} onChange={(v) => save({ ...prefs, notWhileTalking: v })} />
          </Row>
          <Row title="Hold them during Do not disturb" hint="They wait, and come after.">
            <Toggle label="Hold them during Do not disturb" checked={prefs.holdInDnd !== false} onChange={(v) => save({ ...prefs, holdInDnd: v })} />
          </Row>
        </Rows>
      </Panel>
    </div>
  );
}
