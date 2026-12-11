import { Routes } from '@angular/router';

export const routes: Routes = [
  {
    path: '',
    pathMatch: 'full',
    redirectTo: 'pix',
  },
  {
    path: 'pix',
    loadComponent: () =>
      import('./pix-transfer/pix-transfer').then(
        (component) => component.PixTransferComponent,
      ),
  },
];
