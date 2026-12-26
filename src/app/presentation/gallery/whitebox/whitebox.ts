import { AfterViewInit, Component, ElementRef, OnDestroy, signal, ViewChild } from '@angular/core';
import { RouterLink } from '@angular/router';
import { LAYOUTS, LayoutName } from './layouts';
import { EnvironmentMode, Quality } from './environment';
import { WhiteboxEngine, WorkFilter } from './whitebox-engine';

@Component({
  selector: 'app-whitebox',
  imports: [RouterLink],
  template: `
    <main #container class="whitebox" [class.dark]="mode() === 'dark'" aria-label="3Dギャラリー検証空間">
      @if (unsupported()) {
        <div class="fallback"><p>この環境では WebGL2 を利用できません。</p><a routerLink="/">現行ギャラリーへ</a></div>
      } @else {
        <div #stats class="stats" aria-label="描画情報">描画を準備中…</div>
        <div class="navigation" aria-label="操作検証">
          <label>環境 <select #modeSelect (change)="setMode(modeSelect.value)"><option value="light">白系</option><option value="dark">黒系</option></select></label>
          <label>品質 <select #quality [value]="initialQuality()" (change)="setQuality(quality.value)"><option value="high">High（リアルタイム反射）</option><option value="standard">Standard（疑似反射）</option><option value="low">Low（反射なし）</option></select></label>
          <label>絞り込み <select #filter (change)="setFilter(filter.value)"><option value="all">All</option><option value="illust">illust</option><option value="movie">movie</option></select></label>
          <button type="button" (click)="startTour()" [disabled]="touring()">ツアー開始</button>
          <button type="button" (click)="stopTour()" [disabled]="!touring()">ツアー停止</button>
          <label>配置 <select #layout (change)="setLayout(layout.value)">@for (option of layouts; track option.key) { <option [value]="option.key">{{ option.label }}</option> }</select></label>
          <button type="button" (click)="resetView()">全体を見る</button>
          <button type="button" (click)="command('previous')">前の作品</button>
          <button type="button" (click)="command('next')">次の作品</button>
          <button type="button" (click)="command('release')">フォーカス解除</button>
          <span>WASD: 移動 / Q・E: 上下 / ドラッグ: 見回し</span>
        </div>
        <a class="back" routerLink="/">現行ギャラリーへ</a>
      }
    </main>
  `,
  styles: `
    .whitebox { position: fixed; inset: 0; overflow: hidden; background: #eee; }
    .whitebox :where(canvas) { display: block; width: 100%; height: 100%; touch-action: none; }
    .stats, .back, .fallback { position: absolute; z-index: 1; color: #222; background: rgba(255,255,255,.9); padding: 8px; font: 12px/1.5 sans-serif; }
    .stats { top: 8px; left: 8px; pointer-events: none; }
    .navigation { position: absolute; z-index: 1; right: 8px; bottom: 8px; display: flex; flex-wrap: wrap; gap: 4px; justify-content: flex-end; max-width: 65%; }
    .navigation label { color: #222; }
    .dark .navigation label { color: #f4f4f4; }
    .navigation span { background: rgba(255,255,255,.9); font: 12px sans-serif; padding: 5px; }
    .back { bottom: 8px; left: 8px; }
    .fallback { inset: 0; display: grid; place-content: center; text-align: center; font-size: 16px; }
  `,
})
export class Whitebox implements AfterViewInit, OnDestroy {
  @ViewChild('container', { static: true }) private container!: ElementRef<HTMLElement>;
  @ViewChild('stats') private stats?: ElementRef<HTMLElement>;
  readonly unsupported = signal(false);
  readonly initialQuality = signal<Quality>('standard');
  readonly mode = signal<EnvironmentMode>('light');
  readonly touring = signal(false);
  readonly layouts = (Object.keys(LAYOUTS) as LayoutName[]).map(key => ({ key, label: LAYOUTS[key].label }));
  private engine?: WhiteboxEngine;

  ngAfterViewInit(): void {
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('webgl2', { antialias: true, stencil: true });
    if (!context) {
      // View の初回検査後なので次の変更検出で表示する。
      queueMicrotask(() => this.unsupported.set(true));
      return;
    }
    this.engine = new WhiteboxEngine(this.container.nativeElement, this.stats!.nativeElement, context, canvas);
    this.engine.setTourListener(active => this.touring.set(active));
    queueMicrotask(() => this.initialQuality.set(this.engine!.initialQuality));
  }

  setMode(value: string): void { if (value === 'light' || value === 'dark') { this.mode.set(value); this.engine?.setMode(value); } }
  setQuality(value: string): void { if (value === 'high' || value === 'standard' || value === 'low') this.engine?.setQuality(value as Quality); }
  setFilter(value: string): void { if (value === 'all' || value === 'illust' || value === 'movie') this.engine?.setFilter(value as WorkFilter); }
  startTour(): void { this.engine?.startTour(); }
  stopTour(): void { this.engine?.stopTour(); }
  setLayout(value: string): void { if (value in LAYOUTS) this.engine?.setLayout(value as LayoutName); }
  resetView(): void { this.engine?.resetView(); }

  command(type: 'next' | 'previous' | 'release'): void { this.engine?.command({ type }); }

  ngOnDestroy(): void { this.engine?.dispose(); }
}
