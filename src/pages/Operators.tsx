import { useEffect } from 'react';
import { useStore } from '@/state/store';
import { Wallets } from './operators/WalletsCard';
import { Signals } from './operators/SignalsCard';
import { OpTokens } from './operators/TokensCard';
import { Confirmed } from './operators/ConfirmedCard';
import { Discover } from './operators/DiscoverCard';
import { Settings } from './operators/SettingsCard';

export default function Operators() {
  useEffect(() => {
    // ao abrir a aba, zera o contador de sinais não lidos
    const op = useStore.getState().operator;
    if (op.unread) useStore.setState({ operator: { ...op, unread: 0 } });
    const un = useStore.subscribe((st, prev) => {
      if (st.operator.unread > prev.operator.unread) useStore.setState({ operator: { ...useStore.getState().operator, unread: 0 } });
    });
    return un;
  }, []);
  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="space-y-3 p-3">
        <div className="flex flex-wrap items-end gap-2">
          <div>
            <h1 className="text-[18px] font-bold">Operadores</h1>
            <p className="text-[11.5px] text-muted">Rastreio das carteiras do operador e sinais do padrão dele. Separado dos alertas de volume — a decisão de entrar e sair é sua.</p>
          </div>
        </div>
        {/* altura fixa: cada quadro rola por dentro; rolando fora deles você chega em Confirmados e Descobrir */}
        <div className="grid gap-3 md:grid-cols-2 lg:h-[max(460px,calc(100dvh-200px))] lg:grid-cols-[minmax(280px,0.9fr)_minmax(320px,1.2fr)_minmax(300px,1fr)]">
          <Wallets />
          <Signals />
          <OpTokens />
        </div>
        <div className="grid gap-3 lg:grid-cols-2">
          <Confirmed />
          <Discover />
        </div>
        <Settings />
      </div>
    </div>
  );
}
