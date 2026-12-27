import { ApplicationConfig, provideBrowserGlobalErrorListeners } from '@angular/core';
import { provideRouter } from '@angular/router';
import { Home } from './home';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideRouter([
      { path: '', component: Home, pathMatch: 'full' },
      { path: 'guide-preview', loadComponent: () => import('./guide/preview').then(m => m.GuidePreview) },
      { path: 'gallery3d', loadComponent: () => import('./gallery/whitebox/whitebox').then(m => m.Whitebox) },
    ]),
  ],
};
