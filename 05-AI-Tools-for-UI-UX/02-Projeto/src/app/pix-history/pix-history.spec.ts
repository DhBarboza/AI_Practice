import { ComponentFixture, TestBed } from '@angular/core/testing';
import { PixHistoryComponent } from './pix-history';

describe('PixHistoryComponent', () => {
  let fixture: ComponentFixture<PixHistoryComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [PixHistoryComponent],
    }).compileComponents();

    fixture = TestBed.createComponent(PixHistoryComponent);
  });

  it('should render the Extrato Pix header and 3 mocked transactions', () => {
    fixture.detectChanges();
    const compiled = fixture.nativeElement as HTMLElement;

    expect(compiled.querySelector('h1')?.textContent).toContain('Extrato Pix');

    const items = compiled.querySelectorAll('.transaction-item');
    expect(items.length).toBe(3);

    expect(items[0].querySelector('.transaction-title')?.textContent).toContain(
      'Pix recebido - Erick S.',
    );
    expect(items[0].querySelector('.transaction-amount')?.textContent?.trim()).toBe(
      '+ R$ 500,00',
    );
    expect(items[0].querySelector('.transaction-icon')?.textContent?.trim()).toBe(
      'arrow_upward',
    );

    expect(items[1].querySelector('.transaction-title')?.textContent).toContain(
      'Transferência enviada - Pagamentos S/A',
    );
    expect(items[1].querySelector('.transaction-amount')?.textContent?.trim()).toBe(
      '- R$ 150,00',
    );
    expect(items[1].querySelector('.transaction-icon')?.textContent?.trim()).toBe(
      'arrow_downward',
    );

    expect(items[2].querySelector('.transaction-title')?.textContent).toContain(
      'Pix recebido - Loja Central',
    );
    expect(items[2].querySelector('.transaction-amount')?.textContent?.trim()).toBe(
      '+ R$ 1.250,00',
    );
  });

  it('should apply semantic modifier classes for received and sent transactions', () => {
    fixture.detectChanges();
    const compiled = fixture.nativeElement as HTMLElement;
    const amounts = compiled.querySelectorAll('.transaction-amount');

    expect(amounts[0].classList.contains('transaction-amount--received')).toBe(true);
    expect(amounts[1].classList.contains('transaction-amount--sent')).toBe(true);
    expect(amounts[2].classList.contains('transaction-amount--received')).toBe(true);
  });
});
