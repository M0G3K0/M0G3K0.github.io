import { AfterViewInit, Component, ElementRef, OnDestroy, signal, ViewChild } from '@angular/core';
import { RouterLink } from '@angular/router';
import { WhiteboxEngine } from './whitebox-engine';

@Component({
  selector: 'app-whitebox',
  imports: [RouterLink],
  template: `
    <main #container class="whitebox" aria-label="3Dギャラリー検証空間">
      @if (unsupported()) {
        <div class="fallback"><p>この環境では WebGL2 を利用できません。</p><a routerLink="/">現行ギャラリーへ</a></div>
      } @else {
        <div #stats class="stats" aria-label="描画情報">描画を準備中…</div>
        <a class="back" routerLink="/">現行ギャラリーへ</a>
      }
    </main>
  `,
  styles: `
    .whitebox { position: fixed; inset: 0; overflow: hidden; background: #eee; }
    .whitebox :where(canvas) { display: block; width: 100%; height: 100%; touch-action: none; }
    .stats, .back, .fallback { position: absolute; z-index: 1; color: #222; background: rgba(255,255,255,.9); padding: 8px; font: 12px/1.5 sans-serif; }
    .stats { top: 8px; left: 8px; pointer-events: none; }
    .back { bottom: 8px; left: 8px; }
    .fallback { inset: 0; display: grid; place-content: center; text-align: center; font-size: 16px; }
  `,
})
export class Whitebox implements AfterViewInit, OnDestroy {
  @ViewChild('container', { static: true }) private container!: ElementRef<HTMLElement>;
  @ViewChild('stats') private stats?: ElementRef<HTMLElement>;
  readonly unsupported = signal(false);
  private engine?: WhiteboxEngine;

  ngAfterViewInit(): void {
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('webgl2', { antialias: true });
    if (!context) {
      // View の初回検査後なので次の変更検出で表示する。
      queueMicrotask(() => this.unsupported.set(true));
      return;
    }
    this.engine = new WhiteboxEngine(this.container.nativeElement, this.stats!.nativeElement, context, canvas);
  }

  ngOnDestroy(): void { this.engine?.dispose(); }
}
