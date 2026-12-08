import type { ChatMessage, ChatThread, Conversation } from '../types/hollo';

/**
 * Preview data for Chats (?sample=chats): two weeks of talk in the main chat and a side chat, the
 * stories the second brain made of it, and two tidied messages. Dev mock only.
 */
const H = 3600_000;
const D = 24 * H;

export function sampleChats(now = Date.now()): { messages: ChatMessage[]; side: Conversation; threads: ChatThread[] } {
  let n = 0;
  const at = (daysAgo: number, hour: number, min = 0) => { const d = new Date(now - daysAgo * D); d.setHours(hour, min, 0, 0); return d.getTime(); };
  const u = (t: number, content: string, topic?: string, extra: Partial<ChatMessage> = {}): ChatMessage => ({ id: `sc-u${++n}`, role: 'user', content, timestamp: t, ...(topic ? { topic } : {}), ...extra });
  const a = (t: number, content: string): ChatMessage => ({ id: `sc-a${++n}`, role: 'assistant', content, timestamp: t + 40_000 });

  const m: ChatMessage[] = [
    u(at(9, 20, 10), 'We want to go to Athens in June, the two of us', 'Athens trip'), a(at(9, 20, 10), 'Lovely. June is warm but not yet peak; mid-June flights from Tel Aviv run about $280–350 round trip.'),
    u(at(9, 20, 14), 'Ask Zip to watch for flights under 250', 'Athens trip'), a(at(9, 20, 14), 'Done: Zip is hunting a round trip in June under $250 and will tell you when it finds one.'),
    u(at(8, 9, 2), 'What should we get Dana for her birthday?', 'Dana’s birthday'), a(at(8, 9, 2), 'She mentioned the blue ceramic set twice. Or make the Athens trip the gift itself?'),
    u(at(7, 21, 30), 'test', undefined, { noise: { at: now - 3 * H, why: 'test' } }), { ...a(at(7, 21, 30), 'I hear you!'), noise: { at: now - 3 * H, why: 'test_reply' } },
    u(at(6, 18, 5), 'When is my passport appointment?', 'Passport renewal'), a(at(6, 18, 5), 'Tuesday 9 January at 10:40, at the population office. Bring the old passport and a photo.'),
    u(at(5, 19, 40), 'Plaka or Koukaki for the hotel?', 'Athens trip'), a(at(5, 19, 40), 'Koukaki is quieter and a short walk from the Acropolis; Plaka is prettier but busy until late.'),
    u(at(5, 19, 44), 'Koukaki then. Something under 150 a night', 'Athens trip'), a(at(5, 19, 44), 'Three good ones in Koukaki under €150: Athens Gate, Philippos, and Hera.'),
    u(at(3, 8, 15), 'Kindergarten holiday party, what do we bring?', 'Holiday party'), a(at(3, 8, 15), 'The parents group says Thursday 11:00, every family brings a dish. You said pasta salad last year.'),
    u(at(1, 22, 14), 'What did Dana and I decide about the party?', 'Holiday party'), a(at(1, 22, 14), 'You bring the pasta salad and Dana takes the kids at 11.'),
    u(at(1, 22, 40), 'remind me to buy pas', undefined, { stopped: true, noise: { at: now - 2 * H, why: 'stopped' } }),
    u(at(0, 11, 2), 'Help me plan the chats screen for Hollo', 'Hollo chats screen'), a(at(0, 11, 2), 'Stories instead of sessions: each one with who, when, what is open, and links to related ones.'),
  ];

  const side: Conversation = { id: 'conv-side-tax', title: 'Tax refund', createdAt: at(16, 10), updatedAt: at(16, 10, 20), messages: [
    u(at(16, 10), 'Am I entitled to a tax refund for 2025?', 'Tax refund'), a(at(16, 10), 'Possibly: the months between jobs in 2025 often mean a refund. You need form 106 from both employers.'),
    u(at(16, 10, 18), 'Ok, I asked both for form 106', 'Tax refund'), a(at(16, 10, 18), 'Good. Once both arrive, the request on the tax authority site takes about 20 minutes.'),
  ] };

  const ref = (msg: ChatMessage, convId = 'MAIN') => ({ convId, msgId: msg.id, at: msg.timestamp });
  const pick = (topic: string) => m.filter((x) => x.role === 'user' && x.topic === topic);
  const T = (id: string, title: string, topic: string, color: number, extra: Partial<ChatThread>): ChatThread => {
    const refs = pick(topic).map((x) => ref(x));
    return { id, title, keys: [`topic:${topic.toLowerCase()}`], color, tags: [], people: [], createdAt: refs[0]?.at ?? now, updatedAt: refs[refs.length - 1]?.at ?? now, refs, summarizedRefs: refs.length, summarizedAt: now, ...extra };
  };
  const threads: ChatThread[] = [
    T('th-athens', 'Athens trip in June', 'Athens trip', 0, {
      tags: ['travel', 'family'], people: ['Dana', 'Zip'],
      summary: '14–18 June, the two of you. Flights under $250; leaning to a hotel in Koukaki under €150 a night.',
      open: [{ id: 'o1', text: 'Book the flight', why: 'Zip found $236 today, under your $250', at: now - 12 * 60_000 }, { id: 'o2', text: 'Ask Dana if she can take Friday off', at: at(5, 19, 44), done: true }],
    }),
    T('th-party', 'Holiday party at the kindergarten', 'Holiday party', 1, {
      tags: ['family', 'kids'], people: ['Dana', 'Kindergarten parents'],
      summary: 'Thursday 11 Dec, 11:00 at the kindergarten. You bring pasta salad; Dana takes the kids.',
      open: [{ id: 'o3', text: 'Buy pasta and feta', why: 'by Wednesday', at: at(1, 22, 14) }],
    }),
    T('th-hollo', 'Hollo: chats screen', 'Hollo chats screen', 2, { tags: ['work'], summary: 'Stories instead of sessions, linked by people and tags; tidy up noise.' }),
    T('th-dana', 'Dana’s birthday', 'Dana’s birthday', 4, {
      tags: ['family'], people: ['Dana'], summary: 'She mentioned the blue ceramic set twice. Maybe the Athens trip is the gift.',
      open: [{ id: 'o4', text: 'Decide on the gift', why: 'birthday on 20 Dec', at: at(8, 9, 2) }],
    }),
    T('th-passport', 'Passport renewal', 'Passport renewal', 3, { tags: ['home', 'travel'], summary: 'Appointment Tuesday 9 Jan, 10:40. Needed before the June trip.' }),
    { ...T('th-tax', 'Tax refund for 2025', 'Tax refund', 3, { tags: ['money'], summary: 'Likely a refund for the months between jobs. Waiting for form 106 from both employers.', open: [{ id: 'o5', text: 'Send the refund request', why: 'once both forms 106 arrive', at: at(16, 10, 18) }] }),
      refs: side.messages.filter((x) => x.role === 'user').map((x) => ref(x, side.id)), createdAt: at(16, 10), updatedAt: at(16, 10, 18) },
  ];
  return { messages: m, side, threads };
}
