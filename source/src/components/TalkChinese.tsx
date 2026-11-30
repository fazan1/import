import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Eye, Lightbulb, Mic, RotateCcw, Send, Volume2 } from 'lucide-react';
import { supabase, supabaseAnonKey } from '../lib/supabase';

/* Learn Chinese -> Talk. A spoken role-play with an AI partner (/api/chinese) that uses only the words of the lessons done.
   The phone listens (speech recognition zh-CN) and speaks (speech synthesis); typing pinyin works too. */

interface W { pinyin: string; chinese?: string; meaning: string }
export interface TalkLesson { number: number; title: string; words: W[]; extraWords?: W[]; examples?: W[]; conversation?: { chinese?: string }[]; quizzes?: { meaning?: { chinese?: string }[] } }
interface Line { chinese: string; pinyin: string; english: string }
interface Fb { ok: boolean; heard?: string; english?: string; better?: Line | null; note?: string }
type Msg = { who: 'ai'; line: Line; show?: boolean } | { who: 'me'; text: string; shown?: string; fb?: Fb | null; secs?: number };

const SCENES: { id: string; name: string; from: number; scene: string }[] = [
  { id: 'meet', name: 'Meet a supplier', from: 1, scene: 'First meeting with a supplier at his shop. Greet, ask what he has, say what you want and do not want.' },
  { id: 'price', name: 'Ask stock and price', from: 4, scene: 'The buyer asks if there is stock, how much for one, and says how many he wants.' },
  { id: 'bargain', name: 'Bargain on the price', from: 6, scene: 'The price is too expensive. The buyer bargains for a cheaper price; the supplier gives a little.' },
  { id: 'pay', name: 'Payment and shipping', from: 7, scene: 'Agreeing when the buyer pays and when the supplier ships; checking if the goods were sent.' },
  { id: 'visit', name: 'Visit the factory', from: 8, scene: 'The buyer is coming to China to visit the factory: when, where, how, and why.' },
  { id: 'problem', name: 'A problem with the goods', from: 11, scene: 'There is a problem with the goods or the price is wrong. The buyer explains, the supplier answers.' },
  { id: 'order', name: 'Samples and an order', from: 16, scene: 'The buyer asks for a sample, checks quality, and places an order.' },
  { id: 'free', name: 'Free talk', from: 1, scene: 'Free small talk between a buyer and a Chinese supplier who are friends.' },
];

/* Every conversation gets a random twist, so the same scene never runs the same way twice. */
const pick = <T,>(a: T[]) => a[Math.floor(Math.random() * a.length)];
const twist = () => [
  pick(['The supplier is friendly and talkative.', 'The supplier is busy and answers very shortly.', 'The supplier is a tough bargainer.', 'The supplier is polite and a little shy.', 'The supplier is in a hurry.']),
  pick(['The supplier opens with a greeting.', 'The supplier opens by asking what the buyer wants.', 'The supplier opens by asking who the buyer is.', 'The supplier opens by asking where the buyer is.', 'The supplier opens by saying he has goods today.']),
  pick(['He has plenty of stock.', 'He has only a little stock.', 'He has no stock today.', 'His goods are good but expensive.', 'His goods are cheap.', 'His boss is not here today.']),
  pick(['Use different numbers and prices from usual.', 'Ask at least one "why" or "when" question if those words are allowed.', 'Ask the buyer about himself once.', 'Say no to the buyer once, then agree.', 'Ask one question the buyer must answer with a number, if number words are allowed.']),
  'Variation code ' + Math.floor(Math.random() * 100000) + ': make this conversation clearly different from a standard one.',
].join(' ');

let RATE = (() => { try { return localStorage.getItem('learn-chinese-voice') === 'slow' ? 0.7 : 1; } catch { return 1; } })();
function speak(text: string, onEnd?: () => void, rate?: number) {
  try {
    const synth = window.speechSynthesis; if (!synth) return;
    synth.cancel();
    const u = new SpeechSynthesisUtterance(text); u.lang = 'zh-CN'; u.rate = rate ?? RATE;
    const v = synth.getVoices().find((x) => /^zh[-_]CN/i.test(x.lang)) || synth.getVoices().find((x) => /^zh/i.test(x.lang));
    if (v) u.voice = v;
    if (onEnd) u.onend = onEnd;
    synth.speak(u);
  } catch { /* ignore */ }
}
/* several lines one after the other (the corrected sentence, then the partner's line); onEnd fires once, after the last —
   or after a generous wait, because some phones never report the end of speech */
function speakSeq(texts: string[], onEnd?: () => void) {
  try {
    const synth = window.speechSynthesis; const list = texts.filter(Boolean);
    let fired = false; const end = () => { if (!fired) { fired = true; onEnd?.(); } };
    if (!synth || !list.length) { end(); return; }
    synth.cancel();
    const v = synth.getVoices().find((x) => /^zh[-_]CN/i.test(x.lang)) || synth.getVoices().find((x) => /^zh/i.test(x.lang));
    list.forEach((t, i) => { const u = new SpeechSynthesisUtterance(t); u.lang = 'zh-CN'; u.rate = RATE; if (v) u.voice = v; if (i === list.length - 1) u.onend = end; synth.speak(u); });
    window.setTimeout(end, 2500 + list.join('').length * 650);
  } catch { onEnd?.(); }
}
const Spk = ({ text }: { text: string }) => <button onClick={() => speak(text)} aria-label="Listen" className="shrink-0 w-8 h-8 rounded-full border border-current flex items-center justify-center"><Volume2 className="w-4 h-4" /></button>;

export default function TalkChinese({ lessons, level, onBack, onAnswer }: { lessons: TalkLesson[]; level: number; onBack: () => void; onAnswer: () => void }) {
  const [upTo, setUpTo] = useState(level);
  const [scene, setScene] = useState<typeof SCENES[number] | null>(null);
  const [tw, setTw] = useState('');
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [hint, setHint] = useState<Line | null>(null);
  const [opts, setOpts] = useState<Line[]>([]);
  const [showHint, setShowHint] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [micErr, setMicErr] = useState('');
  const [micOn, setMicOn] = useState(false);
  const [live, setLive] = useState('');
  const [pending, setPending] = useState('');
  const pendTimer = useRef<number | undefined>(undefined);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const recRef = useRef<any>(null);   // microphone trouble is shown apart: 'Try again' there must not re-ask the AI
  const [done, setDone] = useState(false);
  const [text, setText] = useState('');
  const [hearing, setHearing] = useState(false);
  const [quick, setQuick] = useState(false);
  // CHAT PRACTICE settings (owner): Chinese written in English letters (pinyin), the translation always shown, and a conversation that keeps going
  const loadOpt = (k: string) => { try { return localStorage.getItem('learn-chinese-talk-' + k) === '1'; } catch { return false; } };
  const [pinyinOnly, setPinyinOnly] = useState(() => loadOpt('pinyin'));
  const [showEn, setShowEn] = useState(() => loadOpt('english'));
  const [long, setLong] = useState(() => loadOpt('long'));
  const [suggest, setSuggest] = useState(() => { try { return localStorage.getItem('learn-chinese-talk-suggest') !== '0'; } catch { return true; } });   // the three tap-to-send answers; off = he makes his own sentence
  const [tapped, setTapped] = useState(0);
  // VOICE CONVERSATION (owner: 'AI chat by voice, slowly, to improve my oral'): the partner speaks slowly, then the microphone opens by itself
  const [voice, setVoice] = useState(() => loadOpt('voice'));
  const voiceRef = useRef(voice); voiceRef.current = voice;
  const listenRef = useRef<() => void>(() => {});
  const aliveRef = useRef(true);
  useEffect(() => () => { aliveRef.current = false; }, []);
  const setOpt = (k: string, v: boolean, f: (b: boolean) => void) => { f(v); try { localStorage.setItem('learn-chinese-talk-' + k, v ? '1' : '0'); } catch { /* ignore */ } };
  const timerOn = false;   // off by default: a learner needs thinking time, not pressure
  const [hintStep, setHintStep] = useState(0);     // 0 hidden, 1 the first word only, 2 the whole line
  const [tick, setTick] = useState(0);
  const t0 = useRef(0);
  useEffect(() => { const id = window.setInterval(() => setTick((x) => x + 1), 250); return () => window.clearInterval(id); }, []);
  const [slow, setSlow] = useState(RATE < 1);
  const flipVoice = () => { const n = !slow; setSlow(n); RATE = n ? 0.7 : 1; try { localStorage.setItem('learn-chinese-voice', n ? 'slow' : 'normal'); } catch { /* ignore */ } };
  const endRef = useRef<HTMLDivElement>(null);
  useEffect(() => { endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' }); }, [msgs, busy, showHint]);
  useEffect(() => () => { try { window.speechSynthesis?.cancel(); } catch { /* ignore */ } }, []);

  const used = lessons.filter((l) => l.number <= upTo);
  const vocab = used.flatMap((l) => [...l.words, ...(l.extraWords || [])]).map((w) => `${w.pinyin} | ${w.chinese || ''} | ${w.meaning}`).join('\n');
  // every Chinese character that appears anywhere in the lessons done = what the partner may use (checked on the server)
  const chars = [...new Set(used.flatMap((l) => [...l.words, ...(l.extraWords || []), ...(l.examples || []), ...(l.conversation || []), ...(l.quizzes?.meaning || [])]).map((x) => x.chinese || '').join('').replace(/[^\u4e00-\u9fff]/g, '').split(''))].join('');
  const courseChars = [...new Set(lessons.flatMap((l) => [...l.words, ...(l.extraWords || []), ...(l.examples || []), ...(l.conversation || []), ...(l.quizzes?.meaning || [])]).map((x) => x.chinese || '').join('').replace(/[^\u4e00-\u9fff]/g, '').split(''))].join('');
  const pyMap = new Map<string, string>(); lessons.forEach((l) => [...l.words, ...(l.extraWords || [])].forEach((w) => { const z = (w.chinese || '').trim(); if (z && !/[ ,]/.test(z) && !pyMap.has(z)) pyMap.set(z, w.pinyin); }));
  ['吗|ma', '不|bù', '没|méi', '的|de', '了|le', '个|ge'].forEach((x) => { const [z, p] = x.split('|'); if (!pyMap.has(z)) pyMap.set(z, p); });
  const examples = used.flatMap((l) => (l.examples || []).slice(0, upTo <= 3 ? 20 : 6)).slice(-60).map((e) => `${e.pinyin} | ${e.chinese || ''} | ${e.meaning}`).join('\n');

  const call = async (sc: typeof SCENES[number], list: Msg[], t = tw, isLong = long) => {
    setBusy(true); setErr(''); setShowHint(false); setHintStep(0);
    try {
      const { data } = await supabase.auth.getSession();
      const post = () => fetch('/api/chinese', {
        method: 'POST', headers: { 'content-type': 'application/json', Authorization: 'Bearer ' + (data.session?.access_token || ''), 'x-supabase-key': supabaseAnonKey || '' },
        body: JSON.stringify({ scene: sc.scene + ' ' + t + (isLong ? ' LONG CONVERSATION: do not close it; when one topic is finished, start another with the allowed words (goods, price, payment, shipping, who someone is, where something is); stop only when he says zàijiàn.' : '') + (quick ? ' QUICK-FIRE DRILL: ask ONE very short, simple question per turn (3 to 6 words) that he can answer in 2 to 4 words; reuse the same few question types again and again with different words so his answers become automatic; no long sentences; about 12 exchanges before closing.' : ''), vocab, examples, chars, messages: list.map((m) => (m.who === 'ai' ? { role: 'assistant', text: m.line.chinese } : { role: 'user', text: m.text })) }),
      });
      let r = await post();
      if (r.status === 502 || r.status === 504) r = await post();   // one quiet second try before showing an error
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { setErr(j.message || j.error || 'The AI partner could not answer (' + r.status + ').'); return; }
      const next = [...list];
      if (j.feedback && next.length && next[next.length - 1].who === 'me') next[next.length - 1] = { ...(next[next.length - 1] as Extract<Msg, { who: 'me' }>), fb: j.feedback };
      next.push({ who: 'ai', line: j.reply });
      setMsgs(next); setHint(j.hint || null); setOpts(Array.isArray(j.options) ? j.options : []); { const bye = /zai ?jian|再见/i.test(String((list[list.length - 1] as { text?: string } | undefined)?.text || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')); setDone(isLong ? bye : !!j.done || bye); }
      t0.current = Date.now();
      { const bye2 = /zai ?jian|再见/i.test(String((list[list.length - 1] as { text?: string } | undefined)?.text || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')); const over = isLong ? bye2 : !!j.done || bye2;
        const fix = voiceRef.current && j.feedback && !j.feedback.ok && j.feedback.better?.chinese ? [j.feedback.better.chinese] : [];
        speakSeq([...fix, j.reply.chinese], () => { t0.current = Date.now(); if (voiceRef.current && !over && aliveRef.current) window.setTimeout(() => { if (aliveRef.current && voiceRef.current) listenRef.current(); }, 400); }); }
    } catch (e) { setErr('No connection to the AI partner. ' + String((e as Error).message || e)); }
    finally { setBusy(false); }
  };
  const begin = (sc: typeof SCENES[number], isLong = long) => { const t = twist(); setTw(t); setScene(sc); setMsgs([]); setDone(false); setHint(null); setOpts([]); setTapped(0); call(sc, [], t, isLong); };
  const surprise = () => begin(pick(SCENES.filter((x) => upTo >= x.from)));
  const chatPractice = () => { setOpt('pinyin', true, setPinyinOnly); setOpt('english', true, setShowEn); setOpt('long', true, setLong); begin(SCENES.find((x) => x.id === 'free')!, true); };
  const say = (t: string, shown?: string) => { const v = t.trim(); if (!v || busy || !scene) return; setText(''); setMicErr(''); setOpts([]); onAnswer(); const secs = t0.current ? Math.round((Date.now() - t0.current) / 100) / 10 : undefined; t0.current = 0; const list: Msg[] = [...msgs, { who: 'me', text: v, shown, secs }]; setMsgs(list); call(scene, list); };

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const SR: any = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
  /* What the phone heard is first SHOWN (in pinyin, from the lesson words) and sent after a short pause, so a wrong
     hearing can be thrown away with "Say again". The whole utterance is taken when the phone stops listening - it is no
     longer cut at the first pause. Of the phone's guesses, the one made of lesson characters wins. */
  const toPinyin = (zh: string) => {
    let out = ''; let i = 0;
    while (i < zh.length) {
      let hit = '';
      for (let n = Math.min(4, zh.length - i); n >= 1 && !hit; n--) { const p = pyMap.get(zh.slice(i, i + n)); if (p) { hit = p; i += n; } }
      if (hit) out += hit + ' '; else { out += /[\u4e00-\u9fff]/.test(zh[i]) ? zh[i] + ' ' : ''; i++; }
    }
    return out.trim();
  };
  const sendPending = (t: string) => { window.clearTimeout(pendTimer.current); setPending(''); say(t); };
  const dropPending = () => { window.clearTimeout(pendTimer.current); setPending(''); };
  const listen = () => {
    if (hearing) { try { recRef.current?.stop(); } catch { /* ignore */ } return; }   // second tap = I have finished speaking
    if (!SR || busy) return;
    try {
      window.speechSynthesis?.cancel(); dropPending();
      const r = new SR(); r.lang = 'zh-CN'; r.interimResults = true; r.continuous = false; r.maxAlternatives = 5; setHearing(true); setMicOn(false); setLive(''); setMicErr('');
      recRef.current = r; let heard = '';
      // true when every character of a guess is a character of the COURSE (all 16 lessons, not only the lessons chosen:
      // judging by the chosen lessons turned a correctly heard later word, e.g. 是 shì, into an earlier one, e.g. 他 tā)
      const inCourse = (t: string) => { const c = t.replace(/[^\u4e00-\u9fff]/g, ''); return !!c && c.split('').every((x) => courseChars.includes(x)); };
      const android = /Android/i.test(navigator.userAgent);
      r.onaudiostart = () => setMicOn(true);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      r.onresult = (e: any) => {
        let t = '';
        // Chrome on Android repeats the growing sentence as several results: joining them doubles the words -> take the last one only
        for (let k = android ? e.results.length - 1 : 0; k < e.results.length; k++) {
          const res = e.results[k]; let best = res[0].transcript as string;
          // the phone's own first guess is kept; another guess replaces it only when the first has a character that is in no lesson at all
          if (res.isFinal && !inCourse(best)) for (let a = 1; a < res.length; a++) if (inCourse(res[a].transcript)) { best = res[a].transcript; break; }
          t += best;
        }
        heard = t; setLive(t);
      };
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      r.onerror = (e: any) => setMicErr(e.error === 'not-allowed' ? 'The microphone is blocked. Tap the icon left of the address bar → Permissions → Microphone → Allow, then reload. Until then, type pinyin in the box.' : e.error === 'no-speech' ? 'I did not hear anything. Tap the microphone and speak.' : e.error === 'aborted' ? '' : 'The phone could not listen (' + e.error + ').');
      r.onend = () => {
        setHearing(false); setMicOn(false); recRef.current = null; setLive('');
        const t = heard.trim(); if (!t) return;
        setPending(t);   // waits for his tap: no countdown
      };
      r.start();
    } catch { setHearing(false); setMicErr('The phone could not start listening.'); }
  };

  listenRef.current = listen;
  const setVoiceMode = (v: boolean) => { setOpt('voice', v, setVoice); if (v && !slow) flipVoice(); if (!v) { try { recRef.current?.stop(); } catch { /* ignore */ } } };

  const mine = msgs.filter((m) => m.who === 'me') as Extract<Msg, { who: 'me' }>[];
  const good = mine.filter((m) => m.fb?.ok).length;
  const timed = mine.filter((m) => m.secs !== undefined && m.secs < 120);
  const avgSecs = timed.length ? Math.round((timed.reduce((a, m) => a + (m.secs || 0), 0) / timed.length) * 10) / 10 : null;
  const waiting = !busy && !done && t0.current ? (Date.now() - t0.current) / 1000 : 0; void tick;

  if (!scene) return (
    <>
      <button onClick={onBack} className="flex items-center gap-1 text-sm mb-3"><ArrowLeft className="w-4 h-4" /> All lessons</button>
      <h1 className="text-2xl font-bold">Talk — AI conversation partner</h1>
      <p className="text-neutral-600 text-sm">Speak with a Chinese "supplier". It uses only the words from your lessons, answers out loud, and corrects you after every line.</p>
      <div className="border border-neutral-300 rounded-lg bg-white p-3 mt-3 flex items-center justify-between gap-3">
        <span className="text-sm">Use the words of lessons 1 to</span>
        <select value={upTo} onChange={(e) => setUpTo(Number(e.target.value))} className="border border-neutral-400 rounded-lg px-3 py-2 font-mono">{lessons.map((l) => <option key={l.number} value={l.number}>{l.number}</option>)}</select>
      </div>
      <label className="border border-neutral-300 rounded-lg bg-white p-3 mt-3 flex items-start gap-3 cursor-pointer"><input type="checkbox" checked={quick} onChange={(e) => setQuick(e.target.checked)} className="mt-1 w-5 h-5" /><span><b>Quick-fire drill</b><span className="block text-xs text-neutral-600">Very short questions, short answers, again and again. This trains you to answer straight in Chinese without going through English first.</span></span></label>
      <button onClick={chatPractice} className="mt-3 w-full bg-[#111] text-white rounded-lg p-3 text-left"><b className="text-[17px]">Chat practice — long conversation</b><span className="block text-xs opacity-90">Chinese written in English letters (pinyin), the English translation under every line, and it keeps going until you say zàijiàn. Uses the words of lessons 1 to {upTo}.</span></button>
      <div className="border border-neutral-300 rounded-lg bg-white p-3 mt-3 grid gap-2">
        <div className="font-mono text-[11px] tracking-[0.14em] uppercase text-neutral-600 font-semibold">How the conversation looks</div>
        <label className="flex items-start gap-3 cursor-pointer"><input type="checkbox" checked={pinyinOnly} onChange={(e) => setOpt('pinyin', e.target.checked, setPinyinOnly)} className="mt-1 w-5 h-5" /><span><b>Pinyin only</b><span className="block text-xs text-neutral-600">Chinese in English letters, no characters</span></span></label>
        <label className="flex items-start gap-3 cursor-pointer"><input type="checkbox" checked={showEn} onChange={(e) => setOpt('english', e.target.checked, setShowEn)} className="mt-1 w-5 h-5" /><span><b>Always show the English</b><span className="block text-xs text-neutral-600">The translation under every line, without tapping</span></span></label>
        <label className="flex items-start gap-3 cursor-pointer"><input type="checkbox" checked={voice} onChange={(e) => setVoiceMode(e.target.checked)} className="mt-1 w-5 h-5" /><span><b>Voice conversation</b><span className="block text-xs text-neutral-600">The partner speaks slowly, then the microphone opens by itself for your answer. A corrected sentence is spoken first, so you hear how it should sound</span></span></label>
        <label className="flex items-start gap-3 cursor-pointer"><input type="checkbox" checked={suggest} onChange={(e) => setOpt('suggest', e.target.checked, setSuggest)} className="mt-1 w-5 h-5" /><span><b>Suggested answers</b><span className="block text-xs text-neutral-600">Three answers to tap. Switch off to make your own sentence (the bulb still gives help)</span></span></label>
        <label className="flex items-start gap-3 cursor-pointer"><input type="checkbox" checked={long} onChange={(e) => setOpt('long', e.target.checked, setLong)} className="mt-1 w-5 h-5" /><span><b>Long conversation</b><span className="block text-xs text-neutral-600">It does not stop after a few lines; say zàijiàn to finish and get your score</span></span></label>
      </div>
      <button onClick={surprise} className="mt-3 w-full bg-[#e8552a] text-white font-bold rounded-lg py-3.5">Random conversation — surprise me</button>
      <p className="text-xs text-neutral-600 mt-1">Every conversation is different: the supplier's mood, his opening line, his stock and his questions change each time. Or pick a scene:</p>
      <div className="grid gap-2 mt-3">
        {SCENES.map((sc) => { const open = upTo >= sc.from; return (
          <button key={sc.id} disabled={!open} onClick={() => begin(sc)} className={`text-left border rounded-lg p-3 bg-white ${open ? 'border-[#111]' : 'border-neutral-200 opacity-50'}`}>
            <b>{sc.name}</b><span className="block text-xs text-neutral-600">{open ? sc.scene : `Opens with the words of lesson ${sc.from}`}</span>
          </button>); })}
      </div>
      {!SR && <p className="text-sm text-red-700 mt-3">This browser cannot listen to your voice — you can still type in pinyin. For speaking use Chrome on Android or Safari on iPhone.</p>}
    </>
  );

  return (
    <div className="pb-[26rem]">
      <div className="flex items-center justify-between text-sm mb-2"><button onClick={() => { window.speechSynthesis?.cancel(); setScene(null); }} className="flex items-center gap-1"><ArrowLeft className="w-4 h-4" /> Scenes</button><span className="font-mono text-xs">{scene.name} · lessons 1–{upTo}</span><button onClick={flipVoice} className="text-xs border border-[#111] rounded-full px-2.5 py-1 bg-white">Voice: <b>{slow ? 'slow' : 'normal'}</b></button></div>
      <div className="flex flex-wrap gap-2 mb-2"><button onClick={() => setVoiceMode(!voice)} className={`text-xs border border-[#111] rounded-full px-2.5 py-1 ${voice ? 'bg-[#e8552a] text-white border-[#e8552a]' : 'bg-white'}`}>Voice conversation: <b>{voice ? 'on' : 'off'}</b></button><button onClick={() => setOpt('suggest', !suggest, setSuggest)} className={`text-xs border border-[#111] rounded-full px-2.5 py-1 ${suggest ? 'bg-white' : 'bg-[#111] text-white'}`}>Suggested answers: <b>{suggest ? 'on' : 'off'}</b></button>{!done && mine.length > 0 && <button onClick={() => { window.speechSynthesis?.cancel(); setDone(true); }} className="text-xs border border-[#111] rounded-full px-2.5 py-1 bg-white">End and see my score</button>}</div>
      <div className="grid gap-2">
        {msgs.map((m, k) => m.who === 'ai' ? (
          <div key={k} className="max-w-[88%] bg-white border border-neutral-300 rounded-lg rounded-tl-none p-3">
            <div className="flex items-start gap-2"><div className="flex-1">{pinyinOnly ? <div className="font-mono text-xl font-semibold leading-snug">{m.line.pinyin}</div> : <><div className="text-2xl">{m.line.chinese}</div><div className="font-mono text-[15px]">{m.line.pinyin}</div></>}
              {m.show || showEn ? <div className="text-sm text-neutral-600">{m.line.english}</div> : <button onClick={() => setMsgs(msgs.map((x, j) => (j === k ? { ...x, show: true } : x)))} className="text-xs underline text-neutral-600 flex items-center gap-1 mt-0.5"><Eye className="w-3 h-3" /> show English</button>}</div><div className="flex flex-col items-center gap-1"><Spk text={m.line.chinese} /><button onClick={() => speak(m.line.chinese, undefined, 0.5)} className="text-[11px] underline text-neutral-600">slow</button></div></div>
          </div>
        ) : (
          <div key={k} className="max-w-[88%] justify-self-end">
            <div className="bg-[#111] text-white rounded-lg rounded-tr-none p-3 text-lg">{pinyinOnly ? <span className="font-mono">{m.shown || m.fb?.heard || m.text}</span> : <>{m.text}{m.fb?.heard && <div className="font-mono text-sm opacity-80">{m.fb.heard}</div>}</>}{m.fb?.english && <div className="text-sm opacity-80">“{m.fb.english}”</div>}{timerOn && m.secs !== undefined && m.secs < 120 && <div className={`text-[11px] font-mono mt-0.5 ${m.secs <= 3 ? 'text-green-400' : m.secs <= 6 ? 'text-amber-300' : 'text-red-300'}`}>answered in {m.secs} s</div>}</div>
            {m.fb && <div className={`mt-1 rounded-lg p-2 text-sm border ${m.fb.ok ? 'bg-green-50 border-green-600' : 'bg-amber-50 border-amber-500'}`}>
              <b className={m.fb.ok ? 'text-green-700' : 'text-amber-700'}>{m.fb.ok ? 'Good' : 'Say it this way'}</b>{m.fb.note ? ' — ' + m.fb.note : ''}
              {m.fb.better && <div className="flex items-center gap-2 mt-1 text-[#111]"><div className="flex-1">{!pinyinOnly && <div className="text-xl">{m.fb.better.chinese}</div>}<div className={`font-mono ${pinyinOnly ? 'text-lg font-semibold' : ''}`}>{m.fb.better.pinyin}</div><div className="text-xs text-neutral-600">{m.fb.better.english}</div></div><Spk text={m.fb.better.chinese} /></div>}
            </div>}
          </div>
        ))}
        {busy && <div className="text-sm text-neutral-600">The partner is thinking…</div>}
        {err && <div className="text-sm text-red-700 border border-red-600 bg-red-50 rounded-lg p-2">{err} <button onClick={() => call(scene, msgs)} className="underline font-semibold">Try again</button></div>}
        {micErr && <div className="text-sm text-amber-800 border border-amber-500 bg-amber-50 rounded-lg p-2">{micErr}</div>}
        {done && (() => { const judged = mine.filter((m) => m.fb); const pct = judged.length ? Math.round((good / judged.length) * 100) : 0; const fixes = mine.filter((m) => m.fb && !m.fb.ok); const own = mine.length - tapped; return (
          <div className="border-2 border-[#111] rounded-lg bg-white p-3">
            <div className="text-center"><b>Conversation finished</b>
              {judged.length > 0 ? <><div className={`text-5xl font-bold mt-1 ${pct >= 80 ? 'text-green-600' : 'text-[#e8552a]'}`}>{pct}%</div><div className="text-sm text-neutral-600">{good} of {judged.length} lines right first time</div></> : <div className="text-sm text-neutral-600 mt-1">No lines to mark yet.</div>}
              <div className="text-sm text-neutral-600 mt-1">{mine.length} lines in all · {own > 0 ? `${own} made by you` : 'none made by you'}{tapped > 0 ? ` · ${tapped} tapped from the suggestions` : ''}</div>
              {judged.length > 0 && <div className="font-semibold mt-1">{tapped > 0 && own === 0 ? 'Next time switch the suggested answers off and make your own lines.' : pct >= 90 ? 'Excellent — raise the lesson level or try another scene.' : pct >= 70 ? 'Good. Look at the corrections below and go again.' : 'Read each correction aloud, then repeat the conversation.'}</div>}
            </div>
            {fixes.length > 0 && <div className="mt-3 border border-neutral-300 rounded-lg"><div className="p-2 font-mono text-[11px] tracking-[0.14em] uppercase font-semibold text-neutral-600">To fix ({fixes.length})</div>{fixes.map((m, k) => <div key={k} className="px-3 py-2 border-t text-sm"><div className="font-mono text-red-700 line-through">{m.fb?.heard || m.shown || m.text}</div>{m.fb?.better && <div className="flex items-center gap-2"><div className="flex-1"><div className="font-mono font-semibold text-green-700">{m.fb.better.pinyin}</div><div className="text-xs text-neutral-600">{m.fb.better.english}</div></div><Spk text={m.fb.better.chinese} /></div>}{m.fb?.note && <div className="text-xs text-neutral-700 mt-0.5">{m.fb.note}</div>}</div>)}</div>}
            <div className="text-center mt-3"><button onClick={() => begin(scene)} className="bg-[#e8552a] text-white font-bold rounded-lg px-4 py-2 inline-flex items-center gap-2"><RotateCcw className="w-4 h-4" /> Same scene, new conversation</button><button onClick={surprise} className="mt-2 ml-2 border border-[#111] font-bold rounded-lg px-4 py-2">Random scene</button></div>
          </div>); })()}
        <div ref={endRef} />
      </div>

      <div className="fixed left-0 right-0 bottom-0 bg-[#f4f3f1] border-t border-neutral-300 p-3 pb-[4.25rem] lg:pb-3">
        <div className="max-w-3xl mx-auto">
          {showHint && hint && <div className="flex items-center gap-2 bg-white border border-neutral-300 rounded-lg p-2 mb-2"><div className="flex-1"><div className="text-xs text-neutral-600">{hintStep < 2 ? 'Start with…' : 'You could say'}</div><div className="font-mono">{hintStep < 2 ? hint.pinyin.split(/\s+/)[0] + ' …' : hint.pinyin}</div>{hintStep >= 2 && <div className="text-xs text-neutral-600">{hint.english}</div>}{hintStep < 2 && <button onClick={() => setHintStep(2)} className="text-xs underline text-[#e8552a] font-semibold">Show the whole line</button>}</div>{hintStep >= 2 && <Spk text={hint.chinese} />}</div>}
          {timerOn && waiting > 0 && <div className="h-1.5 bg-white rounded mb-2 overflow-hidden"><div className={`h-full ${waiting <= 3 ? 'bg-green-600' : waiting <= 6 ? 'bg-amber-500' : 'bg-red-600'}`} style={{ width: `${Math.min(100, (waiting / 8) * 100)}%` }} /></div>}
          {suggest && !busy && !done && !pending && !hearing && opts.length > 0 && <div className="mb-2"><div className="text-xs text-neutral-600 mb-1">Tap an answer to send it — or speak / type your own</div><div className="grid gap-1.5">{opts.map((o, k) => <button key={k} onClick={() => { setTapped((x) => x + 1); speak(o.chinese); say(o.chinese, o.pinyin); }} className="text-left bg-white border border-[#111] rounded-lg px-3 py-2 touch-manipulation"><span className="font-mono text-[16px] font-semibold">{o.pinyin}</span>{!pinyinOnly && <span className="text-neutral-500"> · {o.chinese}</span>}<span className="block text-sm text-neutral-600">{o.english}</span></button>)}</div></div>}
          {pending && <div className="bg-white border-2 border-[#111] rounded-lg p-2 mb-2"><div className="text-xs text-neutral-600">The phone heard — is this what you said?</div><div className="font-mono text-lg">{toPinyin(pending)}</div><div className="text-sm text-neutral-600">{pending}</div><div className="grid grid-cols-2 gap-2 mt-2"><button onClick={dropPending} className="border border-[#111] rounded-lg py-2 font-semibold">No — say again</button><button onClick={() => sendPending(pending)} className="bg-[#e8552a] text-white rounded-lg py-2 font-bold">Yes — send</button></div></div>}
          <div className="flex items-center gap-2">
            <button onClick={() => { setShowHint(!showHint); if (!showHint) setHintStep(1); }} disabled={!hint} className="w-11 h-11 rounded-full border border-[#111] bg-white flex items-center justify-center disabled:opacity-40" aria-label="Hint"><Lightbulb className="w-5 h-5" /></button>
            <input value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') say(text); }} placeholder="or type pinyin…" autoCapitalize="off" autoCorrect="off" spellCheck={false} className="flex-1 min-w-0 border border-neutral-400 rounded-lg px-3 py-2.5 font-mono bg-white" />
            {text.trim() ? <button onClick={() => say(text)} disabled={busy} className="w-11 h-11 rounded-full bg-[#111] text-white flex items-center justify-center" aria-label="Send"><Send className="w-5 h-5" /></button>
              : <button onClick={listen} disabled={!SR || busy} className={`w-14 h-14 rounded-full text-white flex items-center justify-center disabled:opacity-40 touch-manipulation ${hearing ? (micOn ? 'bg-red-600 animate-pulse' : 'bg-neutral-500') : 'bg-[#e8552a]'}`} aria-label="Speak"><Mic className="w-6 h-6" /></button>}
          </div>
          <div className="text-[11px] text-neutral-600 mt-1 text-center">{hearing ? (live ? `Hearing: ${toPinyin(live) || live} · tap the button when you finish` : micOn ? 'Listening… speak now · tap again when you finish' : 'Opening the microphone… wait for “Listening”') : busy ? 'Sending your line to the partner…' : 'Take your time. Tap the microphone when you are ready · bulb = help'}</div>
        </div>
      </div>
    </div>
  );
}
