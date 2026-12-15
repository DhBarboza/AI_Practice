import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { ErrorModal } from './error-modal';

describe('ErrorModal', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [ErrorModal],
    }).compileComponents();
  });

  it('should render title, message, and WAI-ARIA attributes', () => {
    const fixture = TestBed.createComponent(ErrorModal);
    fixture.componentInstance.title = 'Falha na transferência';
    fixture.componentInstance.message = 'Não foi possível concluir o Pix.';
    fixture.detectChanges();

    const compiled = fixture.nativeElement as HTMLElement;
    const dialog = compiled.querySelector('[role="alertdialog"]');
    expect(dialog).toBeTruthy();
    expect(dialog?.getAttribute('aria-modal')).toBe('true');
    expect(dialog?.getAttribute('aria-labelledby')).toBe('error-modal-title');
    expect(dialog?.getAttribute('aria-describedby')).toBe('error-modal-message');

    expect(compiled.querySelector('#error-modal-title')?.textContent).toContain(
      'Falha na transferência',
    );
    expect(
      compiled.querySelector('#error-modal-message')?.textContent,
    ).toContain('Não foi possível concluir o Pix.');
  });

  it('should close and emit closed when clicking the close button', () => {
    const fixture = TestBed.createComponent(ErrorModal);
    const closedSpy = vi.fn();
    fixture.componentInstance.closed.subscribe(closedSpy);
    fixture.detectChanges();

    const compiled = fixture.nativeElement as HTMLElement;
    const closeButton = compiled.querySelector(
      '.modal-close-icon',
    ) as HTMLButtonElement;
    closeButton.click();
    fixture.detectChanges();

    expect(closedSpy).toHaveBeenCalledTimes(1);
    expect(compiled.querySelector('[role="alertdialog"]')).toBeNull();
  });

  it('should close and emit closed when clicking the footer button', () => {
    const fixture = TestBed.createComponent(ErrorModal);
    const closedSpy = vi.fn();
    fixture.componentInstance.closed.subscribe(closedSpy);
    fixture.detectChanges();

    const compiled = fixture.nativeElement as HTMLElement;
    const confirmButton = compiled.querySelector(
      '.modal-confirm-button',
    ) as HTMLButtonElement;
    confirmButton.click();
    fixture.detectChanges();

    expect(closedSpy).toHaveBeenCalledTimes(1);
    expect(compiled.querySelector('[role="alertdialog"]')).toBeNull();
  });

  it('should close and emit closed when pressing Escape', () => {
    const fixture = TestBed.createComponent(ErrorModal);
    const closedSpy = vi.fn();
    fixture.componentInstance.closed.subscribe(closedSpy);
    fixture.detectChanges();

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    fixture.detectChanges();

    expect(closedSpy).toHaveBeenCalledTimes(1);
    expect(
      (fixture.nativeElement as HTMLElement).querySelector(
        '[role="alertdialog"]',
      ),
    ).toBeNull();
  });

  it('should trap Tab focus within the modal buttons', () => {
    const fixture = TestBed.createComponent(ErrorModal);
    fixture.detectChanges();

    const compiled = fixture.nativeElement as HTMLElement;
    const dialog = compiled.querySelector('[role="alertdialog"]') as HTMLElement;
    const closeButton = compiled.querySelector(
      '.modal-close-icon',
    ) as HTMLButtonElement;
    const confirmButton = compiled.querySelector(
      '.modal-confirm-button',
    ) as HTMLButtonElement;

    confirmButton.focus();
    const tabEvent = new KeyboardEvent('keydown', {
      key: 'Tab',
      bubbles: true,
      cancelable: true,
    });
    dialog.dispatchEvent(tabEvent);
    expect(document.activeElement).toBe(closeButton);

    closeButton.focus();
    const shiftTabEvent = new KeyboardEvent('keydown', {
      key: 'Tab',
      shiftKey: true,
      bubbles: true,
      cancelable: true,
    });
    dialog.dispatchEvent(shiftTabEvent);
    expect(document.activeElement).toBe(confirmButton);
  });
});
