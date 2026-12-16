import { Component, computed, input, output } from '@angular/core';

const brlFormatter = new Intl.NumberFormat('pt-BR', {
  style: 'currency',
  currency: 'BRL',
});

@Component({
  selector: 'app-pix-receipt',
  standalone: true,
  templateUrl: './pix-receipt.html',
  styleUrl: './pix-receipt.css',
})
export class PixReceiptComponent {
  readonly valor = input<number | string>(150);
  readonly nome = input<string>('Douglas');
  readonly dataHora = input<string>('15 dez 2026, 15:42');
  readonly dataHoraIso = input<string>('2026-12-15T15:42');

  readonly voltarInicio = output<void>();

  protected readonly valorFormatado = computed(() => {
    const raw = this.valor();
    if (typeof raw === 'number' && Number.isFinite(raw)) {
      return brlFormatter.format(raw);
    }

    const texto = String(raw).trim();
    if (!texto) {
      return brlFormatter.format(0);
    }

    if (texto.startsWith('R$')) {
      return texto;
    }

    const normalizado = Number(texto.replace(/\./g, '').replace(',', '.'));
    if (Number.isFinite(normalizado)) {
      return brlFormatter.format(normalizado);
    }

    return texto;
  });

  protected onVoltarInicio(): void {
    this.voltarInicio.emit();
  }
}
