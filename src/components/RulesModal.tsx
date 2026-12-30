import { Ban, Clock, Layers, ShieldCheck, Trophy, X } from 'lucide-react';

interface Props {
  onClose: () => void;
}

export default function RulesModal({ onClose }: Props) {
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="rune-card relative max-h-[88vh] w-full max-w-lg overflow-y-auto rounded-2xl p-6"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          onClick={onClose}
          className="absolute right-4 top-4 rounded-lg p-1.5 text-zinc-400 hover:bg-obsidian-700 hover:text-white"
          aria-label="Fechar"
        >
          <X className="h-5 w-5" />
        </button>

        <h2 className="font-display text-xl font-bold text-white">Regras Rápidas • Copa Loki</h2>
        <p className="mt-1 text-xs text-zinc-400">Resumo direto de como funcionam as partidas no site.</p>

        <div className="mt-5 space-y-3 text-xs text-zinc-200">
          <div className="rounded-xl border border-obsidian-600 bg-obsidian-950/90 p-3.5">
            <h3 className="flex items-center gap-2 font-bold text-loki-400">
              <Ban className="h-4 w-4" /> Banimento Secreto
            </h3>
            <p className="mt-1 text-zinc-300">
              Quando ativado (2 ou 3 decks), os dois jogadores escolhem em segredo qual deck do adversário banir.
              Os dois banimentos são revelados ao mesmo tempo. Depois, você escolhe livremente qualquer um dos seus decks marcados como <strong>LIBERADO</strong>.
            </p>
          </div>

          <div className="rounded-xl border border-obsidian-600 bg-obsidian-950/90 p-3.5">
            <h3 className="flex items-center gap-2 font-bold text-loki-400">
              <ShieldCheck className="h-4 w-4" /> Cubos e Confirmação Dupla
            </h3>
            <p className="mt-1 text-zinc-300">
              Ao final de cada jogo, lance o vencedor e a quantidade de cubos (<strong>1 a 10</strong>).
              O adversário precisa confirmar o placar (ou cancelar para corrigir). Você pode anexar print opcional do resultado.
            </p>
          </div>

          <div className="rounded-xl border border-obsidian-600 bg-obsidian-950/90 p-3.5">
            <h3 className="flex items-center gap-2 font-bold text-rune-gold">
              <Clock className="h-4 w-4" /> Prazo de 48 horas
            </h3>
            <p className="mt-1 text-zinc-300">
              Cada partida tem contagem regressiva de 48h para ser realizada e combinada no <strong>Chat Privado da Sala</strong>.
              O ADM pode ajustar o prazo ou aplicar W.O. em caso de ausência.
            </p>
          </div>

          <div className="rounded-xl border border-obsidian-600 bg-obsidian-950/90 p-3.5">
            <h3 className="flex items-center gap-2 font-bold text-loki-400">
              <Trophy className="h-4 w-4" /> Modo Suíço & Desempate
            </h3>
            <p className="mt-1 text-zinc-300">
              Ninguém é eliminado durante as rodadas suíças. No sistema Conquista do Marvel Snap não existe empate — alguém sempre vence. Vitória vale <strong>3 pts</strong> e derrota <strong>0</strong>.
              Desempate: 1º Buchholz (soma dos pontos dos adversários), 2º Saldo de Cubos, 3º Confronto Direto.
            </p>
          </div>

          <div className="rounded-xl border border-obsidian-600 bg-obsidian-950/90 p-3.5">
            <h3 className="flex items-center gap-2 font-bold text-loki-400">
              <Layers className="h-4 w-4" /> Múltiplas Vagas (Mata-Mata)
            </h3>
            <p className="mt-1 text-zinc-300">
              Em torneios Mata-Mata que liberam mais de 1 inscrição, o sistema separa suas vagas em lados opostos da chave.
              Se elas se encontrarem em qualquer fase, você escolhe diretamente qual vaga avança.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
