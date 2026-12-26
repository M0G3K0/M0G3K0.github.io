import { AfterViewInit, Component, ElementRef, OnDestroy, signal, ViewChild } from '@angular/core';
import { RouterLink } from '@angular/router';
import { LAYOUTS, LayoutName } from './layouts';
import { Quality } from './environment';
import { WhiteboxEngine, WorkFilter } from './whitebox-engine';

@Component({
  selector: 'app-whitebox',
  imports: [RouterLink],
  template: `
    <main #container class="whitebox" (pointermove)="wake()" (pointerdown)="wake()" (keydown)="wake()" aria-label="3Dギャラリー">
      @if (unsupported()) {
        <div class="fallback"><p>この環境では WebGL2 を利用できません。</p><a routerLink="/">現行ギャラリーへ</a></div>
      } @else {
        <div #stats class="stats" [hidden]="!debug" aria-label="描画情報">描画を準備中…</div>
        <div class="hud" [class.idle]="idle()" [class.open]="profileOpen()">
          <div class="hud-top">
            <div class="status" aria-live="polite"><span>{{ position() ? position() + ' / ' + total() : '探索' }}</span>@if (position()) { <span>{{ title() }}</span><span>{{ kind() }}</span> }</div>
            <button type="button" class="profile-toggle" (click)="profileOpen.set(!profileOpen())" [attr.aria-expanded]="profileOpen()">MGK <span aria-hidden="true">{{ profileOpen() ? '−' : '+' }}</span></button>
          </div>
          @if (profileOpen()) {
            <section class="profile" aria-label="プロフィール">
              <img src="img/icon.png" alt="MGKのアイコン">
              <div><strong>MGK</strong><p>X(Twitter)では主に実況者のファンアートを描いたり、動画を制作したりしています。</p>
                <a href="https://x.com/KMG__mgk" target="_blank" rel="noopener noreferrer">X(Twitter)</a><a href="https://www.youtube.com/@mgk9472" target="_blank" rel="noopener noreferrer">YouTube</a><br><a routerLink="/">現行ギャラリーへ</a></div>
            </section>
          }
          <div class="hud-bottom">
            <div class="map-wrap"><canvas #map width="100" height="100" aria-label="ミニマップ。点は作品、円は現在地"></canvas><span>MAP</span></div>
            <nav class="controls" aria-label="ギャラリー操作">
              <div class="row"><button type="button" (click)="command('previous')" aria-label="前の作品">←</button><button type="button" (click)="command('next')" aria-label="次の作品">→</button><button type="button" (click)="touring() ? stopTour() : startTour()">{{ touring() ? '■ STOP' : '▶ TOUR' }}</button><button type="button" (click)="resetView()">入口</button><button type="button" (click)="command('release')">解除</button><button type="button" (click)="showOptions.set(!showOptions())" [attr.aria-expanded]="showOptions()">設定</button>@if (position()) { <button type="button" (click)="openZoom()">画像を拡大</button> }</div>
              @if (showOptions()) { <div class="row"><span>絞込</span>@for (option of filters; track option) { <button type="button" (click)="setFilter(option)" [attr.aria-pressed]="filter() === option">{{ option }}</button> }</div>
              <div class="row"><span>配置</span>@for (option of layouts; track option.key) { <button type="button" (click)="setLayout(option.key)" [attr.aria-pressed]="layout() === option.key" [attr.aria-label]="option.label">{{ option.label.slice(0, 1) }}</button> }<span>品質</span>@for (option of qualities; track option) { <button type="button" (click)="setQuality(option)" [attr.aria-pressed]="quality() === option">{{ option.slice(0,1).toUpperCase() }}</button> }</div> }
            </nav>
          </div>
        </div>
        @if (zoomUrl()) {
          <div class="zoom" role="dialog" aria-modal="true" aria-label="画像の拡大">
            <button type="button" (click)="closeZoom()">閉じる</button>
            <div class="zoom-view" (wheel)="zoomWheel($event)" (pointerdown)="zoomPointerDown($event)" (pointermove)="zoomPointerMove($event)" (pointerup)="zoomPointerUp($event)" (pointercancel)="zoomPointerUp($event)" (dblclick)="zoomScale.set(zoomScale() > 1 ? 1 : 2)">
              <img [src]="zoomUrl()" alt="選択中の作品" [style.transform]="'translate(' + zoomX() + 'px,' + zoomY() + 'px) scale(' + zoomScale() + ')' ">
            </div>
            <div class="zoom-controls"><button type="button" (click)="zoomScale.set(Math.max(1, zoomScale() - 0.5))">縮小</button><button type="button" (click)="zoomScale.set(Math.min(4, zoomScale() + 0.5))">拡大</button></div>
          </div>
        }
        @if (debug) {
          <div class="debug" aria-label="操作検証">
            <label>品質 <select #q [value]="quality()" (change)="setQuality(q.value)"><option value="high">High</option><option value="standard">Standard</option><option value="low">Low</option></select></label>
            <label>絞り込み <select #f (change)="setFilter(f.value)"><option value="all">All</option><option value="illust">illust</option><option value="movie">movie</option></select></label>
            <label>ゆらぎ <select #v (change)="setVariation(v.value)"><option value="1">あり</option><option value="0">なし</option></select></label><label>配置 <select #l (change)="setLayout(l.value)">@for (option of layouts; track option.key) { <option [value]="option.key">{{ option.label }}</option> }</select></label>
            <button type="button" (click)="touring() ? stopTour() : startTour()">ツアー開始・停止</button><button type="button" (click)="resetView()">全体を見る</button><button type="button" (click)="command('previous')">前の作品</button><button type="button" (click)="command('next')">次の作品</button><button type="button" (click)="command('release')">フォーカス解除</button><span>WASD / Q・E / ドラッグ</span>
          </div>
        }
      }
    </main>
  `,
  styles: `
    .whitebox { position:fixed; inset:0; overflow:hidden; background:#eee; --ink:#222; --surface:rgba(245,245,245,.9); }
    .whitebox > canvas { display:block; width:100%; height:100%; touch-action:none; }
    .hud { position:absolute; inset:0; z-index:1; color:var(--ink); pointer-events:none; font-size:11px; line-height:1.4; transition:opacity .8s ease; }
    .hud.idle:not(:focus-within):not(.open) { opacity:.2; }
    .hud button,.hud a,.profile { pointer-events:auto; }
    .hud button { color:inherit; font:inherit; letter-spacing:inherit; background:var(--surface); border:0; border-bottom:1px solid currentColor; min-height:36px; min-width:36px; padding:4px 7px; cursor:pointer; }
    .hud button[aria-pressed=true] { border-bottom-width:2px; font-weight:700; }
    .hud button:focus-visible,.hud a:focus-visible { outline:2px solid currentColor; outline-offset:2px; }
    .hud-top { position:absolute; top:12px; left:12px; right:12px; display:flex; justify-content:space-between; align-items:flex-start; gap:12px; }
    .status { display:flex; flex-direction:column; gap:3px; max-width:60%; padding:5px 7px; background:var(--surface); border-left:1px solid currentColor; }
    .profile-toggle { white-space:nowrap; }
    .profile { position:absolute; right:12px; top:56px; display:flex; gap:12px; width:min(300px,calc(100% - 24px)); padding:12px; border:1px solid currentColor; background:var(--surface); font-size:12px; }
    .profile img { width:48px; height:48px; object-fit:cover; border-radius:50%; }
    .profile p { margin:5px 0 8px; } .profile a { color:inherit; margin-right:12px; }
    .hud-bottom { position:absolute; right:12px; bottom:12px; left:12px; display:flex; align-items:flex-end; justify-content:space-between; gap:8px; }
    .map-wrap { background:var(--surface); padding:4px; display:grid; gap:2px; } .map-wrap canvas { width:72px; height:72px; } .map-wrap span { font-size:9px; }
    .controls { display:grid; gap:4px; justify-items:end; } .row { display:flex; align-items:center; flex-wrap:wrap; justify-content:flex-end; gap:2px; } .row > span { background:var(--surface); padding:4px; }
    .zoom { position:absolute; inset:0; z-index:5; background:rgba(10,16,20,.95); display:grid; grid-template-rows:auto 1fr auto; color:white; }
    .zoom button { justify-self:end; margin:12px; padding:10px; }
    .zoom-view { overflow:auto; display:grid; place-items:center; touch-action:none; }
    .zoom-view img { max-width:90%; max-height:70vh; transform-origin:center; }
    .zoom-controls { display:flex; justify-content:center; }
    .stats,.debug,.fallback { position:absolute; z-index:3; color:#222; background:rgba(255,255,255,.95); padding:8px; font:12px/1.5 sans-serif; }
    .stats { top:8px; left:8px; pointer-events:none; } .debug { right:8px; top:55px; max-width:70%; } .fallback { inset:0; display:grid; place-content:center; text-align:center; font-size:16px; }
    @media(max-width:600px) { .hud-top { top:8px; left:8px; right:8px; } .hud-bottom { left:8px; right:8px; bottom:8px; } .controls { max-width:calc(100% - 62px); } .hud button { min-width:32px; min-height:40px; padding:3px 5px; } .map-wrap canvas { width:48px; height:48px; } }
  `,
})
export class Whitebox implements AfterViewInit, OnDestroy {
  @ViewChild('container', { static: true }) private container!: ElementRef<HTMLElement>;
  @ViewChild('stats') private stats?: ElementRef<HTMLElement>;
  @ViewChild('map') private map?: ElementRef<HTMLCanvasElement>;
  readonly unsupported = signal(false);
  readonly zoomUrl = signal<string | null>(null);
  readonly zoomScale = signal(1);
  readonly zoomX = signal(0);
  readonly zoomY = signal(0);
  private zoomPointers = new Map<number, {x: number; y: number}>();
  private pinchDistance = 0;
  private lastTap = 0;
  readonly Math = Math;
  readonly quality = signal<Quality>('standard');
  readonly filter = signal<WorkFilter>('all');
  readonly layout = signal<LayoutName | 'winding'>('winding');
  readonly touring = signal(false);
  readonly profileOpen = signal(false);
  readonly showOptions = signal(false);
  readonly idle = signal(false);
  readonly position = signal(0);
  readonly total = signal(13);
  readonly title = signal('');
  readonly kind = signal('');
  readonly debug = new URLSearchParams(window.location.search).get('debug') === '1';
  readonly filters: WorkFilter[] = ['all', 'illust', 'movie'];
  readonly qualities: Quality[] = ['high', 'standard', 'low'];
  readonly layouts = [{ key: 'winding' as const, label: 'S: 曲線' }, ...(Object.keys(LAYOUTS) as LayoutName[]).map(key => ({ key, label: LAYOUTS[key].label }))];
  private timer?: ReturnType<typeof setTimeout>;
  private readonly activity = new AbortController();
  private engine?: WhiteboxEngine;

  ngAfterViewInit(): void {
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('webgl2', { antialias: true, stencil: true });
    if (!context) { queueMicrotask(() => this.unsupported.set(true)); return; }
    this.engine = new WhiteboxEngine(this.container.nativeElement, this.stats!.nativeElement, context, canvas);
    this.engine.setMap(this.map!.nativeElement);
    this.engine.setTourListener(active => this.touring.set(active));
    this.engine.setSelectionListener((position, total, title, kind) => { this.position.set(position); this.total.set(total); this.title.set(title); this.kind.set(kind); });
    queueMicrotask(() => this.quality.set(this.engine!.initialQuality));
    window.addEventListener('keydown', event => { this.wake(); if (event.key === 'Escape' && this.zoomUrl()) this.closeZoom(); }, { signal: this.activity.signal });
    this.wake();
  }
  wake(): void { this.idle.set(false); clearTimeout(this.timer); this.timer = setTimeout(() => this.idle.set(true), 4000); }
  setQuality(value: string): void { if (value === 'high' || value === 'standard' || value === 'low') { this.quality.set(value); this.engine?.setQuality(value); } }
  setFilter(value: string): void { if (value === 'all' || value === 'illust' || value === 'movie') { this.filter.set(value); this.engine?.setFilter(value); } }
  setLayout(value: string): void { if (value === 'winding' || value in LAYOUTS) { this.layout.set(value as LayoutName | 'winding'); this.engine?.setLayout(value as LayoutName | 'winding'); } }
  setVariation(value: string): void { this.engine?.setVariation(Number(value)); }
  openZoom(): void {
    const url = this.engine?.getFocusedImage(this.position());
    if (url) { this.engine?.setPaused(true); this.zoomScale.set(1); this.zoomX.set(0); this.zoomY.set(0); this.zoomUrl.set(url); }
  }
  closeZoom(): void { this.zoomPointers.clear(); this.zoomUrl.set(null); this.engine?.setPaused(false); }
  zoomPointerDown(event: PointerEvent): void {
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
    this.zoomPointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    const points = [...this.zoomPointers.values()];
    if (points.length === 2) this.pinchDistance = Math.hypot(points[0].x - points[1].x, points[0].y - points[1].y);
  }
  zoomPointerMove(event: PointerEvent): void {
    const before = this.zoomPointers.get(event.pointerId);
    if (!before) return;
    const dx = event.clientX - before.x, dy = event.clientY - before.y;
    this.zoomPointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    const points = [...this.zoomPointers.values()];
    if (points.length === 2) {
      const distance = Math.hypot(points[0].x - points[1].x, points[0].y - points[1].y);
      if (this.pinchDistance) this.zoomScale.update(scale => Math.max(1, Math.min(4, scale * distance / this.pinchDistance)));
      this.pinchDistance = distance;
    } else if (this.zoomScale() > 1) { this.zoomX.update(x => x + dx); this.zoomY.update(y => y + dy); }
  }
  zoomPointerUp(event: PointerEvent): void {
    if (event.pointerType === 'touch' && this.zoomPointers.size === 1) {
      const now = performance.now();
      if (now - this.lastTap < 300) { this.zoomScale.set(this.zoomScale() > 1 ? 1 : 2); this.zoomX.set(0); this.zoomY.set(0); }
      this.lastTap = now;
    }
    this.zoomPointers.delete(event.pointerId);
    this.pinchDistance = 0;
  }
  zoomWheel(event: WheelEvent): void {
    event.preventDefault();
    this.zoomScale.update(scale => Math.max(1, Math.min(4, scale + (event.deltaY < 0 ? 0.25 : -0.25))));
  }
  startTour(): void { this.engine?.startTour(); }
  stopTour(): void { this.engine?.stopTour(); }
  resetView(): void { this.engine?.resetView(); }
  command(type: 'next' | 'previous' | 'release'): void { this.engine?.command({ type }); }
  ngOnDestroy(): void { this.activity.abort(); clearTimeout(this.timer); this.engine?.dispose(); }
}
