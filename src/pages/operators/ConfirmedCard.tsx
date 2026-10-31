// Operadores → quadro Confirmados do operador e relatório.
import { useState } from 'react';
import { Copy, Plus, Trash2, FileText, Undo2, BadgeCheck } from 'lucide-react';
import { useStore } from '@/state/store';
import { operatorTracker } from '@/operators/tracker';
import { extractAddresses } from '@/operators/detectors';
import { fmtUsd, shortAddr } from '@/domain/num';
import { copyText, gmgnUrl } from '@/lib/links';
import { toast } from '@/ui/primitives';
import { openChart, Card } from './OperatorCard';
import { dropKey } from '@/lib/records';

export function Confirmed() {
  const confirmed = useStore((s) => s.operator.confirmed);
  const discarded = useStore((s) => s.operator.discarded);
  const market = useStore((s) => s.tokens);
  const [text, setText] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [report, setReport] = useState<string | null>(null);
  const [showDiscarded, setShowDiscarded] = useState(false);
  const list = Object.entries(confirmed).sort((a, b) => b[1].at - a[1].at);
  const add = () => {
    const mints = extractAddresses(text);
    if (!mints.length) return toast('Cole o CA ou o link do token');
    mints.forEach((m) => operatorTracker.confirm(m, note.trim()));
    toast(`${mints.length} token(s) salvo(s) nos confirmados`);
    setText('');
    setNote('');
  };
  const setNoteOf = (mint: string, v: string) => {
    const op = useStore.getState().operator;
    useStore.setState({ operator: { ...op, confirmed: { ...op.confirmed, [mint]: { ...op.confirmed[mint], note: v } } } });
  };
  const remove = (mint: string) => {
    const op = useStore.getState().operator;
    const c = { ...op.confirmed };
    dropKey(c, mint);
    useStore.setState({ operator: { ...op, confirmed: c } });
  };
  const gen = async () => {
    setBusy('0/' + list.length);
    const r = await operatorTracker.report((d, t) => setBusy(`${d}/${t}`));
    setReport(r);
    setBusy(null);
    void copyText(r).then((ok) => ok && toast('Relatório copiado — cole no chat'));
  };
  return (
    <Card
      title={`Confirmados do operador (${list.length})`}
      icon={BadgeCheck}
      right={
        <button className="btn h-7" disabled={!list.length || !!busy} onClick={gen}>
          <FileText size={12} /> {busy ? `Gerando ${busy}…` : 'Gerar relatório'}
        </button>
      }
    >
      <div className="space-y-2 border-b border-line p-3">
        <div className="flex flex-wrap gap-1.5">
          <input className="input num h-8 min-w-[200px] flex-[2]" placeholder="CA ou link do token (vários separados por espaço)" value={text} onChange={(e) => setText(e.target.value)} />
          <input className="input h-8 min-w-[120px] flex-1" placeholder="Nota (opcional)" value={note} onChange={(e) => setNote(e.target.value)} />
          <button className="btn h-8 border-up/50 bg-up/10 text-up" onClick={add}>
            <Plus size={13} /> Salvar
          </button>
        </div>
        <p className="text-[10.5px] text-dim">Aqui ficam só os tokens que você confirmou que são dele. O relatório junta os dados públicos (DexScreener) e o que o bot observou, pronto para colar no chat.</p>
      </div>
      <div className="max-h-72 overflow-y-auto">
        {!list.length && <div className="p-4 text-center text-[11px] text-dim">Nenhum token confirmado. Use "É ele" nos sinais ou cole o CA acima.</div>}
        {list.map(([mint, c]) => (
          <div key={mint} className="flex flex-wrap items-center gap-2 border-b border-line px-3 py-1.5 text-[11px]">
            <button className="font-bold hover:underline" onClick={() => openChart(mint)}>
              {market[mint]?.meta.symbol ?? c.symbol ?? shortAddr(mint)}
            </button>
            <span className="num text-dim">{shortAddr(mint, 5)}</span>
            <span className="num text-muted">MCAP {fmtUsd(market[mint]?.lastObservation?.marketCapUsd)}</span>
            <input className="min-w-[100px] flex-1 bg-transparent text-[11px] text-fg/80 outline-none" placeholder="nota…" value={c.note} onChange={(e) => setNoteOf(mint, e.target.value)} />
            <a className="text-dim hover:text-fg" href={gmgnUrl(mint)} target="_blank" rel="noreferrer">
              GMGN
            </a>
            <button className="btn-ghost hover:text-down" title="Tirar dos confirmados" onClick={() => remove(mint)}>
              <Trash2 size={12} />
            </button>
          </div>
        ))}
      </div>
      {report && (
        <div className="space-y-1.5 border-t border-line p-3">
          <div className="flex gap-2">
            <button className="btn h-7" onClick={() => void copyText(report).then(() => toast('Copiado'))}>
              <Copy size={12} /> Copiar
            </button>
            <button
              className="btn h-7"
              onClick={() => {
                const a = document.createElement('a');
                a.href = URL.createObjectURL(new Blob([report], { type: 'text/markdown' }));
                a.download = `relatorio-operador-${new Date().toISOString().slice(0, 10)}.md`;
                a.click();
              }}
            >
              <FileText size={12} /> Baixar .md
            </button>
          </div>
          <textarea readOnly className="input num h-40 py-2 text-[10.5px]" value={report} />
        </div>
      )}
      <div className="border-t border-line px-3 py-1.5">
        <button className="text-[11px] text-muted hover:text-fg" onClick={() => setShowDiscarded(!showDiscarded)}>
          Descartados ("não é ele"): {Object.keys(discarded).length} {showDiscarded ? '▲' : '▼'}
        </button>
        {showDiscarded && (
          <div className="mt-1 max-h-40 overflow-y-auto">
            {Object.entries(discarded).map(([mint, at]) => (
              <div key={mint} className="num flex items-center gap-2 py-0.5 text-[10.5px] text-dim">
                <span>{market[mint]?.meta.symbol ?? shortAddr(mint, 5)}</span>
                <span>{new Date(at).toLocaleString('pt-BR')}</span>
                <button className="ml-auto flex items-center gap-1 hover:text-fg" onClick={() => operatorTracker.undiscard(mint)}>
                  <Undo2 size={11} /> desfazer
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </Card>
  );
}

// ---------- descobrir fazenda ----------
