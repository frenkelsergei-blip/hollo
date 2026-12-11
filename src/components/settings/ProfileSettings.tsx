/**
 * Settings → Profile. "Who you are to Hollo": a profile card with a profile-strength meter and
 * next steps, Hollo's own written portrait of you (with its open questions), the
 * structured profile (edited in place, autosaved), and a snapshot of what Hollo has learned.
 *
 * Text fields keep a local draft: typing is debounced (~600 ms) and flushed on blur, and a state
 * re-broadcast never overwrites a field while it has focus or has an unsaved edit.
 */
import { MOD_KEY, SHIFT_KEY } from '../../utils/platform';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Brain,
  Briefcase,
  Camera,
  Check,
  CornerDownLeft,
  House,
  Keyboard,
  Languages,
  LoaderCircle,
  MapPin,
  MessageCircleQuestion,
  PenLine,
  Plus,
  RefreshCw,
  Sparkles,
  SunMoon,
  Tags,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type { MemoryCategory, MemoryItem, HolloAppState, UserProfile } from '../../types/hollo';
import { Button, Switch, TextArea, TextInput } from '../ui';
import { eveningTimeText } from '../../../electron/engine/evening';
import { MINUTES_PER_DAY, minutesOfDay } from '../../../electron/engine/dailyRhythm';
import { assistantNameOf, useAssistantName } from '../../utils/assistantName';
import { extensionSourceLabels } from '../../extensions';

// ---------------------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------------------

const CATEGORY_LABEL: Record<MemoryCategory, string> = {
  identity: 'Who you are',
  family: 'Family & people',
  work: 'Work',
  projects: 'Projects',
  routine: 'Routine & places',
  preferences: 'Preferences',
  health: 'Health & fitness',
  interests: 'Interests & hobbies',
  goals: 'Goals',
  other: 'Other',
};

/** Number of questions in the Memory → interview (KnowledgeView). */
const INTERVIEW_TOTAL = 14;

const FIELD_ID = (key: string) => `orion-profile-${key}`;

function focusField(key: string) {
  const el = document.getElementById(FIELD_ID(key));
  if (!el) return;
  el.scrollIntoView({ behavior: 'smooth', block: 'center' });
  window.setTimeout(() => (el as HTMLInputElement).focus({ preventScroll: true }), 280);
}

function initialsOf(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return '·';
  const first = Array.from(words[0])[0] || '';
  const last = words.length > 1 ? Array.from(words[words.length - 1])[0] || '' : '';
  return (first + last).toUpperCase();
}

function relativeTime(ts?: number): string {
  if (!ts) return 'never';
  const diff = Date.now() - ts;
  const min = Math.round(diff / 60000);
  if (min < 1) return 'just now';
  if (min < 60) return `${min} min ago`;
  const h = Math.round(min / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.round(h / 24);
  if (d === 1) return 'yesterday';
  if (d < 7) return `${d} days ago`;
  return new Date(ts).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: d > 300 ? 'numeric' : undefined });
}

function fullDate(ts?: number): string | undefined {
  return ts ? new Date(ts).toLocaleString() : undefined;
}

/** "What are your kids' names and ages?" → "What are your kids' names and ages" (≤ 60 chars). */
function shortLabel(question: string): string {
  const q = question.replace(/[?？!.\s]+$/u, '').trim();
  if (q.length <= 60) return q;
  const cut = q.slice(0, 58);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(' '), 30)).trim()}…`;
}

function parseInterests(s: string | undefined): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of (s || '').split(',')) {
    const t = raw.trim();
    if (!t || seen.has(t.toLowerCase())) continue;
    seen.add(t.toLowerCase());
    out.push(t);
  }
  return out;
}

const has = (v?: string) => !!v && v.trim().length > 0;

// ---------------------------------------------------------------------------------------
// Draft hook — local text with debounced save, safe against state re-broadcasts
// ---------------------------------------------------------------------------------------

function useDraft(remote: string, commit: (value: string) => void, delay = 600) {
  const [value, setValue] = useState(remote);
  const focused = useRef(false);
  const pending = useRef<string | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const commitRef = useRef(commit);
  commitRef.current = commit;

  useEffect(() => {
    if (!focused.current && pending.current === null) setValue(remote);
  }, [remote]);

  const flush = useCallback(() => {
    window.clearTimeout(timer.current);
    if (pending.current === null) return;
    const v = pending.current;
    pending.current = null;
    commitRef.current(v);
  }, []);

  useEffect(() => flush, [flush]);

  return {
    value,
    setValue,
    onChange: (v: string) => {
      setValue(v);
      pending.current = v;
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(flush, delay);
    },
    onFocus: () => {
      focused.current = true;
    },
    onBlur: () => {
      focused.current = false;
      flush();
    },
  };
}

type SaveFn = (patch: Partial<UserProfile>) => void;

/** A text field bound to one profile key. */
const ProfileText: React.FC<{
  field: keyof UserProfile;
  value: string | undefined;
  save: SaveFn;
  placeholder?: string;
  type?: string;
  multiline?: number;
  maxLength?: number;
  showCount?: boolean;
}> = ({ field, value, save, placeholder, type, multiline, maxLength, showCount }) => {
  const draft = useDraft(value || '', (v) => {
    if (v.trim() !== (value || '').trim()) save({ [field]: v.trim() } as Partial<UserProfile>);
  });
  const common = {
    id: FIELD_ID(field),
    value: draft.value,
    placeholder,
    maxLength,
    onFocus: draft.onFocus,
    onBlur: draft.onBlur,
  };
  if (multiline) {
    return (
      <div className="relative">
        <TextArea {...common} rows={multiline} onChange={(e) => draft.onChange(e.target.value)} className="leading-relaxed text-[12.5px]" />
        {showCount && (
          <small className="absolute bottom-2 end-3 text-[0.68rem] tabular-nums pointer-events-none" style={{ color: 'var(--muted, var(--text-muted))' }}>
            {draft.value.length}
            {maxLength ? ` / ${maxLength}` : ''}
          </small>
        )}
      </div>
    );
  }
  return <TextInput {...common} type={type} className={type === 'time' ? 'st-profile-time' : undefined} onChange={(e) => draft.onChange(e.target.value)} />;
};

// ---------------------------------------------------------------------------------------
// Small visual building blocks
// ---------------------------------------------------------------------------------------

const Eyebrow: React.FC<{ children: React.ReactNode; className?: string }> = ({ children, className }) => (
  <div className={`st-eyebrow ${className || ''}`}>{children}</div>
);

/** A labelled settings row: what it is and what Hollo uses it for on the left, the fields on the right. */
const ProfileCard: React.FC<{
  icon?: React.ReactNode;
  title: string;
  usedFor: string;
  children: React.ReactNode;
  className?: string;
  right?: React.ReactNode;
}> = ({ title, usedFor, children, right }) => (
  <div className="st-row st-row--wide">
    <div className="st-row__copy">
      <strong className="inline-flex items-center gap-2 flex-wrap">
        {title}
        {right}
      </strong>
      <span>{usedFor}</span>
    </div>
    <div className="st-row__end">{children}</div>
  </div>
);

const MiniLabel: React.FC<{ htmlFor?: string; icon?: React.ReactNode; children: React.ReactNode }> = ({ htmlFor, children }) => (
  <label htmlFor={htmlFor}>{children}</label>
);

const Chip: React.FC<{ children: React.ReactNode; onRemove?: () => void; title?: string; accent?: boolean }> = ({ children, onRemove, title }) => (
  <span title={title} className="st-tag">
    <span className="truncate" dir="auto">
      {children}
    </span>
    {onRemove && (
      <button type="button" onClick={onRemove} aria-label="Remove" className="st-x">
        <X strokeWidth={1.8} />
      </button>
    )}
  </span>
);

/** YouTube channels and X profiles you follow, each with a remove button */
const FollowedSources: React.FC<{ state: HolloAppState }> = ({ state }) => {
  const [busy, setBusy] = useState<string | null>(null);
  const channels = String(state.connectorConfigs?.feeds?.youtubeChannels || '')
    .split(/[\n,]+/)
    .map((c) => c.trim())
    .filter(Boolean);
  const profiles = Array.from(new Set(state.automations.filter((r) => r.xProfile?.handle).map((r) => r.xProfile!.handle.toLowerCase())));
  const remove = async (platform: 'youtube' | 'x', target: string) => {
    setBusy(`${platform}:${target}`);
    try {
      await window.hollo?.unfollowSource?.(platform, target);
    } finally {
      setBusy(null);
    }
  };
  if (!channels.length && !profiles.length) {
    return <p className="st-desc">Nothing yet. Say “follow @channel on YouTube” or “follow @name on X” in chat.</p>;
  }
  const label = (c: string) => c.replace(/^https?:\/\/(?:www\.|m\.)?youtube\.com\//, '');
  return (
    <div className="flex flex-wrap gap-1.5" aria-busy={busy !== null}>
      {channels.map((c) => (
        <Chip key={`yt-${c}`} title={`YouTube · ${c}`} onRemove={busy ? undefined : () => void remove('youtube', c)}>
          YouTube · {label(c)}
        </Chip>
      ))}
      {profiles.map((h) => (
        <Chip key={`x-${h}`} title={`X · @${h}`} onRemove={busy ? undefined : () => void remove('x', h)}>
          X · @{h}
        </Chip>
      ))}
    </div>
  );
};

const Kbd: React.FC<{ children: React.ReactNode }> = ({ children }) => <kbd className="st-kbd">{children}</kbd>;

// ---------------------------------------------------------------------------------------
// 1. Profile card
// ---------------------------------------------------------------------------------------

interface ProfileCheck {
  label: string;
  /** 0–1 */
  score: number;
}

interface NextStep {
  label: string;
  icon: React.ReactNode;
  run: () => void;
}

const StrengthRing: React.FC<{ percent: number; size?: number }> = ({ percent, size = 92 }) => {
  const stroke = 6;
  const r = (size - stroke) / 2 - 1;
  const c = 2 * Math.PI * r;
  const dash = (Math.max(0, Math.min(100, percent)) / 100) * c;
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden>
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" strokeWidth={stroke} style={{ stroke: 'var(--rule, var(--border-subtle))' }} />
      <circle
        cx={size / 2}
        cy={size / 2}
        r={r}
        fill="none"
        strokeWidth={stroke}
        strokeLinecap="round"
        strokeDasharray={`${dash} ${c}`}
        transform={`rotate(-90 ${size / 2} ${size / 2})`}
        style={{ stroke: 'var(--accent-primary)', transition: 'stroke-dasharray 700ms ease' }}
      />
    </svg>
  );
};

function strengthLabel(p: number): string {
  if (p >= 90) return 'Knows you deeply';
  if (p >= 70) return 'Knows you well';
  if (p >= 40) return 'Getting to know you';
  return 'Just getting acquainted';
}

/** Center-crop an image file or video frame to a crisp 256×256 square JPEG data URL. */
function cropSquareToDataUrl(source: HTMLImageElement | HTMLVideoElement, sw: number, sh: number, mirror = false): string {
  const size = 256;
  const side = Math.min(sw, sh);
  const sx = (sw - side) / 2;
  const sy = (sh - side) / 2;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  if (mirror) {
    ctx.translate(size, 0);
    ctx.scale(-1, 1);
  }
  ctx.drawImage(source, sx, sy, side, side, 0, 0, size, size);
  return c.toDataURL('image/jpeg', 0.86);
}

function fileToAvatarDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      try {
        resolve(cropSquareToDataUrl(img, img.naturalWidth || img.width, img.naturalHeight || img.height));
      } catch (e) {
        reject(e);
      } finally {
        URL.revokeObjectURL(url);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Could not read that image. Try a JPG, PNG or WebP photo.'));
    };
    img.src = url;
  });
}

const CameraCapture: React.FC<{ onSave: (dataUrl: string) => void; onClose: () => void }> = ({ onSave, onClose }) => {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [shot, setShot] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [ready, setReady] = useState(false);

  const stopStream = useCallback(() => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
  }, []);

  const startCamera = useCallback(async () => {
    setError('');
    setReady(false);
    stopStream();
    if (!navigator.mediaDevices?.getUserMedia) {
      setError('Camera is not available here. You can upload a photo from your files instead.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 640 } }, audio: false });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => undefined);
        setReady(true);
      }
    } catch {
      setError('Camera permission was denied or no camera was found. You can upload a photo instead.');
    }
  }, [stopStream]);

  useEffect(() => {
    void startCamera();
    return () => stopStream();
  }, [startCamera, stopStream]);

  const snap = () => {
    const v = videoRef.current;
    if (!v || !v.videoWidth || !v.videoHeight) return;
    setShot(cropSquareToDataUrl(v, v.videoWidth, v.videoHeight, true));
    stopStream();
  };

  const retake = () => {
    setShot(null);
    void startCamera();
  };

  return (
    <div className="st-cam" role="region" aria-label="Take a profile photo">
      <div className="st-cam__frame">
        {shot ? (
          <img src={shot} alt="Preview" className="st-cam__preview" />
        ) : (
          <video ref={videoRef} playsInline muted className="st-cam__video" />
        )}
      </div>
      <div className="st-cam__body">
        <strong>{shot ? 'Looking good!' : 'Take a profile photo'}</strong>
        <span>{error || (shot ? 'Save this photo to your profile or retake it.' : 'Centre your face in the circle and click Snap.')}</span>
        <div className="st-cam__actions">
          {shot ? (
            <>
              <button type="button" className="st-btn st-btn--primary" onClick={() => onSave(shot)}>
                <Check size={15} strokeWidth={2} /> Use photo
              </button>
              <button type="button" className="st-btn" onClick={retake}>
                Retake
              </button>
            </>
          ) : (
            <button type="button" className="st-btn st-btn--primary" disabled={!ready || Boolean(error)} onClick={snap}>
              <Camera size={15} strokeWidth={1.9} /> Snap
            </button>
          )}
          <button type="button" className="st-btn st-btn--quiet" onClick={() => { stopStream(); onClose(); }}>
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
};

/** Profile — the concept's settings form: who you are (avatar, name, place) above labelled fields. */
const ProfileBasics: React.FC<{
  state: HolloAppState;
  save: SaveFn;
  status: React.ReactNode;
  onSaveAll: () => void;
}> = ({ state, save, status, onSaveAll }) => {
  const assistant = assistantNameOf(state);
  const p = state.profile || ({} as UserProfile);
  const name = useDraft(state.userName || '', (v) => {
    const t = v.trim();
    if (t && t !== state.userName) window.hollo?.setUserName(t);
  });
  const fileRef = useRef<HTMLInputElement>(null);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [photoError, setPhotoError] = useState('');

  const onPickFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setPhotoError('');
    try {
      const dataUrl = await fileToAvatarDataUrl(file);
      save({ avatar: dataUrl });
    } catch (err) {
      setPhotoError(err instanceof Error ? err.message : 'Could not load that photo.');
    }
  };

  const place = [p.city, p.languages].filter((x): x is string => has(x)).map((x) => x.trim());
  const role = (p.role || '').trim();
  const workplace = (p.workplace || '').trim();
  // "What you do" is often a whole bio: lead with the workplace and clamp it under the name
  const work = role.length > 60 ? [workplace, role].filter(Boolean).join(' — ') : [role, workplace].filter(Boolean).join(' at ');

  return (
    <section className="st-panel st-me-panel">
      <div className="st-head">
        <h2>Profile</h2>
        {status}
      </div>

      <div className="st-me">
        <button
          type="button"
          className="st-me__avatar st-me__avatar--btn"
          dir="auto"
          title="Change profile photo"
          aria-label="Change profile photo"
          onClick={() => fileRef.current?.click()}
        >
          {p.avatar ? (
            <img src={p.avatar} alt={name.value || state.userName || 'Your photo'} className="st-me__avatar-img" />
          ) : (
            initialsOf(name.value || state.userName || '')
          )}
          <span className="st-me__avatar-edit" aria-hidden>
            <Camera size={13} strokeWidth={2.1} />
          </span>
        </button>
        <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp,image/gif" className="hidden" onChange={(e) => void onPickFile(e)} />
        <div className="st-me__copy">
          <h3 dir="auto">{name.value.trim() || state.userName || 'Your name'}</h3>
          <p dir="auto">{place.join(' · ') || `Add your city and languages so ${assistant} can tailor weather, news and replies.`}</p>
          {work && (
            <p className="st-me__work" dir="auto" title={work}>
              {work}
            </p>
          )}
          <div className="st-me__photo-actions">
            <button type="button" className="st-me__photo-btn" onClick={() => fileRef.current?.click()}>
              <Upload size={12.5} strokeWidth={2} /> {p.avatar ? 'Change photo' : 'Upload photo'}
            </button>
            <button type="button" className="st-me__photo-btn" onClick={() => { setPhotoError(''); setCameraOpen((v) => !v); }}>
              <Camera size={12.5} strokeWidth={2} /> Camera
            </button>
            {p.avatar && (
              <button type="button" className="st-me__photo-btn st-me__photo-btn--danger" onClick={() => save({ avatar: '' })}>
                <Trash2 size={12.5} strokeWidth={2} /> Remove
              </button>
            )}
          </div>
          {photoError && <p className="st-me__photo-err">{photoError}</p>}
        </div>
        {state.brain?.autoLearn && (
          <span className="st-chip st-chip--sage st-me__learn" title={`${assistant} is learning from your conversations`}>
            <Sparkles className="w-3 h-3" strokeWidth={1.8} />
            Learning from chats
          </span>
        )}
      </div>

      {cameraOpen && (
        <CameraCapture
          onSave={(dataUrl) => {
            save({ avatar: dataUrl });
            setCameraOpen(false);
          }}
          onClose={() => setCameraOpen(false)}
        />
      )}

      <form
        className="st-form"
        onSubmit={(e) => {
          e.preventDefault();
          onSaveAll();
        }}
      >
        <div className="st-form__grid">
          <label className="st-form__field">
            Display name
            <input
              id={FIELD_ID('name')}
              className="orion-input st-input"
              dir="auto"
              maxLength={40}
              value={name.value}
              placeholder="Your name"
              onChange={(e) => name.onChange(e.target.value)}
              onFocus={name.onFocus}
              onBlur={() => {
                name.onBlur();
                if (!name.value.trim()) name.setValue(state.userName || '');
              }}
            />
          </label>
          <label className="st-form__field">
            Location
            <ProfileText field="city" value={p.city} save={save} placeholder="e.g. Tel Aviv, London — empty = auto-detect" />
          </label>
          <label className="st-form__field">
            Languages
            <ProfileText field="languages" value={p.languages} save={save} placeholder="Hebrew, English" />
          </label>
          <label className="st-form__field">
            Birthday
            <ProfileText field="birthday" value={p.birthday} save={save} placeholder="e.g. 14 March" />
          </label>
          <label className="st-form__field">
            What you do
            <ProfileText field="role" value={p.role} save={save} placeholder="e.g. Product manager, founder, student" />
          </label>
          <label className="st-form__field">
            Where
            <ProfileText field="workplace" value={p.workplace} save={save} placeholder="Company, team or school" />
          </label>
        </div>
        <div className="st-form__foot">
          <button type="submit" className="st-btn st-btn--primary">
            Save profile
          </button>
          <span>Changes also save on their own as you type.</span>
        </div>
      </form>
    </section>
  );
};

/** How well Hollo knows you: a small ring, the label and the three counts. */
const KnowsYou: React.FC<{ state: HolloAppState; checks: ProfileCheck[] }> = ({ state, checks }) => {
  const percent = Math.round((checks.reduce((a, c) => a + c.score, 0) / Math.max(1, checks.length)) * 100);
  const complete = checks.filter((c) => c.score >= 1).length;
  const missing = checks.filter((c) => c.score < 1).map((c) => c.label);
  const memories = state.memories?.length || 0;
  const pinned = state.memories?.filter((m) => m.pinned).length || 0;
  const interview = state.brain?.interviewDone?.length || 0;
  return (
    <div className="st-knowsyou" title={missing.length ? `Still missing: ${missing.join(', ')}` : 'Everything filled in'}>
      <div className="st-strength__ring">
        <StrengthRing percent={percent} size={58} />
        <div className="st-strength__num">
          <b>{percent}%</b>
        </div>
      </div>
      <div className="st-knowsyou__copy">
        <strong>{strengthLabel(percent)}</strong>
        <span>
          {complete} of {checks.length} signals in place
        </span>
      </div>
      <div className="st-knowsyou__stats">
        <HeroStat tone="sage" value={memories} label={memories === 1 ? 'memory' : 'memories'} />
        <HeroStat tone="sand" value={pinned} label="always in mind" />
        <HeroStat tone="lilac" value={`${Math.min(interview, INTERVIEW_TOTAL)}/${INTERVIEW_TOTAL}`} label="interview" />
      </div>
    </div>
  );
};

const HeroStat: React.FC<{ value: React.ReactNode; label: string; tone?: 'sage' | 'sand' | 'lilac' }> = ({ value, label, tone }) => (
  <span className={`st-chip ${tone ? `st-chip--${tone}` : ''}`}>
    <b className="tabular-nums">{value}</b>
    {label}
  </span>
);

// ---------------------------------------------------------------------------------------
// 2. Hollo's picture of you
// ---------------------------------------------------------------------------------------

const GapQuestion: React.FC<{ question: string; answered: boolean; onAnswered: () => void }> = ({ question, answered, onAnswered }) => {
  const name = useAssistantName();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const submit = async () => {
    const answer = text.trim();
    if (!answer || busy) return;
    setBusy(true);
    setError('');
    try {
      await window.hollo?.brainSaveFacts([{ title: shortLabel(question), content: answer, category: 'other' }], 'interview');
      setOpen(false);
      setText('');
      onAnswered();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save — try again.');
    } finally {
      setBusy(false);
    }
  };

  if (answered) {
    return (
      <div className="st-gap--done">
        <Check strokeWidth={2} />
        <span className="min-w-0">
          <span className="line-through decoration-1" dir="auto">
            {question}
          </span>
          <span className="block text-[0.72rem] mt-0.5">Saved to memory — {name} will weave it into its next portrait.</span>
        </span>
      </div>
    );
  }

  return (
    <div className="st-gap" data-open={open}>
      <button type="button" onClick={() => setOpen((v) => !v)} className="st-gap__q">
        <MessageCircleQuestion strokeWidth={1.6} />
        <span className="min-w-0" dir="auto">
          {question}
        </span>
        {!open && <em>Answer</em>}
      </button>
      {open && (
        <div className="st-gap__a">
          <TextArea
            autoFocus
            rows={2}
            value={text}
            placeholder="Your answer — a sentence is plenty"
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                e.preventDefault();
                void submit();
              }
              if (e.key === 'Escape') setOpen(false);
            }}
          />
          <div className="flex items-center gap-2 flex-wrap">
            <Button
              variant="primary"
              size="sm"
              disabled={!text.trim() || busy}
              onClick={() => void submit()}
              icon={busy ? <LoaderCircle className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
            >
              Teach {name}
            </Button>
            <Button size="sm" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <span className="ms-auto inline-flex items-center gap-1 text-[0.7rem]" style={{ color: 'var(--muted, var(--text-muted))' }}>
              <Kbd>{MOD_KEY}</Kbd>
              <Kbd>
                <CornerDownLeft className="w-2.5 h-2.5" />
              </Kbd>
              to save
            </span>
          </div>
          {error && <div className="st-note st-note--err">{error}</div>}
        </div>
      )}
    </div>
  );
};

const PortraitCard: React.FC<{
  state: HolloAppState;
  onOpenBrain: () => void;
  refreshing: boolean;
  elapsed: number;
  error: string;
  onRefresh: () => void;
  portrait: UserProfile['portrait'];
  checks: ProfileCheck[];
  steps: NextStep[];
}> = ({ state, onOpenBrain, refreshing, elapsed, error, onRefresh, portrait, checks, steps }) => {
  const name = assistantNameOf(state);
  const [answered, setAnswered] = useState<Record<string, true>>({});
  // A fresh portrait brings fresh questions — forget local "answered" marks.
  useEffect(() => setAnswered({}), [portrait?.at]);
  const gaps = portrait?.gaps || [];
  const memories = state.memories?.length || 0;

  return (
    <section id="orion-profile-portrait" className="st-panel">
      <div className="st-head">
        <h2>{name}’s picture of you</h2>
        <div className="st-head__end">
          <button type="button" className="st-btn st-btn--quiet" onClick={onRefresh} disabled={refreshing}>
            {refreshing ? <LoaderCircle className="animate-spin" strokeWidth={1.8} /> : <RefreshCw strokeWidth={1.8} />}
            {refreshing ? 'Writing…' : portrait?.text ? 'Refresh' : 'Write it now'}
          </button>
          <button type="button" className="st-btn" onClick={onOpenBrain}>
            <Brain strokeWidth={1.7} />
            Open your brain
          </button>
        </div>
      </div>

      <KnowsYou state={state} checks={checks} />

      <div className="st-portrait-wrap">
        <p className="st-desc st-portrait-meta" title={fullDate(portrait?.at)}>
          {refreshing
            ? `${name} is re-reading everything it knows about you… ${elapsed}s`
            : portrait?.text
              ? `In ${name}’s words · written ${relativeTime(portrait.at)}, refreshed during the daily tending`
              : `How ${name} sees you, in its own words.`}
        </p>
        {portrait?.text ? (
          <blockquote dir="auto" className="st-portrait transition-opacity" style={{ opacity: refreshing ? 0.45 : 1 }}>
            {portrait.text}
          </blockquote>
        ) : (
          <div className="st-empty">
            <strong>No portrait yet</strong>
            <p>
              {memories < 3
                ? `Fill in a few details below or take the interview — then ${name} can describe how it sees you, and what it still wonders about.`
                : `${name} knows enough to try. It writes a short portrait of you, plus the questions it would still like to ask.`}
            </p>
          </div>
        )}
        {error && <div className="st-note st-note--err mt-3">{error}</div>}
      </div>

      {gaps.length > 0 && (
        <div className="st-gaps-wrap">
          <Eyebrow>{name} is still wondering…</Eyebrow>
          <div className="st-gaps">
            {gaps.map((g) => (
              <GapQuestion key={g} question={g} answered={!!answered[g]} onAnswered={() => setAnswered((a) => ({ ...a, [g]: true }))} />
            ))}
          </div>
        </div>
      )}

      {steps.length > 0 && (
        <div className="st-steps">
          <Eyebrow>Next best steps</Eyebrow>
          <div className="st-steps__list">
            {steps.map((st) => (
              <button key={st.label} type="button" onClick={st.run} className="st-pill">
                {st.icon}
                {st.label}
              </button>
            ))}
          </div>
        </div>
      )}
    </section>
  );
};

// ---------------------------------------------------------------------------------------
// 3. Structured profile pieces
// ---------------------------------------------------------------------------------------

function rhythmDuration(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  const remainder = minutes % 60;
  return [hours ? `${hours} h` : '', remainder ? `${remainder} min` : ''].filter(Boolean).join(' ');
}

const RhythmBar: React.FC<{ wake?: string; sleep?: string }> = ({ wake, sleep }) => {
  const w = minutesOfDay(wake);
  const s = minutesOfDay(sleep);
  const DAY = MINUTES_PER_DAY;
  const segments: Array<{ from: number; to: number }> = [];
  let awake = 0;
  if (w !== null && s !== null && w !== s) {
    if (s > w) segments.push({ from: w, to: s });
    else segments.push({ from: w, to: DAY }, { from: 0, to: s });
    awake = s > w ? s - w : DAY - w + s;
  }
  return (
    <div className="st-rhythm">
      <div className="st-rhythm__bar">
        {segments.map((seg, i) => (
          <i key={i} style={{ left: `${(seg.from / DAY) * 100}%`, width: `${((seg.to - seg.from) / DAY) * 100}%` }} />
        ))}
      </div>
      <div className="st-rhythm__ticks" dir="ltr">
        <span>00</span>
        <span>06</span>
        <span>12</span>
        <span>18</span>
        <span>24</span>
      </div>
      <div className="text-[0.76rem]" style={{ color: 'var(--muted, var(--text-muted))' }}>
        {segments.length
          ? `${rhythmDuration(awake)} awake · ${rhythmDuration(DAY - awake)} asleep`
          : 'Set different wake and sleep times to enable scheduled sleep.'}
      </div>
    </div>
  );
};

const INTEREST_SUGGESTIONS = ['AI', 'Startups', 'Football', 'Cooking', 'Travel', 'Music', 'Science', 'Markets', 'Gaming', 'Fitness'];

const InterestsEditor: React.FC<{ interests: string; save: SaveFn }> = ({ interests: remote, save }) => {
  const [tags, setTags] = useState(() => parseInterests(remote));
  useEffect(() => setTags(parseInterests(remote)), [remote]);
  const [input, setInput] = useState('');

  const commit = (next: string[]) => {
    setTags(next);
    save({ interests: next.join(', ') });
  };
  const add = (raw: string) => {
    const parts = raw
      .split(',')
      .map((x) => x.trim())
      .filter(Boolean);
    if (!parts.length) return;
    commit(parseInterests([...tags, ...parts].join(',')));
    setInput('');
  };
  const suggestions = INTEREST_SUGGESTIONS.filter((s) => !tags.some((t) => t.toLowerCase() === s.toLowerCase())).slice(0, 6);

  return (
    <>
      <div className="st-tags" onClick={() => document.getElementById(FIELD_ID('interests'))?.focus()}>
        {tags.map((t) => (
          <Chip key={t} accent onRemove={() => commit(tags.filter((x) => x !== t))}>
            {t}
          </Chip>
        ))}
        <input
          id={FIELD_ID('interests')}
          dir="auto"
          value={input}
          onChange={(e) => {
            const v = e.target.value;
            if (v.endsWith(',')) add(v);
            else setInput(v);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              add(input);
            } else if (e.key === 'Backspace' && !input && tags.length) {
              commit(tags.slice(0, -1));
            }
          }}
          onBlur={() => input.trim() && add(input)}
          placeholder={tags.length ? 'Add another…' : 'Type an interest and press Enter'}
        />
      </div>
      {suggestions.length > 0 && (
        <div className="st-ideas">
          <span>Ideas:</span>
          {suggestions.map((s) => (
            <button key={s} type="button" onClick={() => add(s)} className="st-idea">
              <Plus strokeWidth={2} />
              {s}
            </button>
          ))}
        </div>
      )}
    </>
  );
};

const NewsEdition: React.FC<{ value: 'he' | 'en'; save: SaveFn }> = ({ value: remote, save }) => {
  const [value, setValue] = useState(remote);
  useEffect(() => setValue(remote), [remote]);
  const options: Array<{ id: 'he' | 'en'; title: string; sub: string; he?: boolean }> = [
    { id: 'he', title: 'Israel', sub: 'חדשות בעברית', he: true },
    { id: 'en', title: 'English', sub: 'Top stories in English' },
  ];
  return (
    <div className="st-seg" role="radiogroup" aria-label="News edition">
      {options.map((o) => (
        <button
          key={o.id}
          type="button"
          role="radio"
          aria-checked={value === o.id}
          title={o.sub}
          onClick={() => {
            setValue(o.id);
            if (o.id !== remote) save({ newsEdition: o.id });
          }}
        >
          {o.title} ·{' '}
          <span lang={o.he ? 'he' : undefined} style={{ fontWeight: 500 }}>
            {o.sub}
          </span>
        </button>
      ))}
    </div>
  );
};

// ---------------------------------------------------------------------------------------
// 4. What Hollo knows
// ---------------------------------------------------------------------------------------

const SOURCE_GROUPS: Array<{ id: string; label: string; match: (m: MemoryItem) => boolean; color: string }> = [
  { id: 'chat', label: 'Learned in chat', match: (m) => m.source === 'conversation', color: 'var(--accent-primary)' },
  { id: 'interview', label: 'Interview', match: (m) => m.source === 'interview', color: 'var(--on-sage, var(--accent-secondary))' },
  { id: 'projects', label: 'Your projects', match: (m) => m.source === 'projects', color: 'var(--on-sand, var(--accent-secondary))' },
  { id: 'you', label: 'Added by you', match: (m) => m.source === 'manual' || !m.source, color: 'var(--on-lilac, var(--text-secondary))' },
  { id: 'other', label: 'Imported & plugins', match: (m) => m.source === 'import' || Boolean(m.source && m.source in extensionSourceLabels()), color: 'var(--border-strong)' },
];

const KnowledgeCard: React.FC<{ state: HolloAppState; onOpenMemory: () => void; onOpenBrain: () => void }> = ({ state, onOpenMemory, onOpenBrain }) => {
  const name = assistantNameOf(state);
  const memories = state.memories || [];
  const byCategory = useMemo(() => {
    const counts = new Map<MemoryCategory, number>();
    for (const m of memories) {
      const c = (m.category || 'other') as MemoryCategory;
      counts.set(c, (counts.get(c) || 0) + 1);
    }
    return Array.from(counts.entries()).sort((a, b) => b[1] - a[1]);
  }, [memories]);
  const bySource = useMemo(() => SOURCE_GROUPS.map((g) => ({ ...g, count: memories.filter(g.match).length })).filter((g) => g.count > 0), [memories]);
  const max = byCategory[0]?.[1] || 1;
  const total = memories.length;
  const lastJournal = state.brain?.journal?.length ? state.brain.journal[state.brain.journal.length - 1] : undefined;
  const tended = state.brain?.lastTendedAt;

  return (
    <section className="st-panel">
      <div className="st-head">
        <h2>What {name} knows</h2>
        <div className="st-head__end">
          <Button size="sm" onClick={onOpenMemory}>
            Open memory
          </Button>
          <Button size="sm" variant="soft" onClick={onOpenBrain} icon={<Brain className="w-3.5 h-3.5" strokeWidth={1.8} />}>
            Open brain
          </Button>
        </div>
      </div>
      <p className="st-desc">Everything {name} remembers lives in your brain folder — readable Markdown you can edit any time.</p>

      {total === 0 ? (
        <div className="st-empty mt-4">
          <strong>No memories yet</strong>
          <p>Chat with {name}, take the interview, or let it read your projects — it starts remembering right away.</p>
        </div>
      ) : (
        <div className="st-knows">
          <div>
            <Eyebrow>By topic</Eyebrow>
            <div className="st-bars">
              {byCategory.map(([c, n]) => (
                <div key={c} className="st-bar">
                  <span>{CATEGORY_LABEL[c] || c}</span>
                  <span className="st-bar__track">
                    <i style={{ width: `${Math.max(4, (n / max) * 100)}%` }} />
                  </span>
                  <b>{n}</b>
                </div>
              ))}
            </div>
          </div>

          <div>
            <div className="flex items-baseline justify-between">
              <Eyebrow>Where it came from</Eyebrow>
              <span className="text-[0.76rem] tabular-nums" style={{ color: 'var(--muted, var(--text-muted))' }}>
                {total} total
              </span>
            </div>
            <div className="st-sources">
              {bySource.map((s) => (
                <div key={s.id} title={`${s.label}: ${s.count}`} style={{ width: `${(s.count / total) * 100}%`, background: s.color }} />
              ))}
            </div>
            <div className="st-legend">
              {bySource.map((s) => (
                <div key={s.id}>
                  <i style={{ background: s.color }} />
                  <span>{s.label}</span>
                  <b>{s.count}</b>
                </div>
              ))}
            </div>

            <div className="st-tending">
              <div>
                <Sparkles className="w-3.5 h-3.5" strokeWidth={1.6} style={{ color: 'var(--accent-primary)' }} />
                <span style={{ color: 'var(--muted, var(--text-secondary))' }}>Last daily tending</span>
                <span className="ms-auto font-semibold" title={fullDate(tended)}>
                  {relativeTime(tended)}
                </span>
              </div>
              {lastJournal && (
                <p className="line-clamp-2" dir="auto">
                  {lastJournal.learned > 0 || lastJournal.linked > 0 ? `+${lastJournal.learned} learned · ${lastJournal.linked} linked — ` : ''}
                  {lastJournal.summary}
                </p>
              )}
            </div>
          </div>
        </div>
      )}
    </section>
  );
};

// ---------------------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------------------

export const ProfileSettings: React.FC<{ state: HolloAppState; onOpenMemory: () => void; onOpenBrain: () => void }> = ({
  state,
  onOpenMemory,
  onOpenBrain,
}) => {
  const name = assistantNameOf(state);
  const p = state.profile || ({ city: '', teams: [], newsEdition: 'he', interests: '' } as UserProfile);

  // ----- autosave status -----
  const [saveStatus, setSaveStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const inFlight = useRef(0);
  const save = useCallback<SaveFn>((patch) => {
    inFlight.current += 1;
    setSaveStatus('saving');
    Promise.resolve(window.hollo?.updateProfile(patch))
      .then(() => {
        inFlight.current -= 1;
        if (inFlight.current === 0) setSaveStatus('saved');
      })
      .catch(() => {
        inFlight.current -= 1;
        setSaveStatus('error');
      });
  }, []);

  // ----- portrait refresh (lives here so the hero's "write it" step can trigger it) -----
  const [refreshing, setRefreshing] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [portraitError, setPortraitError] = useState('');
  const [localPortrait, setLocalPortrait] = useState<UserProfile['portrait']>(undefined);
  useEffect(() => {
    if (!refreshing) return;
    setElapsed(0);
    const started = Date.now();
    const t = window.setInterval(() => setElapsed(Math.round((Date.now() - started) / 1000)), 1000);
    return () => window.clearInterval(t);
  }, [refreshing]);
  const refreshPortrait = useCallback(async () => {
    if (refreshing) return;
    setRefreshing(true);
    setPortraitError('');
    try {
      const result = await window.hollo?.brainPortrait();
      if (result) setLocalPortrait(result);
      else setPortraitError(`${name} couldn’t write a portrait yet — it needs a few more memories, or no model was available.`);
    } catch (e) {
      setPortraitError(e instanceof Error ? e.message : 'Something went wrong while writing the portrait.');
    } finally {
      setRefreshing(false);
    }
  }, [refreshing]);
  const portrait = localPortrait && localPortrait.at >= (p.portrait?.at || 0) ? localPortrait : p.portrait;

  // ----- profile strength -----
  const memories = state.memories || [];
  const interviewDone = state.brain?.interviewDone?.length || 0;
  const checks: ProfileCheck[] = [
    { label: 'name', score: has(state.userName) ? 1 : 0 },
    { label: 'city', score: has(p.city) ? 1 : 0 },
    { label: 'work', score: has(p.role) || has(p.workplace) ? 1 : 0 },
    { label: 'household', score: has(p.household) ? 1 : 0 },
    { label: 'languages', score: has(p.languages) ? 1 : 0 },
    { label: 'daily rhythm', score: (has(p.wakeTime) ? 0.5 : 0) + (has(p.sleepTime) ? 0.5 : 0) },
    { label: 'interests', score: parseInterests(p.interests).length > 0 ? 1 : 0 },
    { label: 'in your own words', score: has(p.about) ? 1 : 0 },
    { label: '10+ memories', score: Math.min(1, memories.length / 10) },
    { label: 'interview', score: Math.min(1, interviewDone / 5) },
  ];

  const hasProjects = memories.some((m) => m.category === 'projects' || m.source === 'projects') || !!state.brain?.lastProjectsScan;
  const ic = 'w-3.5 h-3.5';
  const candidateSteps: Array<NextStep & { when: boolean }> = [
    { when: !has(p.household), label: 'Add your household', icon: <House className={ic} />, run: () => focusField('household') },
    { when: interviewDone < 5, label: 'Take the 3-minute interview', icon: <MessageCircleQuestion className={ic} />, run: onOpenMemory },
    { when: !hasProjects, label: `Teach ${name} your projects`, icon: <Briefcase className={ic} />, run: onOpenMemory },
    { when: !has(p.role), label: `Tell ${name} what you do`, icon: <Briefcase className={ic} />, run: () => focusField('role') },
    { when: !has(p.city), label: 'Set your city', icon: <MapPin className={ic} />, run: () => focusField('city') },
    { when: !has(p.wakeTime) || !has(p.sleepTime), label: 'Set your daily rhythm', icon: <SunMoon className={ic} />, run: () => focusField(has(p.wakeTime) ? 'sleepTime' : 'wakeTime') },
    { when: !has(p.about), label: 'Describe yourself in your own words', icon: <PenLine className={ic} />, run: () => focusField('about') },
    { when: !has(p.languages), label: 'Add your languages', icon: <Languages className={ic} />, run: () => focusField('languages') },
    { when: !parseInterests(p.interests).length, label: 'Add a few interests', icon: <Tags className={ic} />, run: () => focusField('interests') },
    {
      when: !portrait?.text && memories.length >= 3,
      label: `Let ${name} write its picture of you`,
      icon: <Sparkles className={ic} />,
      run: () => {
        document.getElementById('orion-profile-portrait')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        void refreshPortrait();
      },
    },
  ];
  const steps = candidateSteps.filter((s) => s.when).slice(0, 3);


  const saveAll = () => {
    // Leaving the focused field flushes its pending draft through the normal autosave path.
    (document.activeElement as HTMLElement | null)?.blur?.();
    if (inFlight.current === 0) setSaveStatus('saved');
  };

  return (
    <div className="st-stack st-profile-tab">
      <ProfileBasics state={state} save={save} status={<SaveIndicator status={saveStatus} />} onSaveAll={saveAll} />

      {/* About you — in your own words, home, interests */}
      <section className="st-panel">
        <div className="st-head">
          <h2>About you</h2>
          <span className="st-chip st-chip--rose">{name} keeps this in mind</span>
        </div>
        <p className="st-desc">Anything you’d tell a new assistant on day one. {name} reads this whenever it talks to you.</p>
        <div className="st-form st-form--about">
          <label className="st-form__field" htmlFor={FIELD_ID('about')}>
            In your own words
          </label>
          <ProfileText
            field="about"
            value={p.about}
            save={save}
            multiline={5}
            maxLength={2000}
            showCount
            placeholder={`What matters to you, how you like to work, what you’re building, what you’d never want ${name} to forget…`}
          />
          <label className="st-form__field" htmlFor={FIELD_ID('household')}>
            Home &amp; family
            <small>Who “we”, “the kids” or a name in a message refers to.</small>
          </label>
          <ProfileText field="household" value={p.household} save={save} multiline={3} placeholder="Partner, kids (names, ages), pets…" />
          <label className="st-form__field" htmlFor={FIELD_ID('interests')}>
            Interests
            <small>Shapes the news you see and what {name} brings up on its own.</small>
          </label>
          <InterestsEditor interests={p.interests || ''} save={save} />
        </div>
      </section>

      <PortraitCard
        state={state}
        onOpenBrain={onOpenBrain}
        refreshing={refreshing}
        elapsed={elapsed}
        error={portraitError}
        onRefresh={() => void refreshPortrait()}
        portrait={portrait}
        checks={checks}
        steps={steps}
      />

      {/* Daily life — rhythm, teams, news */}
      <section className="st-panel">
        <div className="st-head">
          <h2>Your day</h2>
        </div>
        <p className="st-desc">Pacing for briefings and reminders, and what your dashboard leads with.</p>
        <div className="st-list">
          <ProfileCard title="Daily rhythm" usedFor="Choose when your companion sleeps.">
            <div className="st-2col st-2col--keep">
              <div className="st-field">
                <MiniLabel htmlFor={FIELD_ID('wakeTime')}>Wake up</MiniLabel>
                <ProfileText field="wakeTime" value={p.wakeTime} save={save} type="time" />
              </div>
              <div className="st-field">
                <MiniLabel htmlFor={FIELD_ID('sleepTime')}>Go to sleep</MiniLabel>
                <ProfileText field="sleepTime" value={p.sleepTime} save={save} type="time" />
              </div>
            </div>
            <RhythmBar wake={p.wakeTime} sleep={p.sleepTime} />
          </ProfileCard>

          <ProfileCard title="Evening summary" usedFor="A short wrap-up each evening: what is still open, who waits for your reply, what tomorrow holds.">
            <div className="st-2col st-2col--keep">
              <div className="st-field">
                <Switch checked={p.eveningSummaryOn !== false} onChange={(on) => save({ eveningSummaryOn: on })} label="Evening summary" hint="A notification and a card, read aloud if you’re at the computer." />
              </div>
              <div className="st-field">
                <MiniLabel htmlFor={FIELD_ID('eveningTime')}>At</MiniLabel>
                <ProfileText field="eveningTime" value={p.eveningTime || eveningTimeText(p)} save={save} type="time" />
              </div>
            </div>
          </ProfileCard>

          <ProfileCard title="News edition" usedFor="Which top stories your dashboard and briefings lead with.">
            <NewsEdition value={p.newsEdition === 'en' ? 'en' : 'he'} save={save} />
          </ProfileCard>

          <ProfileCard title="Followed sources" usedFor="YouTube channels and X profiles you follow in Discover and the feeds card. Remove one to stop following it.">
            <FollowedSources state={state} />
          </ProfileCard>
        </div>
      </section>

      <KnowledgeCard state={state} onOpenMemory={onOpenMemory} onOpenBrain={onOpenBrain} />

      {/* Global shortcut */}
      <section className="st-panel">
        <div className="st-row" style={{ minHeight: 0, padding: 0 }}>
          <span className="st-glyph">
            <Keyboard strokeWidth={1.6} />
          </span>
          <div className="st-row__copy">
            <strong className="inline-flex items-center gap-2 flex-wrap">
              Floating widget
              <span className="inline-flex items-center gap-1" dir="ltr">
                <Kbd>{MOD_KEY}</Kbd>
                <Kbd>{SHIFT_KEY}</Kbd>
                <Kbd>Space</Kbd>
              </span>
            </strong>
            <span>Summons {name}’s floating widget from anywhere.</span>
          </div>
          <div className="st-row__end">
            <Button size="sm" onClick={() => void window.hollo?.toggleWidget()}>
              Toggle widget
            </Button>
          </div>
        </div>
      </section>
    </div>
  );
};

const SaveIndicator: React.FC<{ status: 'idle' | 'saving' | 'saved' | 'error' }> = ({ status }) => {
  if (status === 'idle') return null;
  const text = status === 'saving' ? 'Saving…' : status === 'saved' ? 'All changes saved' : 'Couldn’t save — try again';
  return (
    <span className={`st-chip ${status === 'error' ? 'st-chip--rose' : status === 'saved' ? 'st-chip--sage' : ''}`}>
      {status === 'saving' ? <LoaderCircle className="w-3 h-3 animate-spin" /> : status === 'saved' ? <Check className="w-3 h-3" /> : <X className="w-3 h-3" />}
      {text}
    </span>
  );
};
