// Operadores → quadro Carteiras (cadastro e papéis).
import { useState } from 'react';
import { Copy, Plus, Trash2, Wallet } from 'lucide-react';
import { useStore } from '@/state/store';
import { operatorTracker } from '@/operators/tracker';
import { extractAddresses } from '@/operators/detectors';
import { MAX_OPERATOR_WALLETS, ROLE_META, type WalletRole } from '@/operators/types';
import { fmtAge, shortAddr } from '@/domain/num';
import { copyText } from '@/lib/links';
import { cn } from '@/lib/cn';
import { Switch, toast, useNow } from '@/ui/primitives';
import { ROLES, roleTone, Card } from './OperatorCard';

export function Wallets() {
  const wallets = useStore((s) => s.operator.wallets);
  const [text, setText] = useState('');
  const [role, setRole] = useState<WalletRole>('fazenda');
  const [label, setLabel] = useState('');
  const [filter, setFilter] = useState<WalletRole | 'all'>('all');
  const now = useNow(10_000);
  const add = () => {
    const addrs = extractAddresses(text);
    if (!addrs.length) return toast('Nenhum endereço encontrado no texto');
    const n = operatorTracker.addWallets(addrs, role, label.trim());
    toast(`${n} carteira(s) adicionada(s)${addrs.length - n ? `, ${addrs.length - n} já estava(m) na lista` : ''}`);
    setText('');
    setLabel('');
  };
  const patch = (address: string, p: Partial<(typeof wallets)[number]>) => {
    const op = useStore.getState().operator;
    useStore.setState({ operator: { ...op, wallets: op.wallets.map((w) => (w.address === address ? { ...w, ...p } : w)) } });
  };
  const remove = (address: string) => {
    const op = useStore.getState().operator;
    useStore.setState({ operator: { ...op, wallets: op.wallets.filter((w) => w.address !== address) } });
  };
  const list = wallets.filter((w) => filter === 'all' || w.role === filter);
  return (
    <Card fixed title={`Carteiras (${wallets.length}/${MAX_OPERATOR_WALLETS})`} icon={Wallet}>
      <div className="space-y-2 border-b border-line p-3">
        <textarea
          className="input num h-auto py-2 text-[11px]"
          rows={3}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Cole endereços ou links do GMGN/Solscan (vários de uma vez)"
        />
        <div className="flex flex-wrap gap-1.5">
          <select className="input h-8 w-32" value={role} onChange={(e) => setRole(e.target.value as WalletRole)}>
            {ROLES.map((r) => (
              <option key={r} value={r}>
                {ROLE_META[r].label}
              </option>
            ))}
          </select>
          <input className="input h-8 min-w-[120px] flex-1" placeholder="Apelido (opcional)" value={label} onChange={(e) => setLabel(e.target.value)} />
          <button className="btn h-8 border-primary/50 bg-primary/15 text-primary" onClick={add}>
            <Plus size={13} /> Adicionar
          </button>
        </div>
        <p className="text-[10.5px] text-dim">{ROLE_META[role].hint}</p>
      </div>
      <div className="flex flex-wrap gap-1 border-b border-line px-3 py-1.5">
        {(['all', ...ROLES] as const).map((r) => (
          <button key={r} className={cn('tab h-6', filter === r && 'tab-active')} onClick={() => setFilter(r)}>
            {r === 'all' ? 'Todas' : ROLE_META[r].label} ({r === 'all' ? wallets.length : wallets.filter((w) => w.role === r).length})
          </button>
        ))}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        {!list.length && <div className="p-4 text-center text-[11px] text-dim">Nenhuma carteira. Adicione a 8c3ss como Marcador para começar.</div>}
        {list.map((w) => (
          <div key={w.address} className={cn('border-b border-line px-3 py-2', !w.active && 'opacity-50')}>
            <div className="flex items-center gap-1.5">
              <select className={cn('chip h-6 cursor-pointer bg-transparent', roleTone[w.role])} value={w.role} onChange={(e) => patch(w.address, { role: e.target.value as WalletRole })}>
                {ROLES.map((r) => (
                  <option key={r} value={r} className="bg-panel text-fg">
                    {ROLE_META[r].label}
                  </option>
                ))}
              </select>
              <input className="min-w-0 flex-1 bg-transparent text-[12px] font-semibold outline-none" value={w.label} placeholder={shortAddr(w.address, 5)} onChange={(e) => patch(w.address, { label: e.target.value })} />
              <Switch checked={w.active} onChange={(v) => patch(w.address, { active: v })} label="Ativa" />
              <button className="btn-ghost hover:text-down" title="Remover" onClick={() => remove(w.address)}>
                <Trash2 size={12} />
              </button>
            </div>
            <div className="num mt-1 flex items-center gap-2 text-[10.5px] text-dim">
              <span>{shortAddr(w.address, 5)}</span>
              <button className="hover:text-fg" title="Copiar" onClick={() => void copyText(w.address).then(() => toast('Endereço copiado'))}>
                <Copy size={11} />
              </button>
              <a className="hover:text-fg" href={`https://gmgn.ai/sol/address/${w.address}`} target="_blank" rel="noreferrer">
                GMGN
              </a>
              <a className="hover:text-fg" href={`https://solscan.io/account/${w.address}`} target="_blank" rel="noreferrer">
                Solscan
              </a>
              <span className="ml-auto">{w.lastActivityAt ? `ativa há ${fmtAge(w.lastActivityAt, now)}` : 'sem atividade ainda'}</span>
            </div>
          </div>
        ))}
      </div>
    </Card>
  );
}

// ---------- sinais ----------
