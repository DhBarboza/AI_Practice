import { Routes } from '@angular/router';

export const routes: Routes = [
  {
    path: 'pix',
    loadComponent: () =>
      import('./pix-transfer/pix-transfer').then(
        (component) => component.PixTransferComponent,
      ),
  },
];
