import React, { useEffect, useState } from 'react';
import { fileManagerName } from '../../utils/platform';
import { BookOpen, FolderOpen, FolderGit2, Loader2, MessageCircleQuestion, MessagesSquare, Sparkles, Clock } from 'lucide-react';
import { HolloAppState } from '../../types/hollo';
import { Button } from '../ui';
import { Chip, IC, ICs, Panel, Row, Rows, Toggle } from './SettingsKit';
import { assistantNameOf } from '../../utils/assistantName';
import { useI18n } from '../../i18n';

const tilde = (p?: string) => (p || '').replace(/^\/Users\/[^/]+/, '~');

/** How Hollo learns about you, where it keeps its brain, and when it tends it. */
export const BrainSettings: React.FC<{ state: HolloAppState; onOpenBrain: () => void }> = ({ state, onOpenBrain }) => {
  const { t } = useI18n();
  const name = assistantNameOf(state);
  const brain = state.brain;
  const [projectsFolder, setProjectsFolder] = useState(brain?.projectsFolder || '');
  const [scan, setScan] = useState<{ running: boolean; done: number; total: number; name: string; result?: string }>({ running: false, done: 0, total: 0, name: '' });
  const [tending, setTending] = useState(false);
  useEffect(() => setProjectsFolder(brain?.projectsFolder || ''), [brain?.projectsFolder]);
  useEffect(() => window.hollo?.onBrainProgress?.((ev) => setScan((s) => ({ ...s, ...ev }))), []);

  const interviewDone = brain?.interviewDone?.length || 0;
  const autoLearn = brain?.autoLearn !== false;
  const learningMode = brain?.learningMode === 'local_first' ? 'local_first' : 'local_only';

  return (
    <div className="s2-stack">
      <Panel title={t('Learning')} aside={<Chip tone={learningMode === 'local_only' ? 'sage' : 'sand'}>{t(learningMode === 'local_only' ? 'Local models only' : 'Local first, cloud fallback')}</Chip>}>
        <Rows>
          <Row
            icon={<MessagesSquare {...IC} />}
            tone={autoLearn ? 'sage' : 'plain'}
            title={t('Learn from our conversations')}
            hint={t('When you mention something lasting about yourself — family, work, routines, preferences — {name} saves it. Questions and one-off requests are ignored.', { name })}
          >
            <Toggle checked={autoLearn} onChange={(v) => window.hollo?.updateBrain({ autoLearn: v })} label={t('Learn from our conversations')} />
          </Row>
          <Row
            icon={<Sparkles {...IC} />}
            tone={learningMode === 'local_only' ? 'sage' : 'sand'}
            title={t('Memory learning model')}
            hint={t('Private messages (WhatsApp, Telegram, mail) always stay on local models. Cloud fallback lets cloud-only users learn facts from chat automatically.')}
          >
            <select
              className="s2-select"
              aria-label={t('Memory learning model')}
              value={learningMode}
              onChange={(e) => window.hollo?.updateBrain({ learningMode: e.target.value as 'local_only' | 'local_first' })}
            >
              <option value="local_only">{t('Local only (most private)')}</option>
              <option value="local_first">{t('Local first, cloud fallback')}</option>
            </select>
          </Row>
          <Row icon={<MessageCircleQuestion {...IC} />} tone="lilac" title={t('“Get to know me” interview')} hint={t('{done} of 14 questions answered', { done: interviewDone })}>
            <Button size="sm" variant="ghost" onClick={() => window.hollo?.updateBrain({ interviewDone: [] })} disabled={interviewDone === 0}>
              {t('Reset')}
            </Button>
            <Button size="sm" variant="ghost" icon={<BookOpen {...ICs} />} onClick={onOpenBrain}>
              {t('Open Brain')}
            </Button>
          </Row>
        </Rows>
      </Panel>

      <Panel title="Your projects" description={`${name} can read the README of each project folder and keep a short note about it.`}>
        <Rows>
          <Row
            wide
            icon={<FolderGit2 {...IC} />}
            tone="sand"
            title="Projects folder"
            hint={
              scan.running
                ? `Reading ${scan.name}…`
                : scan.result || (brain?.lastProjectsScan ? `Last read ${new Date(brain.lastProjectsScan).toLocaleString()}` : 'Not read yet — takes a couple of minutes.')
            }
          >
            <input
              className="s2-input s2-input--mono"
              style={{ flex: '1 1 220px', maxWidth: 340 }}
              dir="ltr"
              aria-label="Projects folder"
              value={projectsFolder}
              onChange={(e) => setProjectsFolder(e.target.value)}
              onBlur={() => projectsFolder.trim() && projectsFolder !== brain?.projectsFolder && window.hollo?.updateBrain({ projectsFolder: projectsFolder.trim() })}
            />
            <Button
              variant="ghost"
              disabled={scan.running}
              icon={scan.running ? <Loader2 className="w-[15px] h-[15px] animate-spin" /> : undefined}
              onClick={async () => {
                setScan({ running: true, done: 0, total: 0, name: '' });
                const res = await window.hollo?.brainScanProjects();
                setScan({ running: false, done: 0, total: 0, name: '', result: res?.detail });
              }}
            >
              {scan.running ? `Reading ${scan.done}/${scan.total || '…'}` : 'Learn now'}
            </Button>
          </Row>
        </Rows>
      </Panel>

      <Panel title="Daily tending" description={`Once a day ${name} links new knowledge, rewrites the wiki, refreshes its picture of you and writes a journal note.`}>
        <Rows>
          <Row icon={<Clock {...IC} />} title="Tend after" hint="If the computer is asleep, it runs the next time Hollo is open.">
            <select
              className="s2-select"
              aria-label="Tend after"
              value={String(brain?.tendHour ?? 4)}
              onChange={(e) => window.hollo?.updateBrain({ tendHour: Number(e.target.value) })}
            >
              {Array.from({ length: 24 }, (_, h) => (
                <option key={h} value={h}>
                  {String(h).padStart(2, '0')}:00
                </option>
              ))}
            </select>
          </Row>
          <Row
            icon={<Sparkles {...IC} />}
            tone="rose"
            title="Tend now"
            hint={brain?.lastTendedAt ? `Last tended ${new Date(brain.lastTendedAt).toLocaleString()}` : 'Not tended yet.'}
          >
            <Button
              variant="ghost"
              disabled={tending}
              icon={tending ? <Loader2 className="w-[15px] h-[15px] animate-spin" /> : undefined}
              onClick={async () => {
                setTending(true);
                try {
                  await window.hollo?.brainTend();
                } finally {
                  setTending(false);
                }
              }}
            >
              {tending ? 'Tending…' : 'Tend now'}
            </Button>
          </Row>
        </Rows>
      </Panel>

      <Panel title="Where it’s stored" aside={<Chip tone="sage">On this computer</Chip>}>
        <Rows>
          <Row
            icon={<FolderOpen {...IC} />}
            tone="sage"
            title="Brain folder"
            hint={
              <>
                Plain Markdown — open it in {fileManagerName(state)} or Obsidian.{' '}
                <span dir="ltr" className="font-mono">
                  {tilde(brain?.folder)}
                </span>
              </>
            }
          >
            <Button variant="ghost" onClick={() => window.hollo?.openFolder('brain')}>
              Open folder
            </Button>
          </Row>
        </Rows>
      </Panel>
    </div>
  );
};
