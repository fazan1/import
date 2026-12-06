import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Eye, EyeOff, Lightbulb, Mic, Phone, PhoneOff, RotateCcw, Volume2 } from 'lucide-react';
import { supabase, supabaseAnonKey } from '../lib/supabase';

/* Learn Chinese -> CALL (owner: 'a call like Gemini, in each lesson — talk in flow, no memorising').
   One tap starts it; after that there are no buttons to press: the partner speaks (phone voice), the microphone opens by
   itself, what the phone heard is sent by itself, the partner answers. Nothing is corrected during the call; the fixes
   are listed when he hangs up. Same /api/chinese talk service as the chat, with a scene built from THIS lesson. */

interface W { pinyin: string; chinese?: string; meaning: string }
export interface CallLesson { number: number; title: string; subtitle?: string; pattern?: string; words: W[]; extraWords?: W[]; examples?: W[]; conversation?: { chinese?: string }[]; quizzes?: { meaning?: { chinese?: string }[] } }
interface Line { chinese: string; pinyin: string; english: string }
interface Fb { ok: boolean; heard?: string; english?: string; better?: Line | null; note?: string }
type Msg = { who: 'ai'; line: Line } | { who: 'me'; text: string; fb?: Fb | null };
type Stage = 'idle' | 'thinking' | 'speaking' | 'listening' | 'paused' | 'ended';

const isBye = (t: string) => /zai ?jian|再见|拜拜/i.test(t.normalize('NFD').replace(/[̀-ͯ]/g, ''));

export default function CallChinese({ lesson, lessons, onBack, onAnswer }: { lesson: CallLesson; lessons: CallLesson[]; onBack: () => void; onAnswer: () => void }) {
  const [stage, setStage] = useState<Stage>('idle');
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [hint, setHint] = useState<Line | null>(null);
  const [showHint, setShowHint] = useState(false);
  const [words, setWords] = useState(false);          // the written words are hidden, like on a real call
  const [slow, setSlow] = useState(true);
  const [live, setLive] = useState('');
  const [err, setErr] = useState('');
  const [secs, setSecs] = useState(0);
  const alive = useRef(false);                          // the call is running
  const msgsRef = useRef<Msg[]>([]); msgsRef.current = msgs;
  const slowRef = useRef(slow); slowRef.current = slow;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const recRef = useRef<any>(null);
  const silent = useRef(0);                             // listening rounds in a row with nothing heard
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const lock = useRef<any>(null);

  const used = lessons.filter((l) => l.number <= lesson.number);
  const all = (l: CallLesson) => [...l.words, ...(l.extraWords || []), ...(l.examples || []), ...(l.conversation || []), ...(l.quizzes?.meaning || [])];
  const vocab = used.flatMap((l) => [...l.words, ...(l.extraWords || [])]).map((w) => `${w.pinyin} | ${w.chinese || ''} | ${w.meaning}`).join('\n');
  const chars = [...new Set(used.flatMap(all).map((x) => x.chinese || '').join('').replace(/[^一-鿿]/g, '').split(''))].join('');
  const courseChars = [...new Set(lessons.flatMap(all).map((x) => x.chinese || '').join('').replace(/[^一-鿿]/g, '').split(''))].join('');
  const examples = [...(lesson.examples || []), ...used.filter((l) => l.number < lesson.number).flatMap((l) => (l.examples || []).slice(0, 4))].slice(0, 50).map((e) => `${e.pinyin} | ${e.chinese || ''} | ${e.meaning}`).join('\n');
  const pyMap = new Map<string, string>(); lessons.forEach((l) => [...l.words, ...(l.extraWords || [])].forEach((w) => { const z = (w.chinese || '').trim(); if (z && !/[ ,]/.test(z) && !pyMap.has(z)) pyMap.set(z, w.pinyin); }));
  ['吗|ma', '不|bù', '没|méi', '的|de', '了|le', '个|ge'].forEach((x) => { const [z, p] = x.split('|'); if (!pyMap.has(z)) pyMap.set(z, p); });
  const toPinyin = (zh: string) => { let out = ''; let i = 0; while (i < zh.length) { let hit = ''; for (let n = Math.min(4, zh.length - i); n >= 1 && !hit; n--) { const p = pyMap.get(zh.slice(i, i + n)); if (p) { hit = p; i += n; } } if (hit) out += hit + ' '; else { out += /[一-鿿]/.test(zh[i]) ? zh[i] + ' ' : ''; i++; } } return out.trim(); };

  const scene = `A PHONE CALL to practise Lesson ${lesson.number}: "${lesson.title}"${lesson.pattern ? ' (pattern: ' + lesson.pattern + ')' : ''}. You are a friendly Chinese supplier on the phone with the buyer. `
    + 'Keep the call flowing like real small talk: ONE short line per turn (3 to 8 words), almost always ending in a simple question he can answer with this lesson\'s pattern and words. Mix in words of earlier lessons so they stay alive. '
    + 'React to what he said first in one or two words when the allowed words permit, then ask the next thing. Change the topic often (who, what he wants, what he has, whose it is) so it never loops on one question. '
    + 'He speaks through a phone microphone that often mishears: if his line makes no sense, treat it as the closest sensible answer; if nothing fits, simply ask your question again in an easier way. Never comment on his mistakes during the call. '
    + 'LONG CONVERSATION: never close the call yourself; it ends only when he says zàijiàn. Variation code ' + Math.floor(Math.random() * 100000) + '.';

  const say = (text: string, onEnd: () => void) => {
    try {
      const synth = window.speechSynthesis; if (!synth || !text) { onEnd(); return; }
      synth.cancel();
      let fired = false; const end = () => { if (!fired) { fired = true; onEnd(); } };
      const u = new SpeechSynthesisUtterance(text); u.lang = 'zh-CN'; u.rate = slowRef.current ? 0.7 : 1;
      const v = synth.getVoices().find((x) => /^zh[-_]CN/i.test(x.lang)) || synth.getVoices().find((x) => /^zh/i.test(x.lang)); if (v) u.voice = v;
      u.onend = end; u.onerror = end; synth.speak(u);
      window.setTimeout(end, 3000 + text.length * 700);   // some phones never report the end of speech
    } catch { onEnd(); }
  };

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const SR: any = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;

  const listen = () => {
    if (!alive.current) return;
    if (!SR) { setStage('paused'); setErr('This browser cannot listen. Open the site in Chrome to use the call.'); return; }
    try {
      const r = new SR(); r.lang = 'zh-CN'; r.interimResults = true; r.continuous = false; r.maxAlternatives = 5;
      recRef.current = r; let heard = ''; let bad = '';
      const inCourse = (t: string) => { const c = t.replace(/[^一-鿿]/g, ''); return !!c && c.split('').every((x) => courseChars.includes(x)); };
      const android = /Android/i.test(navigator.userAgent);
      setStage('listening'); setLive(''); setErr('');
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      r.onresult = (e: any) => {
        let t = '';
        for (let k = android ? e.results.length - 1 : 0; k < e.results.length; k++) {
          const res = e.results[k]; let best = res[0].transcript as string;
          if (res.isFinal && !inCourse(best)) for (let a = 1; a < res.length; a++) if (inCourse(res[a].transcript)) { best = res[a].transcript; break; }
          t += best;
        }
        heard = t; setLive(t);
      };
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      r.onerror = (e: any) => { bad = e.error || 'error'; };
      r.onend = () => {
        recRef.current = null; setLive('');
        if (!alive.current) return;
        const t = heard.trim();
        if (t) { silent.current = 0; send(t); return; }
        if (bad === 'not-allowed' || bad === 'service-not-allowed') { setStage('paused'); setErr('The microphone is blocked. Tap the icon left of the address bar → Permissions → Microphone → Allow, then reload.'); return; }
        silent.current++;
        if (silent.current >= 3) { setStage('paused'); return; }   // he went quiet: wait for a tap instead of beeping for ever
        window.setTimeout(listen, 300);
      };
      r.start();
    } catch { setStage('paused'); setErr('The phone could not start listening.'); }
  };

  const ask = async (list: Msg[]) => {
    setStage('thinking'); setErr(''); setShowHint(false);
    try {
      const { data } = await supabase.auth.getSession();
      const post = () => fetch('/api/chinese', {
        method: 'POST', headers: { 'content-type': 'application/json', Authorization: 'Bearer ' + (data.session?.access_token || ''), 'x-supabase-key': supabaseAnonKey || '' },
        body: JSON.stringify({ scene, vocab, examples, chars, messages: list.map((m) => (m.who === 'ai' ? { role: 'assistant', text: m.line.chinese } : { role: 'user', text: m.text })) }),
      });
      let r = await post();
      if (r.status === 502 || r.status === 504) r = await post();
      const j = await r.json().catch(() => ({}));
      if (!alive.current) return;
      if (!r.ok || !j.reply?.chinese) { setStage('paused'); setErr(j.message || j.error || 'The line dropped (' + r.status + '). Tap the microphone to carry on.'); return; }
      const next = [...list];
      if (j.feedback && next.length && next[next.length - 1].who === 'me') next[next.length - 1] = { ...(next[next.length - 1] as Extract<Msg, { who: 'me' }>), fb: j.feedback };
      next.push({ who: 'ai', line: j.reply });
      setMsgs(next); setHint(j.hint || null);
      const last = list[list.length - 1]; const bye = !!last && last.who === 'me' && isBye(last.text);
      setStage('speaking');
      say(j.reply.chinese, () => { if (!alive.current) return; if (bye) hangUp(); else window.setTimeout(listen, 250); });
    } catch (e) { if (alive.current) { setStage('paused'); setErr('No connection. ' + String((e as Error).message || e)); } }
  };

  const send = (t: string) => { onAnswer(); const list: Msg[] = [...msgsRef.current, { who: 'me', text: t }]; setMsgs(list); ask(list); };

  const start = async () => {
    alive.current = true; silent.current = 0; setMsgs([]); setSecs(0); setHint(null); setErr('');
    try { lock.current = await (navigator as unknown as { wakeLock?: { request: (t: string) => Promise<unknown> } }).wakeLock?.request('screen'); } catch { /* ignore */ }
    try { window.speechSynthesis?.speak(new SpeechSynthesisUtterance('')); } catch { /* unlocks the voice on phones: must happen inside the tap */ }
    ask([]);
  };
  const hangUp = () => {
    alive.current = false;
    try { recRef.current?.abort(); } catch { /* ignore */ }
    try { window.speechSynthesis?.cancel(); } catch { /* ignore */ }
    try { lock.current?.release?.(); } catch { /* ignore */ }
    setStage('ended');
  };
  const resume = () => { silent.current = 0; setErr(''); const m = msgsRef.current; if (!m.length || m[m.length - 1].who === 'me') ask(m); else listen(); };
  const repeat = () => { const m = [...msgsRef.current].reverse().find((x) => x.who === 'ai') as Extract<Msg, { who: 'ai' }> | undefined; if (!m) return; try { recRef.current?.abort(); } catch { /* ignore */ } silent.current = 0; setStage('speaking'); say(m.line.chinese, () => { if (alive.current) window.setTimeout(listen, 250); }); };
  const help = () => { if (!hint) return; setShowHint(true); try { recRef.current?.abort(); } catch { /* ignore */ } silent.current = 0; setStage('speaking'); say(hint.chinese, () => { if (alive.current) window.setTimeout(listen, 250); }); };

  useEffect(() => () => { alive.current = false; try { recRef.current?.abort(); } catch { /* ignore */ } try { window.speechSynthesis?.cancel(); } catch { /* ignore */ } try { lock.current?.release?.(); } catch { /* ignore */ } }, []);
  useEffect(() => { if (stage === 'idle' || stage === 'ended') return; const id = window.setInterval(() => setSecs((s) => s + 1), 1000); return () => window.clearInterval(id); }, [stage === 'idle' || stage === 'ended']);

  const lastAi = [...msgs].reverse().find((m) => m.who === 'ai') as Extract<Msg, { who: 'ai' }> | undefined;
  const mine = msgs.filter((m) => m.who === 'me') as Extract<Msg, { who: 'me' }>[];
  const lastMe = mine[mine.length - 1];
  const marked = mine.filter((m) => m.fb);
  const good = marked.filter((m) => m.fb!.ok).length;
  const pct = marked.length ? Math.round((good / marked.length) * 100) : 0;
  const clock = `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`;
  const label: Record<Stage, string> = { idle: '', thinking: 'Partner is thinking…', speaking: 'Partner is speaking…', listening: 'Your turn — speak now', paused: 'Call on hold', ended: 'Call ended' };

  return (
    <div className="max-w-xl mx-auto">
      <button onClick={() => { hangUp(); onBack(); }} className="inline-flex items-center gap-1 text-sm mb-2"><ArrowLeft className="w-4 h-4" /> Back to the lesson</button>

      {stage === 'idle' && <div className="bg-white border border-neutral-300 rounded-xl p-5 text-center">
        <div className="text-xs font-mono uppercase tracking-wider text-neutral-600">Lesson {lesson.number} · call practice</div>
        <h1 className="text-2xl font-bold mt-1">{lesson.title}</h1>
        <p className="text-sm text-neutral-700 mt-2">A phone call with a supplier who uses only the words of {lesson.number === 1 ? 'Lesson 1' : `Lessons 1–${lesson.number}`}. No typing, no buttons: he speaks, you answer, he speaks again.</p>
        <button onClick={start} style={{ borderRadius: 9999 }} className="mt-5 mx-auto w-24 h-24 bg-green-600 text-white flex items-center justify-center" aria-label="Start the call"><Phone className="w-10 h-10" /></button>
        <div className="font-semibold mt-2">Start the call</div>
        <label className="mt-4 inline-flex items-center gap-2 text-sm"><input type="checkbox" checked={slow} onChange={(e) => setSlow(e.target.checked)} /> He speaks slowly</label>
        <ul className="text-left text-sm text-neutral-700 mt-4 space-y-1.5 border-t border-neutral-200 pt-3">
          <li>· Stuck? Tap <b>Help me</b>: you hear a good answer, then say it yourself.</li>
          <li>· Did not catch it? Tap <b>Repeat</b>.</li>
          <li>· Say <b>zàijiàn</b> or tap the red button to hang up. Your mistakes are shown only after the call.</li>
          <li>· Use Chrome, in a quiet place, phone close to your mouth.</li>
        </ul>
      </div>}

      {stage !== 'idle' && stage !== 'ended' && <div className="bg-[#111] text-white rounded-xl p-5 text-center min-h-[70vh] flex flex-col">
        <div className="text-xs font-mono uppercase tracking-wider text-neutral-400">Lesson {lesson.number} · {clock}</div>
        <div className="flex-1 flex flex-col items-center justify-center">
          <div className={'w-32 h-32 rounded-full flex items-center justify-center border-4 ' + (stage === 'listening' ? 'border-green-500 bg-green-600 animate-pulse' : stage === 'speaking' ? 'border-[#e8552a] bg-[#e8552a]' : 'border-neutral-600 bg-neutral-800')}>
            {stage === 'listening' ? <Mic className="w-14 h-14" /> : stage === 'speaking' ? <Volume2 className="w-14 h-14" /> : <Phone className="w-12 h-12 text-neutral-400" />}
          </div>
          <div className="text-xl font-semibold mt-4">{label[stage]}</div>
          {stage === 'listening' && <div className="text-sm text-neutral-300 mt-1 min-h-[1.25rem] font-mono">{live ? toPinyin(live) || live : 'Take your time'}</div>}
          {stage === 'paused' && <button onClick={resume} className="mt-3 bg-green-600 rounded-full px-5 py-2.5 font-semibold inline-flex items-center gap-2"><Mic className="w-5 h-5" /> Tap to carry on</button>}
          {err && <div className="mt-3 text-sm bg-amber-100 text-amber-900 rounded-lg p-2 max-w-xs">{err}</div>}

          {words && lastAi && <div className="mt-4 w-full bg-neutral-800 rounded-lg p-3 text-left">
            <div className="text-[11px] uppercase font-mono text-neutral-400">He said</div>
            <div className="font-mono text-lg">{lastAi.line.pinyin}</div><div className="text-sm text-neutral-300">{lastAi.line.english}</div>
            {lastMe && <><div className="text-[11px] uppercase font-mono text-neutral-400 mt-2">The phone heard you say</div><div className="font-mono">{toPinyin(lastMe.text) || lastMe.text}</div></>}
          </div>}
          {showHint && hint && <div className="mt-3 w-full bg-white text-[#111] rounded-lg p-3 text-left">
            <div className="text-[11px] uppercase font-mono text-neutral-600">You can say</div>
            <div className="font-mono text-lg">{hint.pinyin}</div><div className="text-sm text-neutral-700">{hint.english}</div>
          </div>}
        </div>

        <div className="flex justify-center gap-2 flex-wrap">
          <button onClick={repeat} disabled={!lastAi || stage === 'thinking'} className="rounded-full border border-neutral-500 px-3 py-2 text-sm inline-flex items-center gap-1.5 disabled:opacity-40"><RotateCcw className="w-4 h-4" /> Repeat</button>
          <button onClick={help} disabled={!hint || stage === 'thinking'} className="rounded-full border border-neutral-500 px-3 py-2 text-sm inline-flex items-center gap-1.5 disabled:opacity-40"><Lightbulb className="w-4 h-4" /> Help me</button>
          <button onClick={() => setWords(!words)} className="rounded-full border border-neutral-500 px-3 py-2 text-sm inline-flex items-center gap-1.5">{words ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />} {words ? 'Hide words' : 'Show words'}</button>
          <button onClick={() => setSlow(!slow)} className="rounded-full border border-neutral-500 px-3 py-2 text-sm">{slow ? 'Slow' : 'Normal'} speed</button>
        </div>
        <button onClick={hangUp} style={{ borderRadius: 9999 }} className="mt-4 mx-auto w-16 h-16 bg-red-600 flex items-center justify-center" aria-label="End the call"><PhoneOff className="w-7 h-7" /></button>
        <div className="text-xs text-neutral-400 mt-1">End call</div>
      </div>}

      {stage === 'ended' && <div className="bg-white border border-neutral-300 rounded-xl p-5">
        <div className="text-xs font-mono uppercase tracking-wider text-neutral-600">Call ended · {clock}</div>
        <h1 className="text-2xl font-bold mt-1">{mine.length === 0 ? 'No lines spoken' : marked.length ? `${pct}% right first time` : `${mine.length} lines spoken`}</h1>
        {mine.length > 0 && <p className="text-sm text-neutral-700 mt-1">You spoke {mine.length} {mine.length === 1 ? 'line' : 'lines'} in {clock}. {pct >= 80 ? 'That flowed well.' : 'Every call makes the next one easier.'} Some "mistakes" below may only be the phone mishearing you.</p>}
        {marked.filter((m) => !m.fb!.ok && m.fb!.better).length > 0 && <>
          <div className="text-xs font-mono uppercase tracking-wider text-neutral-600 mt-4 mb-1">To fix</div>
          <div className="space-y-2">{marked.filter((m) => !m.fb!.ok && m.fb!.better).map((m, i) => <div key={i} className="border border-neutral-300 rounded-lg p-3">
            <div className="text-sm text-neutral-500 line-through font-mono">{toPinyin(m.text) || m.text}</div>
            <div className="font-mono text-lg flex items-center gap-2">{m.fb!.better!.pinyin}<button onClick={() => say(m.fb!.better!.chinese, () => {})} aria-label="Listen" className="w-7 h-7 rounded-full border border-[#111] flex items-center justify-center shrink-0"><Volume2 className="w-3.5 h-3.5" /></button></div>
            <div className="text-sm text-neutral-700">{m.fb!.better!.english}</div>
            {m.fb!.note && <div className="text-sm mt-1">{m.fb!.note}</div>}
          </div>)}</div>
        </>}
        <div className="flex gap-2 mt-5">
          <button onClick={() => { setStage('idle'); }} className="flex-1 bg-green-600 text-white font-bold rounded-lg py-3 inline-flex items-center justify-center gap-2"><Phone className="w-5 h-5" /> Call again</button>
          <button onClick={onBack} className="flex-1 border border-[#111] font-semibold rounded-lg py-3">Back to the lesson</button>
        </div>
      </div>}
    </div>
  );
}
