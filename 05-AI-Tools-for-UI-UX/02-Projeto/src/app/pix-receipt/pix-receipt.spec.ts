import { ComponentFixture, TestBed } from '@angular/core/testing';
import { PixReceiptComponent } from './pix-receipt';

describe('PixReceiptComponent', () => {
  let fixture: ComponentFixture<PixReceiptComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [PixReceiptComponent],
    }).compileComponents();

    fixture = TestBed.createComponent(PixReceiptComponent);
  });

  it('should render default receipt data and Material Symbols check icon', () => {
    fixture.detectChanges();
    const compiled = fixture.nativeElement as HTMLElement;

    expect(compiled.querySelector('h1')?.textContent).toContain(
      'Comprovante de Transferência Pix',
    );
    expect(compiled.querySelector('.material-symbols-outlined')?.textContent?.trim()).toBe(
      'check',
    );
    expect(compiled.querySelector('.receipt-amount-value')?.textContent).toContain(
      '150,00',
    );
    expect(compiled.querySelector('.receipt-detail-recipient')?.textContent).toContain(
      'Douglas',
    );
    expect(compiled.querySelector('.receipt-detail-time')?.textContent).toContain(
      '15 dez 2026, 15:42',
    );
  });

  it('should update rendered amount and recipient when signal inputs change', () => {
    fixture.componentRef.setInput('valor', 275.5);
    fixture.componentRef.setInput('nome', 'Erick S.');
    fixture.componentRef.setInput('dataHora', '16 dez 2026, 09:15');
    fixture.componentRef.setInput('dataHoraIso', '2026-12-16T09:15');
    fixture.detectChanges();

    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('.receipt-amount-value')?.textContent).toContain(
      '275,50',
    );
    expect(compiled.querySelector('.receipt-detail-recipient')?.textContent).toContain(
      'Erick S.',
    );
    expect(compiled.querySelector('time')?.getAttribute('datetime')).toBe(
      '2026-12-16T09:15',
    );
  });

  it('should emit voltarInicio when clicking the footer button', () => {
    fixture.detectChanges();
    let emitted = false;
    fixture.componentInstance.voltarInicio.subscribe(() => {
      emitted = true;
    });

    const button = fixture.nativeElement.querySelector(
      'button.receipt-action-button',
    ) as HTMLButtonElement;
    button.click();

    expect(emitted).toBe(true);
  });
});
