import {
  AfterViewInit,
  Component,
  ElementRef,
  EventEmitter,
  HostListener,
  Input,
  OnDestroy,
  Output,
  ViewChild,
  signal,
} from '@angular/core';

@Component({
  selector: 'app-error-modal',
  standalone: true,
  templateUrl: './error-modal.html',
  styleUrl: './error-modal.css',
})
export class ErrorModal implements AfterViewInit, OnDestroy {
  @Input() title = 'Ocorreu um erro';
  @Input() message = '';

  @Input()
  set open(value: boolean) {
    if (value && !this.isOpen()) {
      this.capturePreviousFocus();
      this.isOpen.set(true);
      this.focusModalElement();
    } else if (!value && this.isOpen()) {
      this.isOpen.set(false);
      this.restorePreviousFocus();
    }
  }

  @Output() readonly closed = new EventEmitter<void>();

  @ViewChild('dialogElement') private dialogElement?: ElementRef<HTMLElement>;
  @ViewChild('closeButton') private closeButton?: ElementRef<HTMLButtonElement>;

  protected readonly isOpen = signal(true);

  private previouslyFocusedElement: HTMLElement | null = null;

  ngAfterViewInit(): void {
    if (this.isOpen()) {
      this.capturePreviousFocus();
      this.focusModalElement();
    }
  }

  ngOnDestroy(): void {
    this.restorePreviousFocus();
  }

  @HostListener('document:keydown.escape', ['$event'])
  protected onEscapeKey(event: Event): void {
    if (!this.isOpen()) {
      return;
    }
    event.preventDefault();
    this.close();
  }

  protected onDialogKeydown(event: KeyboardEvent): void {
    if (event.key !== 'Tab' || !this.isOpen()) {
      return;
    }

    const dialog = this.dialogElement?.nativeElement;
    if (!dialog) {
      return;
    }

    const focusableSelectors =
      'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
    const focusableElements = Array.from(
      dialog.querySelectorAll<HTMLElement>(focusableSelectors),
    );

    if (focusableElements.length === 0) {
      event.preventDefault();
      dialog.focus();
      return;
    }

    const firstElement = focusableElements[0];
    const lastElement = focusableElements[focusableElements.length - 1];
    const activeElement = document.activeElement;

    if (event.shiftKey && activeElement === firstElement) {
      event.preventDefault();
      lastElement.focus();
    } else if (!event.shiftKey && activeElement === lastElement) {
      event.preventDefault();
      firstElement.focus();
    }
  }

  protected onBackdropClick(event: MouseEvent): void {
    if (event.target === event.currentTarget) {
      this.close();
    }
  }

  protected close(): void {
    if (!this.isOpen()) {
      return;
    }
    this.isOpen.set(false);
    this.restorePreviousFocus();
    this.closed.emit();
  }

  private capturePreviousFocus(): void {
    if (
      typeof document !== 'undefined' &&
      document.activeElement instanceof HTMLElement
    ) {
      this.previouslyFocusedElement = document.activeElement;
    }
  }

  private focusModalElement(): void {
    queueMicrotask(() => {
      if (!this.isOpen()) {
        return;
      }
      if (this.closeButton?.nativeElement) {
        this.closeButton.nativeElement.focus();
      } else {
        this.dialogElement?.nativeElement.focus();
      }
    });
  }

  private restorePreviousFocus(): void {
    if (
      this.previouslyFocusedElement &&
      typeof this.previouslyFocusedElement.focus === 'function'
    ) {
      this.previouslyFocusedElement.focus();
      this.previouslyFocusedElement = null;
    }
  }
}
