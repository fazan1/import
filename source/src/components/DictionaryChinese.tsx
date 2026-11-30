import { useMemo, useState } from 'react';
import { ArrowLeft, Plus, Search, Star, Trash2, Volume2 } from 'lucide-react';
import { EXTRA_WORDS } from '../lib/chineseExtra';

/* Learn Chinese -> Dictionary (owner: "make a dictionary so I can see the words and memorise").
   Three sources: the words of his 16 lessons (straight from the lesson file), extra useful words that are not in the lessons
   (lib/chineseExtra.ts, marked "extra"), and words he adds himself. Search in English, pinyin (tone marks not needed) or
   characters; star the ones to learn; cover a column to test himself. Stars and his own words stay on this device. */

interface W { pinyin: string; chinese?: string; meaning: string }
export interface DictLesson { number: number; title: string; words: W[]; extraWords?: W[] }
type Row = { id: string; p: string; c: string; e: string; src: 'lesson' | 'extra' | 'mine'; tag: string; n: number };

const norm = (t: string) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9一-鿿 ]/g, '');
const load = <T,>(k: string, d: T): T => { try { return JSON.parse(localStorage.getItem(k) || '') as T; } catch { return d; } };
const save = (k: string, v: unknown) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* ignore */ } };
function speak(t: string) { try { const y = window.speechSynthesis; if (!y || !t) return; y.cancel(); const u = new SpeechSynthesisUtterance(t); u.lang = 'zh-CN'; u.rate = 0.8; const v = y.getVoices().find((x) => /^zh/i.test(x.lang)); if (v) u.voice = v; y.speak(u); } catch { /* ignore */ } }
const SKEY = 'learn-chinese-dict-stars-v1', MKEY = 'learn-chinese-mywords-v1';

export default function DictionaryChinese({ lessons, done, onBack }: { lessons: DictLesson[]; done: number[]; onBack: () => void }) {
  const [q, setQ] = useState('');
  const [src, setSrc] = useState<'all' | 'lesson' | 'done' | 'extra' | 'parts' | 'mine' | 'star'>('all');
  const [sort, setSort] = useState<'lesson' | 'en' | 'py'>('lesson');
  const [cover, setCover] = useState<'none' | 'en' | 'zh'>('none');
  const [seen, setSeen] = useState<Record<string, boolean>>({});
  const [stars, setStars] = useState<string[]>(() => load(SKEY, []));
  const [mine, setMine] = useState<{ p: string; c: string; e: string }[]>(() => load(MKEY, []));
  const [form, setForm] = useState<{ e: string; p: string; c: string } | null>(null);
  const [show, setShow] = useState(60);

  const all: Row[] = useMemo(() => [
    ...lessons.flatMap((l) => [...l.words, ...(l.extraWords || [])].map((w) => ({ id: `L${l.number}|${w.pinyin}`, p: w.pinyin, c: w.chinese || '', e: w.meaning, src: 'lesson' as const, tag: `Lesson ${l.number}`, n: l.number }))),
    ...EXTRA_WORDS.map((w) => ({ id: `X|${w.p}|${w.c}`, p: w.p, c: w.c, e: w.e, src: 'extra' as const, tag: w.g, n: 100 })),
    ...mine.map((w, i) => ({ id: `M|${i}|${w.p}`, p: w.p, c: w.c, e: w.e, src: 'mine' as const, tag: 'My word', n: 200 })),
  ], [lessons, mine]);

  const rows = useMemo(() => {
    const k = norm(q.trim());
    let r = all.filter((w) => src === 'all' || (src === 'star' ? stars.includes(w.id) : src === 'done' ? w.src === 'lesson' && done.includes(w.n) : src === 'parts' ? w.tag === 'Factory spare parts' : w.src === src));
    if (k) r = r.filter((w) => norm(w.e).includes(k) || norm(w.p).replace(/ /g, '').includes(k.replace(/ /g, '')) || w.c.includes(q.trim()));
    if (sort === 'en') r = [...r].sort((a, b) => a.e.toLowerCase().localeCompare(b.e.toLowerCase()));
    if (sort === 'py') r = [...r].sort((a, b) => norm(a.p).localeCompare(norm(b.p)));
    return r;
  }, [all, q, src, sort, stars, done]);

  const star = (id: string) => { const nx = stars.includes(id) ? stars.filter((x) => x !== id) : [...stars, id]; setStars(nx); save(SKEY, nx); };
  const add = () => { if (!form) return; const e = form.e.trim(), p = form.p.trim(); if (!e || !p) { alert('Type the English and the pinyin.'); return; } const nx = [...mine, { e, p, c: form.c.trim() }]; setMine(nx); save(MKEY, nx); setForm(null); setSrc('mine'); };
  const remove = (id: string) => { const i = Number(id.split('|')[1]); if (!confirm('Remove this word from your own list?')) return; const nx = mine.filter((_, k) => k !== i); setMine(nx); save(MKEY, nx); };
  const count = (s: typeof src) => all.filter((w) => (s === 'all' ? true : s === 'star' ? stars.includes(w.id) : s === 'done' ? w.src === 'lesson' && done.includes(w.n) : s === 'parts' ? w.tag === 'Factory spare parts' : w.src === s)).length;
  const Chip = ({ v, label }: { v: typeof src; label: string }) => <button onClick={() => { setSrc(v); setShow(60); }} className={`px-3 py-1.5 rounded-full border text-sm whitespace-nowrap ${src === v ? 'bg-[#111] text-white border-[#111]' : 'bg-white border-neutral-400'}`}>{label} <span className="font-mono text-xs opacity-70">{count(v)}</span></button>;

  return (
    <>
      <button onClick={onBack} className="flex items-center gap-1 text-sm mb-3"><ArrowLeft className="w-4 h-4" /> All lessons</button>
      <div className="flex items-start justify-between gap-2"><div><h1 className="text-2xl font-bold">Dictionary</h1><p className="text-neutral-600 text-sm">Every word of your lessons, extra useful words, and your own. Search in English, pinyin or characters.</p></div>
        <button onClick={() => setForm({ e: '', p: '', c: '' })} className="shrink-0 bg-[#e8552a] text-white rounded-lg px-3 py-2 text-sm font-semibold flex items-center gap-1"><Plus className="w-4 h-4" /> My word</button></div>

      {form && <div className="border-2 border-[#111] rounded-lg bg-white p-3 mt-3">
        <b>Add your own word</b>
        <div className="grid sm:grid-cols-3 gap-2 mt-2">
          <input value={form.e} onChange={(e) => setForm({ ...form, e: e.target.value })} placeholder="English, e.g. machine" className="border border-neutral-400 rounded-lg px-3 py-2" />
          <input value={form.p} onChange={(e) => setForm({ ...form, p: e.target.value })} placeholder="pinyin, e.g. jīqì" autoCapitalize="off" className="border border-neutral-400 rounded-lg px-3 py-2 font-mono" />
          <input value={form.c} onChange={(e) => setForm({ ...form, c: e.target.value })} placeholder="characters (optional), e.g. 机器" className="border border-neutral-400 rounded-lg px-3 py-2" />
        </div>
        <div className="text-xs text-neutral-600 mt-1">The speaker button needs the characters. Without them the word is kept, but silent.</div>
        <div className="flex gap-2 mt-2"><button onClick={add} className="bg-[#111] text-white rounded-lg px-4 py-2 text-sm font-semibold">Save</button><button onClick={() => setForm(null)} className="border border-neutral-400 rounded-lg px-4 py-2 text-sm">Cancel</button></div>
      </div>}

      <div className="relative mt-3"><Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-neutral-500" /><input value={q} onChange={(e) => { setQ(e.target.value); setShow(60); }} placeholder="Search: money, qian, 钱…" autoCapitalize="off" autoCorrect="off" spellCheck={false} className="w-full border border-neutral-400 rounded-lg pl-9 pr-3 py-2.5 bg-white" /></div>
      <div className="flex gap-2 mt-2 overflow-x-auto pb-1"><Chip v="all" label="All" /><Chip v="done" label="Lessons I have done" /><Chip v="lesson" label="All 16 lessons" /><Chip v="parts" label="Factory spare parts" /><Chip v="extra" label="Extra words" /><Chip v="mine" label="My words" /><Chip v="star" label="★ To learn" /></div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 mt-2 text-sm">
        <label className="flex items-center gap-1">Order <select value={sort} onChange={(e) => setSort(e.target.value as typeof sort)} className="border border-neutral-400 rounded px-2 py-1 bg-white"><option value="lesson">by lesson</option><option value="en">English A–Z</option><option value="py">pinyin A–Z</option></select></label>
        <label className="flex items-center gap-1">Test myself <select value={cover} onChange={(e) => { setCover(e.target.value as typeof cover); setSeen({}); }} className="border border-neutral-400 rounded px-2 py-1 bg-white"><option value="none">show everything</option><option value="en">hide the English</option><option value="zh">hide the Chinese</option></select></label>
      </div>

      <div className="mt-3 border border-neutral-300 rounded-lg bg-white divide-y">
        {rows.slice(0, show).map((w) => { const open = cover === 'none' || seen[w.id]; return (
          <div key={w.id} className="flex items-center gap-2 p-2.5">
            <button onClick={() => star(w.id)} aria-label="To learn" className="shrink-0 p-1"><Star className={`w-5 h-5 ${stars.includes(w.id) ? 'fill-[#e8552a] text-[#e8552a]' : 'text-neutral-400'}`} /></button>
            <button onClick={() => { if (cover !== 'none') setSeen({ ...seen, [w.id]: !seen[w.id] }); }} className="flex-1 min-w-0 text-left">
              {cover === 'zh' && !open ? <div className="font-mono text-neutral-400">tap to see the Chinese</div> : <div><span className="font-mono text-[16px] font-semibold">{w.p}</span>{w.c && <span className="text-lg ml-2">{w.c}</span>}</div>}
              {cover === 'en' && !open ? <div className="text-sm text-neutral-400">tap to see the meaning</div> : <div className="text-sm text-neutral-700">{w.e}</div>}
              <div className={`text-[11px] font-mono mt-0.5 ${w.src === 'lesson' ? 'text-neutral-500' : 'text-[#e8552a]'}`}>{w.tag}{w.src === 'extra' ? ' · extra, not in your lessons' : ''}</div>
            </button>
            {w.src === 'mine' && <button onClick={() => remove(w.id)} aria-label="Remove" className="shrink-0 p-1 text-neutral-400"><Trash2 className="w-4 h-4" /></button>}
            {w.c && <button onClick={() => speak(w.c)} aria-label="Listen" className="shrink-0 w-9 h-9 rounded-full border border-[#111] flex items-center justify-center"><Volume2 className="w-4 h-4" /></button>}
          </div>); })}
        {!rows.length && <div className="p-4 text-center text-neutral-500 text-sm">{q ? 'No word found. You can add it with "My word".' : 'Nothing here yet.'}</div>}
      </div>
      {rows.length > show && <button onClick={() => setShow(show + 100)} className="mt-3 w-full border border-[#111] rounded-lg py-2.5 font-semibold">Show more ({rows.length - show} left)</button>}
      <div className="text-xs text-neutral-500 mt-2">{rows.length} words shown. Stars and your own words are kept on this phone.</div>
    </>
  );
}
