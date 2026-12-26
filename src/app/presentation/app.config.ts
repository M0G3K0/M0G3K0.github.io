import {
  ApplicationConfig,
  importProvidersFrom,
  provideBrowserGlobalErrorListeners,
} from '@angular/core';
import { provideAnimationsAsync } from '@angular/platform-browser/animations/async';
import { LightboxModule } from 'ng-gallery/lightbox';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    // ng-gallery ライトボックスの開閉アニメーション用
    provideAnimationsAsync(),
    // ng-gallery のライトボックス（Gallery / Lightbox サービスとその依存）
    importProvidersFrom(LightboxModule),
  ],
};
