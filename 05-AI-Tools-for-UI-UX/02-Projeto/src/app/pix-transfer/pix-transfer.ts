import { Component, signal } from '@angular/core';

@Component({
  selector: 'app-pix-transfer',
  templateUrl: './pix-transfer.html',
  styleUrl: './pix-transfer.css',
})
export class PixTransferComponent {
  protected readonly chavePix = signal('');
  protected readonly valor = signal('');
  protected readonly dataAgendamento = signal('');
  protected readonly status = signal('');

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
    this.status.set('Dados prontos para confirmação. Nenhum Pix foi enviado.');
  }
}
