// Operadores → quadro Ajustes (detectores, sons, RPC, PumpPortal).
import { useEffect, useState } from 'react';
import { Settings2, Play } from 'lucide-react';
import { useStore } from '@/state/store';
import { signalSound } from '@/operators/tracker';
import { SIGNAL_META, type SignalKind } from '@/operators/types';
import { cn } from '@/lib/cn';
import { Switch, toast } from '@/ui/primitives';
import { SourceRow } from '@/ui/Header';
import { allSounds, builtinSounds, playSound, unlockAudio, type SoundOption } from '@/services/sound';
import { toneCls, Card } from './OperatorCard';
import { dropKey } from '@/lib/records';

const KIND_ORDER: SignalKind[] = ['entrada', 'fazenda', 'despejo', 'transferencia', 'migracao_rapida', 'bundle', 'bots_off', 'bots_on'];

/** Som padrão + um som por tipo de sinal (os mesmos sons dos alertas: enviados, globais e embutidos). */

function SignalSounds() {
  const s = useStore((st) => st.operator.settings);
  const [sounds, setSounds] = useState<SoundOption[]>(builtinSounds());
  useEffect(() => {
    void allSounds().then(setSounds);
  }, []);
  const set = (p: Partial<typeof s>) => {
    const op = useStore.getState().operator;
    useStore.setState({ operator: { ...op, settings: { ...op.settings, ...p } } });
  };
  const setKind = (k: SignalKind, v: string) => {
    const ks = { ...(s.kindSounds ?? {}) };
    if (v === '__default') dropKey(ks, k);
    else ks[k] = v === '' ? null : v;
    set({ kindSounds: ks });
  };
  const options = (
    <>
      <option value="">Sem som</option>
      {sounds.map((x) => (
        <option key={x.id} value={x.id}>
          {x.global ? '🌐 ' : x.builtin ? '' : '★ '}
          {x.name}
        </option>
      ))}
    </>
  );
  const play = (id: string | null) => {
    if (!id) return;
    unlockAudio();
    void playSound(id, s.volume);
  };
  return (
    <div className="rounded-md border border-line bg-card p-3">
      <div className="flex flex-wrap items-center gap-3">
        <div className="label">Sons dos sinais</div>
        <label className="ml-auto flex items-center gap-2 text-[11px] text-muted">
          Volume
          <input type="range" min={0} max={1} step={0.05} value={s.volume} onChange={(e) => set({ volume: Number(e.target.value) })} />
          <span className="num w-8 text-right">{Math.round(s.volume * 100)}%</span>
        </label>
      </div>
      <p className="mt-1 text-[10.5px] text-dim">
        Escolha um som para cada tipo de sinal (os mesmos sons dos alertas: ★ enviados por você, 🌐 globais e os embutidos). "Padrão" usa o som padrão abaixo. Um som escolhido para um candidato (bundle, migração rápida, bots) toca mesmo com "Som também para candidatos" desligado.
      </p>
      <div className="mt-2 grid gap-x-6 gap-y-1.5 md:grid-cols-2">
        <SoundPick label="Padrão dos sinais" value={s.soundId ?? ''} onChange={(v) => set({ soundId: v || null })} onPlay={() => play(s.soundId)}>
          {options}
        </SoundPick>
        <SoundPick label="Padrão do despejo" value={s.dumpSoundId ?? ''} onChange={(v) => set({ dumpSoundId: v || null })} onPlay={() => play(s.dumpSoundId)}>
          {options}
        </SoundPick>
        {KIND_ORDER.map((k) => {
          const v = s.kindSounds?.[k];
          return (
            <SoundPick
              key={k}
              label={SIGNAL_META[k].label}
              tone={SIGNAL_META[k].tone}
              value={v === undefined ? '__default' : (v ?? '')}
              onChange={(nv) => setKind(k, nv)}
              onPlay={() => play(signalSound(s, k))}
            >
              <option value="__default">Padrão</option>
              {options}
            </SoundPick>
          );
        })}
      </div>
    </div>
  );
}

function SoundPick({ label, tone, value, onChange, onPlay, children }: { label: string; tone?: string; value: string; onChange: (v: string) => void; onPlay: () => void; children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-2 text-[12px]">
      {tone ? <span className={cn('chip', toneCls[tone])}>{label}</span> : <span>{label}</span>}
      <span className="flex items-center gap-1">
        <select className="input h-8 w-44 sm:w-52" value={value} onChange={(e) => onChange(e.target.value)}>
          {children}
        </select>
        <button className="btn-ghost h-8" title="Ouvir" onClick={onPlay}>
          <Play size={12} />
        </button>
      </span>
    </div>
  );
}

function Num({ label, value, onChange, unit, help }: { label: string; value: number; onChange: (v: number) => void; unit?: string; help?: string }) {
  return (
    <label className="flex items-center justify-between gap-3 py-1 text-[12px]" title={help}>
      <span className="text-fg/85">{label}</span>
      <span className="flex items-center gap-1">
        <input className="input num h-8 w-20 text-right" type="number" value={value} onChange={(e) => Number.isFinite(Number(e.target.value)) && onChange(Number(e.target.value))} />
        <span className="w-6 text-[10px] text-dim">{unit}</span>
      </span>
    </label>
  );
}

function PumpKey() {
  const key = useStore((st) => st.prefs.pumpPortalKey);
  const [v, setV] = useState(key);
  const [show, setShow] = useState(false);
  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap gap-2">
        <input className="input num min-w-[220px] flex-1" type={show ? 'text' : 'password'} placeholder="cole aqui a API key do PumpPortal" value={v} onChange={(e) => setV(e.target.value)} />
        <button className="btn h-8" onClick={() => setShow(!show)}>
          {show ? 'Ocultar' : 'Mostrar'}
        </button>
        <button
          className="btn h-8 border-primary/50 bg-primary/15 text-primary"
          onClick={() => {
            useStore.getState().setPrefs({ pumpPortalKey: v.trim() });
            toast(v.trim() ? 'API key salva — trades das carteiras em tempo real ligados' : 'API key removida');
          }}
        >
          Salvar
        </button>
      </div>
      <p className="text-[10.5px] text-dim">
        Com a key, as compras e vendas das carteiras chegam direto do PumpPortal (subscribeAccountTrade, 0,01 SOL a cada 10 mil eventos, cobrado da carteira ligada à key). A key fica salva só neste navegador e não vai para a nuvem. Status: {key ? <b className="text-up">ativa</b> : 'sem key (usando só a RPC)'}.
      </p>
    </div>
  );
}

export function Settings() {
  const s = useStore((st) => st.operator.settings);
  const rpcUrl = useStore((st) => st.prefs.rpcUrl);
  const health = useStore((st) => st.health.find((h) => h.id === 'solana-rpc'));
  const [rpc, setRpc] = useState(rpcUrl);
  const set = (p: Partial<typeof s>) => {
    const op = useStore.getState().operator;
    useStore.setState({ operator: { ...op, settings: { ...op.settings, ...p } } });
  };
  const toggle = (label: string, v: boolean, k: keyof typeof s, hint?: string) => (
    <div className="flex items-center justify-between gap-3 py-1.5">
      <div>
        <div className="text-[12px]">{label}</div>
        {hint && <div className="text-[10.5px] text-dim">{hint}</div>}
      </div>
      <Switch checked={v} onChange={(nv) => set({ [k]: nv })} />
    </div>
  );
  return (
    <Card title="Ajustes" icon={Settings2}>
      <div className="grid gap-x-8 gap-y-3 p-3 md:grid-cols-2">
        <div>
          {toggle('Módulo Operadores ligado', s.enabled, 'enabled', 'Rastreia as carteiras pela RPC enquanto o painel estiver aberto.')}
          {toggle('Detectar migração rápida', s.detectFastMigration, 'detectFastMigration', 'Criado e migrado em poucos minutos (PumpPortal).')}
          {toggle('Detectar bundle no lançamento', s.detectBundle, 'detectBundle', 'Poucas compras grandes nos primeiros minutos (DexScreener).')}
          {toggle('Som também para candidatos', s.soundOnCandidates, 'soundOnCandidates', 'Desligado: bundle, migração rápida e bots só aparecem na lista.')}
          {toggle('Notificação do navegador', s.notify, 'notify', 'Usa a permissão do botão Notif do Dashboard.')}
        </div>
        <div>
          <Num label="Despejo: mínimo de carteiras vendendo" value={s.dumpMinWallets} onChange={(v) => set({ dumpMinWallets: Math.max(2, v) })} />
          <Num label="Despejo: dentro de" unit="s" value={s.dumpWindowS} onChange={(v) => set({ dumpWindowS: Math.max(1, v) })} />
          <Num label="Migração rápida: até" unit="s" value={s.fastMigrationMaxS} onChange={(v) => set({ fastMigrationMaxS: Math.max(1, v) })} />
          <Num label="Bundle: token com até" unit="s" value={s.bundleMaxAgeS} onChange={(v) => set({ bundleMaxAgeS: Math.max(30, v) })} />
          <Num label="Bundle: compra média mínima" unit="$" value={s.bundleMinAvgBuyUsd} onChange={(v) => set({ bundleMinAvgBuyUsd: Math.max(0, v) })} />
          <Num label="Transferência: a partir de" unit="%" value={s.transferMinPctSupply} onChange={(v) => set({ transferMinPctSupply: Math.max(0.1, v) })} help="% do supply movido de/para uma carteira da lista" />
          <Num label="Bots off: txns caem para" unit="%" value={Math.round(s.botsOffRatio * 100)} onChange={(v) => set({ botsOffRatio: Math.min(0.9, Math.max(0.05, v / 100)) })} help="% do pico de transações em 5m dos últimos 30 min" />
        </div>
        <div className="space-y-2 md:col-span-2">
          <SignalSounds />
        </div>
        <div className="space-y-2 md:col-span-2">
          <div className="label">PumpPortal — API key (opcional, canal pago)</div>
          <PumpKey />
        </div>
        <div className="space-y-2">
          <div className="label">RPC da Solana</div>
          <div className="flex gap-2">
            <input className="input num" value={rpc} onChange={(e) => setRpc(e.target.value)} />
            <button
              className="btn h-8"
              onClick={() => {
                useStore.getState().setPrefs({ rpcUrl: rpc.trim() || 'https://api.mainnet-beta.solana.com' });
                toast('RPC salva');
              }}
            >
              Salvar
            </button>
          </div>
          <p className="text-[10.5px] text-dim">Padrão: RPC pública (grátis, com limite por IP). Se ficar lenta, dá para colar aqui a URL de um plano grátis da Helius ou QuickNode.</p>
          {health && <SourceRow h={health} />}
        </div>
      </div>
    </Card>
  );
}
