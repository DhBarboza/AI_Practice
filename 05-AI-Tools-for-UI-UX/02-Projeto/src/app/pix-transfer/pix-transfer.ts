import { Component, signal } from '@angular/core';
import { ErrorModal } from '../error-modal/error-modal';

@Component({
  selector: 'app-pix-transfer',
  imports: [ErrorModal],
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

    const valorNumerico = Number(this.valor().replace(',', '.'));
    if (Number.isFinite(valorNumerico) && valorNumerico > 5000) {
      this.erroTitulo.set('Limite Excedido');
      this.erroMensagem.set(
        'Para sua segurança, transferências Pix acima de R$ 5.000,00 precisam ser aprovadas pelo gerente.',
      );
      this.exibirModalErro.set(true);
      this.status.set('');
      return;
    }

    this.exibirModalErro.set(false);
    this.status.set('Dados prontos para confirmação. Nenhum Pix foi enviado.');
  }

  protected fecharModalErro(): void {
    this.exibirModalErro.set(false);
  }
}
