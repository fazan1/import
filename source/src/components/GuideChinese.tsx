import { useState } from 'react';
import { ChevronDown, ChevronRight, Volume2 } from 'lucide-react';
import { GUIDES } from '../lib/chineseGuides';

/* The big written lesson on top of each lesson page (see lib/chineseGuides.ts). Sections open and close; every Chinese
   line can be heard; "Try it yourself" hides the answers until tapped. */

function speak(text: string) {
  try { const y = window.speechSynthesis; if (!y) return; y.cancel(); const u = new SpeechSynthesisUtterance(text.replace(/[→\/—]/g, '，')); u.lang = 'zh-CN'; u.rate = 0.8; const v = y.getVoices().find((x) => /^zh/i.test(x.lang)); if (v) u.voice = v; y.speak(u); } catch { /* ignore */ }
}
const Spk = ({ t }: { t: string }) => <button onClick={() => speak(t)} aria-label="Listen" className="shrink-0 w-9 h-9 rounded-full border border-[#111] flex items-center justify-center"><Volume2 className="w-4 h-4" /></button>;

export const hasGuide = (n: number) => GUIDES.some((g) => g.n === n);

export default function GuideChinese({ n }: { n: number }) {
  const g = GUIDES.find((x) => x.n === n);
  const [open, setOpen] = useState<Record<string, boolean>>({ s0: true });
  const [shown, setShown] = useState<Record<number, boolean>>({});
  if (!g) return null;
  const flip = (k: string) => setOpen((o) => ({ ...o, [k]: !o[k] }));
  const all = (v: boolean) => { const o: Record<string, boolean> = {}; g.secs.forEach((_, i) => { o['s' + i] = v; }); o.m = v; o.t = v; setOpen(o); };
  const Head = ({ k, title, count }: { k: string; title: string; count?: string }) => (
    <button onClick={() => flip(k)} className="w-full flex items-center gap-2 text-left px-3 py-3">
      {open[k] ? <ChevronDown className="w-4 h-4 shrink-0" /> : <ChevronRight className="w-4 h-4 shrink-0" />}<span className="font-semibold flex-1">{title}</span>{count && <span className="text-xs font-mono text-neutral-500">{count}</span>}
    </button>
  );
  return (
    <div className="border-2 border-[#111] rounded-lg bg-white">
      <div className="p-3 border-b border-neutral-200">
        <div className="flex items-start justify-between gap-2"><div><b className="text-[17px]">The full lesson — explained step by step</b><div className="text-xs text-neutral-600">Read this first, then the words and examples below, then take the quiz.</div></div><button onClick={() => all(!Object.values(open).some(Boolean))} className="text-xs underline shrink-0 mt-1">{Object.values(open).some(Boolean) ? 'close all' : 'open all'}</button></div>
        <div className="mt-2 text-sm"><span className="font-mono text-[11px] tracking-[0.14em] uppercase text-neutral-600 font-semibold">After this lesson you can</span><ul className="list-disc pl-5 mt-1 space-y-0.5">{g.goal.map((x, i) => <li key={i}>{x}</li>)}</ul></div>
      </div>
      <div className="divide-y divide-neutral-200">
        {g.secs.map((s, i) => (
          <div key={i}>
            <Head k={'s' + i} title={`${i + 1}. ${s.title}`} />
            {open['s' + i] && <div className="px-3 pb-3">
              {s.text?.map((t, k) => <p key={k} className="text-[15px] mb-1.5">{t}</p>)}
              {s.rows && <div className="overflow-x-auto mt-2"><table className="w-full text-sm border-collapse">
                {s.head && <thead><tr className="bg-[#111] text-white">{s.head.map((h, k) => <th key={k} className="text-left p-2 font-semibold whitespace-nowrap">{h}</th>)}</tr></thead>}
                <tbody>{s.rows.map((r, k) => <tr key={k} className="border-b border-neutral-200">{r.map((c, j) => <td key={j} className={`p-2 align-top ${/[āáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜ]/.test(c) && c.length < 28 ? 'font-mono' : ''}`}>{c}</td>)}</tr>)}</tbody>
              </table></div>}
              {s.ex && <div className="mt-2 border border-neutral-200 rounded-lg divide-y divide-neutral-200">{s.ex.map((e, k) => <div key={k} className="flex items-center gap-3 p-2.5"><div className="flex-1 min-w-0"><div className="font-mono text-[16px] font-semibold">{e.p}</div><div className="text-lg leading-tight">{e.c}</div><div className="text-sm text-neutral-700">{e.e}</div>{e.note && <div className="text-xs text-[#e8552a] mt-0.5">{e.note}</div>}</div><Spk t={e.c} /></div>)}</div>}
              {s.tip && <div className="mt-2 text-sm bg-[#f4f3f1] border-l-4 border-[#e8552a] rounded-r-lg p-2.5">{s.tip}</div>}
            </div>}
          </div>
        ))}
        <div>
          <Head k="m" title="Watch out — the usual mistakes" count={String(g.mistakes.length)} />
          {open.m && <div className="px-3 pb-3 grid gap-2">{g.mistakes.map((m, i) => <div key={i} className="border border-neutral-200 rounded-lg p-2.5 text-sm"><div className="font-mono text-red-700 line-through">{m.wrong}</div><div className="font-mono font-semibold text-green-700">{m.right}</div><div className="text-neutral-700 mt-0.5">{m.why}</div></div>)}</div>}
        </div>
        <div>
          <Head k="t" title="Try it yourself" count={String(g.tryIt.length)} />
          {open.t && <div className="px-3 pb-3 grid gap-2">
            <div className="text-xs text-neutral-600">Say or write the Chinese first, then tap to check.</div>
            {g.tryIt.map((t, i) => <div key={i} className="border border-neutral-200 rounded-lg p-2.5">
              <div className="font-semibold">{i + 1}. {t.q}</div>
              {shown[i] ? <div className="flex items-center gap-3 mt-1"><div className="flex-1"><div className="font-mono text-[16px] font-semibold text-green-700">{t.p}</div><div className="text-lg leading-tight">{t.c}</div>{t.why && <div className="text-xs text-neutral-600 mt-0.5">{t.why}</div>}</div><Spk t={t.c} /></div>
                : <button onClick={() => setShown({ ...shown, [i]: true })} className="mt-1 text-sm border border-[#111] rounded-full px-3 py-1 bg-[#f4f3f1]">Show the answer</button>}
            </div>)}
          </div>}
        </div>
      </div>
    </div>
  );
}
