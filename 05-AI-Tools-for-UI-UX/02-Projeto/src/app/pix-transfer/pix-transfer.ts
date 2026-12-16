import { Component, signal } from '@angular/core';
import { ErrorModal } from '../error-modal/error-modal';
import { PixReceiptComponent } from '../pix-receipt/pix-receipt';

interface PixReceiptData {
  valor: number;
  nome: string;
  dataHora: string;
  dataHoraIso: string;
}

const dataHoraFormatter = new Intl.DateTimeFormat('pt-BR', {
  day: '2-digit',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
});

@Component({
  selector: 'app-pix-transfer',
  imports: [ErrorModal, PixReceiptComponent],
  templateUrl: './pix-transfer.html',
  styleUrl: './pix-transfer.css',
})
export class PixTransferComponent {
  protected readonly chavePix = signal('');
  protected readonly valor = signal('');
  protected readonly dataAgendamento = signal('');
  protected readonly status = signal('');
  protected readonly exibirModalErro = signal(false);
  protected readonly erroTitulo = signal('');
  protected readonly erroMensagem = signal('');
  protected readonly comprovante = signal<PixReceiptData | null>(null);

  protected atualizarChavePix(event: Event): void {
    const input = event.target;
    if (input instanceof HTMLInputElement) {
      this.chavePix.set(input.value);
    }
  }

  protected atualizarValor(event: Event): void {
    const input = event.target;
    if (input instanceof HTMLInputElement) {
      this.valor.set(input.value);
    }
  }

  protected atualizarDataAgendamento(event: Event): void {
    const input = event.target;
    if (input instanceof HTMLInputElement) {
      this.dataAgendamento.set(input.value);
    }
  }

  protected confirmar(event: SubmitEvent): void {
    event.preventDefault();

    const valorTexto = this.valor().trim();
    const valorNumerico = Number(valorTexto.replace(',', '.'));

    if (!valorTexto || !Number.isFinite(valorNumerico) || valorNumerico <= 0) {
      this.exibirModalErro.set(false);
      this.status.set('Informe um valor válido maior que zero.');
      return;
    }

    if (valorNumerico > 5000) {
      this.erroTitulo.set('Limite Excedido');
      this.erroMensagem.set(
        'Para sua segurança, transferências Pix acima de R$ 5.000,00 precisam ser aprovadas pelo gerente.',
      );
      this.exibirModalErro.set(true);
      this.status.set('');
      return;
    }

    const { dataHora, dataHoraIso } = this.formatarDataHora(this.dataAgendamento());

    this.exibirModalErro.set(false);
    this.status.set('');
    this.comprovante.set({
      valor: valorNumerico,
      nome: this.chavePix().trim() || 'Destinatário Pix',
      dataHora,
      dataHoraIso,
    });
  }

  protected voltarAoInicio(): void {
    this.comprovante.set(null);
    this.chavePix.set('');
    this.valor.set('');
    this.dataAgendamento.set('');
    this.status.set('');
  }

  protected fecharModalErro(): void {
    this.exibirModalErro.set(false);
  }

  private formatarDataHora(dataAgendamento: string): {
    dataHora: string;
    dataHoraIso: string;
  } {
    const agora = new Date();
    let data = agora;

    if (dataAgendamento) {
      const partes = dataAgendamento.split('-').map(Number);
      if (partes.length === 3 && partes.every((parte) => Number.isInteger(parte))) {
        const [ano, mes, dia] = partes;
        data = new Date(ano, mes - 1, dia, agora.getHours(), agora.getMinutes());
      }
    }

    const pad = (n: number) => String(n).padStart(2, '0');
    const dataHoraIso = `${data.getFullYear()}-${pad(data.getMonth() + 1)}-${pad(data.getDate())}T${pad(data.getHours())}:${pad(data.getMinutes())}`;
    const dataHora = dataHoraFormatter.format(data);

    return { dataHora, dataHoraIso };
  }
}
