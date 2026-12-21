import { Component, signal } from '@angular/core';

export type TransactionType = 'received' | 'sent';

export interface PixTransaction {
  id: string;
  title: string;
  amount: number;
  type: TransactionType;
  date: string;
}

const brlFormatter = new Intl.NumberFormat('pt-BR', {
  style: 'currency',
  currency: 'BRL',
});

@Component({
  selector: 'app-pix-history',
  standalone: true,
  templateUrl: './pix-history.html',
  styleUrl: './pix-history.css',
})
export class PixHistoryComponent {
  readonly transactions = signal<PixTransaction[]>([
    {
      id: 'tx-1',
      title: 'Pix recebido - Erick S.',
      amount: 500,
      type: 'received',
      date: '14 de Março, 14:30',
    },
    {
      id: 'tx-2',
      title: 'Transferência enviada - Pagamentos S/A',
      amount: 150,
      type: 'sent',
      date: '13 de Março, 09:15',
    },
    {
      id: 'tx-3',
      title: 'Pix recebido - Loja Central',
      amount: 1250,
      type: 'received',
      date: '12 de Março, 18:45',
    },
  ]);

  protected formatAmount(transaction: PixTransaction): string {
    const sign = transaction.type === 'received' ? '+' : '-';
    const formatted = brlFormatter.format(Math.abs(transaction.amount)).replace(/\u00a0/g, ' ');
    return `${sign} ${formatted}`;
  }
}
