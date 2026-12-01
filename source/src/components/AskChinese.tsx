import { useEffect, useRef, useState, type JSX } from 'react';
import { Send, Trash2, Volume2 } from 'lucide-react';
import { supabase, supabaseAnonKey } from '../lib/supabase';

/* Learn Chinese -> "Ask about this lesson": a teacher chat on every lesson page (/api/chinese, mode 'ask').
   The lesson's own text is sent with the question, so the answer is about THIS lesson. Chats are kept per lesson on this device. */

interface W { pinyin: string; chinese?: string; meaning: string }
export interface AskLesson {
  number: number; title: string; subtitle?: string; words: W[]; extraWords?: W[]; pattern?: string; notes?: string[];
  buildSteps?: W[]; examples?: W[]; conversation?: { speaker: string; pinyin: string; meaning: string }[];
}
type Turn = { role: 'user' | 'assistant'; text: string };
const KEY = 'learn-chinese-ask-v1';
const load = (): Record<number, Turn[]> => { try { return JSON.parse(localStorage.getItem(KEY) || '{}'); } catch { return {}; } };

function speak(text: string) {
  try { const s = window.speechSynthesis; if (!s) return; s.cancel(); const u = new SpeechSynthesisUtterance(text); u.lang = 'zh-CN'; u.rate = 0.85; const v = s.getVoices().find((x) => /^zh/i.test(x.lang)); if (v) u.voice = v; s.speak(u); } catch { /* ignore */ }
}
/* An answer line: Chinese characters in it become tappable (they are spoken). */
const Line = ({ t }: { t: string }) => <>{t.split(/([一-鿿][一-鿿，。？！、,?!\s]*[一-鿿？！。]|[一-鿿])/g).map((p, i) => /[一-鿿]/.test(p)
  ? <button key={i} onClick={() => speak(p)} className="inline-flex items-center gap-0.5 text-[17px] underline decoration-dotted underline-offset-4">{p}<Volume2 className="w-3 h-3 inline" /></button> : <span key={i}>{p}</span>)}</>;

/* **word** in an answer is shown bold */
const Rich = ({ t }: { t: string }) => <>{t.split(/\*\*(.+?)\*\*/g).map((p, i) => i % 2 ? <b key={i}><Line t={p} /></b> : <Line key={i} t={p} />)}</>;

/* A whole answer: tables (| a | b |), bullets (- ), **bold** and plain lines — the same shapes the owner's own teacher uses. */
function Answer({ text }: { text: string }) {
  const lines = text.split('\n'); const out: JSX.Element[] = [];
  const cells = (ln: string) => ln.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
  for (let i = 0; i < lines.length; i++) {
    const ln = lines[i];
    if (/^\s*\|.*\|\s*$/.test(ln)) {
      const rows: string[][] = [];
      while (i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i])) { if (!/^[\s|:-]+$/.test(lines[i])) rows.push(cells(lines[i])); i++; }
      i--;
      out.push(<div key={i} className="overflow-x-auto my-2"><table className="border-collapse text-[14px]"><tbody>{rows.map((r, a) => <tr key={a}>{r.map((c, b) => <td key={b} className={'border border-neutral-400 px-2 py-1 whitespace-nowrap ' + (a === 0 ? 'bg-white font-semibold' : 'bg-white text-neutral-700')}><Rich t={c} /></td>)}</tr>)}</tbody></table></div>);
    } else if (/^\s*[-•]\s+/.test(ln)) out.push(<p key={i} className="mb-1 pl-3 -indent-3">· <Rich t={ln.replace(/^\s*[-•]\s+/, '')} /></p>);
    else if (/^\s*Next:/.test(ln)) out.push(<p key={i} className="mt-2 border-l-4 border-[#e8552a] pl-2 font-semibold"><Rich t={ln} /></p>);
    else if (ln.trim()) out.push(<p key={i} className="mb-1.5 last:mb-0"><Rich t={ln.replace(/^#+\s*/, '')} /></p>);
  }
  return <>{out}</>;
}

const lessonText = (l: AskLesson) => [
  `Lesson ${l.number}: ${l.title}${l.subtitle ? ' — ' + l.subtitle : ''}`,
  l.pattern ? 'PATTERN: ' + l.pattern : '',
  l.notes?.length ? 'NOTES:\n' + l.notes.map((n) => '- ' + n.replace(/\*\*/g, '')).join('\n') : '',
  'WORDS:\n' + [...l.words, ...(l.extraWords || [])].map((w) => `${w.pinyin} | ${w.chinese || ''} | ${w.meaning}`).join('\n'),
  l.buildSteps?.length ? 'BUILD STEPS:\n' + l.buildSteps.map((w) => `${w.pinyin} = ${w.meaning}`).join('\n') : '',
  l.examples?.length ? 'EXAMPLES:\n' + l.examples.map((w) => `${w.pinyin} | ${w.chinese || ''} | ${w.meaning}`).join('\n') : '',
  l.conversation?.length ? 'CONVERSATION:\n' + l.conversation.map((c) => `${c.speaker}: ${c.pinyin} = ${c.meaning}`).join('\n') : '',
].filter(Boolean).join('\n\n');

export default function AskChinese({ lesson, earlier, weak }: { lesson: AskLesson; earlier: AskLesson[]; weak?: string }) {
  const [all, setAll] = useState<Record<number, Turn[]>>(load);
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const boxRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);   // closed by default: a small bar, so the lesson page stays short
  const turns = all[lesson.number] || [];
  // the chat scrolls inside its own small box; the page itself does not move
  useEffect(() => { const b = boxRef.current; if (b) b.scrollTop = b.scrollHeight; }, [turns.length, busy, open]);
  const keep = (t: Turn[]) => { const nx = { ...all, [lesson.number]: t.slice(-40) }; setAll(nx); try { localStorage.setItem(KEY, JSON.stringify(nx)); } catch { /* ignore */ } };

  const ask = async (text: string) => {
    const v = text.trim(); if (!v || busy) return;
    setQ(''); setErr(''); setBusy(true); setOpen(true);
    // a question that got no answer (error) is not kept twice when he asks again
    const base = turns.length && turns[turns.length - 1].role === 'user' ? turns.slice(0, -1) : turns;
    const mine: Turn[] = [...base, { role: 'user', text: v }]; keep(mine);
    try {
      const { data } = await supabase.auth.getSession();
      const r = await fetch('/api/chinese', {
        method: 'POST', headers: { 'content-type': 'application/json', Authorization: 'Bearer ' + (data.session?.access_token || ''), 'x-supabase-key': supabaseAnonKey || '' },
        body: JSON.stringify({ mode: 'ask', lesson: lessonText(lesson), earlier: earlier.flatMap((l) => [...l.words, ...(l.extraWords || [])]).map((w) => `${w.pinyin} (${w.chinese || ''}) = ${w.meaning}`).join('; '), question: v, weak: weak || '', messages: base.slice(-10) }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { setErr(j.message || j.error || 'The teacher could not answer (' + r.status + ').'); return; }
      const ans = String(j.text || '').trim();
      if (!ans) { setErr('The teacher gave no answer. Tap "Ask again".'); return; }
      keep([...mine, { role: 'assistant', text: ans }]);
    } catch (e) { setErr('No connection to the teacher. ' + String((e as Error).message || e)); }
    finally { setBusy(false); }
  };
  const lastQ = turns.length && turns[turns.length - 1].role === 'user' ? turns[turns.length - 1].text : '';
  const testing = turns.length > 0 && turns[turns.length - 1].role === 'assistant' && /(^|\n)\s*(Next:|\d+\.\s)/.test(turns[turns.length - 1].text);
  const NEXT = ['Test me on this', 'One more example', 'Say it simpler', 'Check my sentence: '];
  const inRef = useRef<HTMLInputElement>(null);
  const SUGGEST = ['Explain this lesson\'s pattern', 'Test me: ask me one question', 'Give me 3 example sentences'];

  return (
    <div id="ask-lesson" className="border-2 border-[#111] rounded-lg bg-white">
      <button onClick={() => setOpen(!open)} className="w-full flex items-center justify-between gap-2 p-3 text-left">
        <span><b>Ask the teacher about this lesson</b><span className="block text-xs text-neutral-600">{open ? 'Type your doubt in English. Tap any Chinese to hear it.' : turns.length ? `${Math.ceil(turns.length / 2)} question${turns.length > 2 ? 's' : ''} asked — tap to open` : 'A doubt? Tap to open the chat'}</span></span>
        <span className="shrink-0 border border-[#111] rounded-full px-3 py-1 text-sm font-semibold">{open ? 'Close' : 'Open'}</span>
      </button>
      {open && <div className="px-3 pb-3">
        {turns.length === 0 && <div className="flex flex-wrap gap-2">{SUGGEST.map((x) => <button key={x} onClick={() => ask(x)} disabled={busy} className="text-sm border border-neutral-400 rounded-full px-3 py-1.5 bg-[#f4f3f1] text-left">{x}</button>)}</div>}
        {(turns.length > 0 || busy || err) && <div ref={boxRef} className="grid gap-2 max-h-[42vh] overflow-y-auto overscroll-contain border border-neutral-200 rounded-lg p-2 bg-white">
          {turns.map((t, k) => t.role === 'user'
            ? <div key={k} className="justify-self-end max-w-[88%] bg-[#111] text-white rounded-lg rounded-tr-none px-3 py-2">{t.text}</div>
            : <div key={k} className="max-w-[94%] bg-[#f4f3f1] rounded-lg rounded-tl-none px-3 py-2 text-[15px] leading-relaxed"><Answer text={t.text} /></div>)}
          {busy && <div className="text-sm text-neutral-600">The teacher is writing…</div>}
          {err && <div className="text-sm text-red-700 border border-red-600 bg-red-50 rounded-lg p-2">{err}{lastQ && <button onClick={() => ask(lastQ)} className="ml-2 underline font-semibold">Ask again</button>}</div>}
        </div>}
        {turns.length > 0 && !busy && !err && <div className="flex gap-2 mt-2 overflow-x-auto pb-1">
          {testing && <span className="shrink-0 text-xs text-neutral-600 self-center">Type your answer below, or:</span>}
          {NEXT.map((x) => <button key={x} onClick={() => { if (x.endsWith(': ')) { setQ(x); inRef.current?.focus(); } else ask(x); }} className="shrink-0 text-xs border border-neutral-400 rounded-full px-3 py-1.5 bg-[#f4f3f1] whitespace-nowrap">{x.endsWith(': ') ? 'Check my sentence' : x}</button>)}
        </div>}
        <div className="flex items-center gap-2 mt-2">
          <input ref={inRef} value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') ask(q); }} placeholder={testing ? 'Type your answer in pinyin…' : 'Type your doubt, or a sentence to check…'} className="flex-1 min-w-0 border border-neutral-400 rounded-lg px-3 py-2.5" />
          <button onClick={() => ask(q)} disabled={busy || !q.trim()} aria-label="Send" className="w-11 h-11 rounded-full bg-[#e8552a] text-white flex items-center justify-center disabled:opacity-40"><Send className="w-5 h-5" /></button>
        </div>
        {turns.length > 0 && <button onClick={() => { if (confirm('Clear this lesson\'s chat?')) keep([]); }} className="mt-2 text-xs text-neutral-500 underline inline-flex items-center gap-1"><Trash2 className="w-3 h-3" /> Clear this chat</button>}
      </div>}
    </div>
  );
}
