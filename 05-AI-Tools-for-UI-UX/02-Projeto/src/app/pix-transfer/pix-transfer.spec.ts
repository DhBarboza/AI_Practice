import { ComponentFixture, TestBed } from '@angular/core/testing';
import { PixTransferComponent } from './pix-transfer';

describe('PixTransferComponent', () => {
  let fixture: ComponentFixture<PixTransferComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [PixTransferComponent],
    }).compileComponents();

    fixture = TestBed.createComponent(PixTransferComponent);
    fixture.detectChanges();
  });

  function fillAndSubmit(chave: string, valor: string, data: string): void {
    const compiled = fixture.nativeElement as HTMLElement;
    const chaveInput = compiled.querySelector('#chave-pix') as HTMLInputElement;
    const valorInput = compiled.querySelector('#valor') as HTMLInputElement;
    const dataInput = compiled.querySelector('#data-agendamento') as HTMLInputElement;
    const form = compiled.querySelector('form.pix-form') as HTMLFormElement;

    chaveInput.value = chave;
    chaveInput.dispatchEvent(new Event('input'));

    valorInput.value = valor;
    valorInput.dispatchEvent(new Event('input'));

    dataInput.value = data;
    dataInput.dispatchEvent(new Event('input'));

    form.dispatchEvent(new Event('submit', { cancelable: true }));
    fixture.detectChanges();
  }

  it('should render the transfer form initially without the receipt', () => {
    const compiled = fixture.nativeElement as HTMLElement;

    expect(compiled.querySelector('form.pix-form')).not.toBeNull();
    expect(compiled.querySelector('app-pix-receipt')).toBeNull();
  });

  it('should hide the form and render PixReceiptComponent when value is valid and <= 5000', () => {
    fillAndSubmit('douglas@banco.com', '5000', '2026-12-15');

    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('form.pix-form')).toBeNull();

    const receipt = compiled.querySelector('app-pix-receipt');
    expect(receipt).not.toBeNull();
    expect(receipt?.querySelector('.receipt-amount-value')?.textContent).toContain('5.000,00');
    expect(receipt?.querySelector('.receipt-detail-recipient')?.textContent).toContain(
      'douglas@banco.com',
    );
  });

  it('should return to the transfer form when voltarInicio is emitted from PixReceiptComponent', () => {
    fillAndSubmit('Erick S.', '150.75', '2026-12-15');

    const compiled = fixture.nativeElement as HTMLElement;
    const backButton = compiled.querySelector('button.receipt-action-button') as HTMLButtonElement;
    backButton.click();
    fixture.detectChanges();

    expect(compiled.querySelector('app-pix-receipt')).toBeNull();
    expect(compiled.querySelector('form.pix-form')).not.toBeNull();
  });

  it('should show error modal and keep form when value is greater than 5000', () => {
    fillAndSubmit('douglas@banco.com', '5000.01', '2026-12-15');

    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('form.pix-form')).not.toBeNull();
    expect(compiled.querySelector('app-pix-receipt')).toBeNull();
    expect(compiled.querySelector('app-error-modal')).not.toBeNull();
  });

  it('should not render receipt when value is invalid or <= 0', () => {
    fillAndSubmit('douglas@banco.com', '0', '2026-12-15');

    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('form.pix-form')).not.toBeNull();
    expect(compiled.querySelector('app-pix-receipt')).toBeNull();
    expect(compiled.querySelector('.status-message')?.textContent).toContain(
      'Informe um valor válido maior que zero.',
    );
  });
});
