import { AfterViewInit, Component, ElementRef, OnDestroy, signal, ViewChild } from '@angular/core';
import { RouterLink } from '@angular/router';
import { LAYOUTS, LayoutName } from './layouts';
import { Quality } from './environment';
import { WhiteboxEngine, WorkFilter } from './whitebox-engine';
import { EdgeFinish } from './board-finish';

@Component({
  selector: 'app-whitebox',
  imports: [RouterLink],
  template: `
    <main #container class="whitebox" (pointermove)="wake()" (pointerdown)="wake()" (keydown)="wake()" aria-label="3Dギャラリー">
      @if (unsupported()) {
        <div class="fallback"><p>この環境では WebGL2 を利用できません。</p><a routerLink="/">現行ギャラリーへ</a></div>
      } @else {
        <div #stats class="stats" [hidden]="!debug" aria-label="描画情報">描画を準備中…</div>
        <div class="hud" [class.idle]="idle()" [class.open]="profileOpen() || showOptions()" [class.focused]="position() > 0">
          <header class="hud-header">
            @if (position()) { <button type="button" class="back" (click)="command('release')">← BACK</button> }
            <div class="wordmark">MGK // PORTFOLIO</div>
          </header>
          <div class="map-wrap"><canvas #map width="100" height="100" aria-label="ミニマップ。点は作品、円は現在地"></canvas></div>
          @if (profileOpen()) {
            <section class="profile" aria-label="プロフィール">
              <img src="img/icon.png" alt="MGKのアイコン">
              <div><strong>MGK</strong><p>X(Twitter)では主に実況者のファンアートを描いたり、動画を制作したりしています。</p>
                <a href="https://x.com/KMG__mgk" target="_blank" rel="noopener noreferrer">X(Twitter)</a><a href="https://www.youtube.com/@mgk9472" target="_blank" rel="noopener noreferrer">YouTube</a><br><a routerLink="/">現行ギャラリーへ</a></div>
            </section>
          }
          @if (position()) {
            <div class="work-info" aria-live="polite"><strong>{{ title() }}</strong><span>{{ kind() }}</span></div>
          }
          <nav class="controls" aria-label="ギャラリー操作">
            <div class="row primary">
              @if (position()) {
                <button type="button" (click)="command('previous')" aria-label="前の作品">‹ <span>PREV</span></button>
                <button type="button" (click)="command('next')" aria-label="次の作品"><span>NEXT</span> ›</button>
                <button type="button" class="zoom-access" (click)="openZoom()" aria-label="Enlarge image">ZOOM</button>
              }
              @if (!position()) {
                <button type="button" (click)="touring() ? stopTour() : startTour()">{{ touring() ? '■ STOP' : '▶ TOUR' }}</button>
              }
            </div>
            <button type="button" class="menu-toggle" (click)="showOptions.set(!showOptions())" [attr.aria-expanded]="showOptions()" aria-label="メニュー">{{ showOptions() ? 'CLOSE' : 'MENU' }}</button>
            @if (showOptions()) {
              <div class="options" aria-label="メニュー">
                <div class="row mobile-actions">@if (position()) { <button type="button" (click)="command('previous')">PREV</button><button type="button" (click)="command('next')">NEXT</button> }<button type="button" (click)="touring() ? stopTour() : startTour()">{{ touring() ? 'STOP' : 'TOUR' }}</button></div>
                <div class="row"><span>FILTER</span>@for (option of filters; track option) { <button type="button" (click)="setFilter(option)" [attr.aria-pressed]="filter() === option">{{ option }}</button> }</div>
                @if (debug) {
                  <div class="row"><span>LAYOUT</span>@for (option of layouts; track option.key) { <button type="button" (click)="setLayout(option.key)" [attr.aria-pressed]="layout() === option.key" [attr.aria-label]="option.label">{{ option.label.slice(0, 1) }}</button> }</div>
                  <div class="row"><span>QUALITY</span>@for (option of qualities; track option) { <button type="button" (click)="setQuality(option)" [attr.aria-pressed]="quality() === option">{{ option }}</button> }</div>
                  <div class="row"><span>EDGE</span>@for (option of edgeFinishes; track option) { <button type="button" (click)="setEdgeFinish(option)" [attr.aria-pressed]="edgeFinish() === option">{{ option }}</button> }</div>
                }
                <div class="row"><button type="button" class="desktop-tour" (click)="touring() ? stopTour() : startTour()">{{ touring() ? 'STOP' : 'TOUR' }}</button><button type="button" (click)="resetView()">ENTRANCE</button><button type="button" (click)="profileOpen.set(!profileOpen())" [attr.aria-expanded]="profileOpen()">MGK {{ profileOpen() ? '−' : '+' }}</button></div>
              </div>
            }
          </nav>
          <div class="index" aria-live="polite"><span>{{ position() ? (position() < 10 ? '0' + position() : position()) : '—' }}</span> / {{ total() }}<small>{{ position() ? 'FOCUS' : 'ENTRANCE' }}</small></div>
        </div>
        @if (zoomUrl()) {
          <div class="zoom" role="dialog" aria-modal="true" aria-label="画像の拡大">
            <button type="button" (click)="closeZoom()">閉じる</button>
            <div class="zoom-view" (wheel)="zoomWheel($event)" (pointerdown)="zoomPointerDown($event)" (pointermove)="zoomPointerMove($event)" (pointerup)="zoomPointerUp($event)" (pointercancel)="zoomPointerUp($event)" (dblclick)="zoomScale.set(zoomScale() > 1 ? 1 : 2)">
              <img [src]="zoomUrl()" alt="選択中の作品" draggable="false" [style.transform]="'translate(' + zoomX() + 'px,' + zoomY() + 'px) scale(' + zoomScale() + ')' ">
            </div>
            <div class="zoom-controls"><button type="button" (click)="zoomScale.set(Math.max(1, zoomScale() - 0.5))">縮小</button><button type="button" (click)="zoomScale.set(Math.min(4, zoomScale() + 0.5))">拡大</button></div>
          </div>
        }
        @if (debug) {
          <div class="debug" aria-label="操作検証">
            <label>品質 <select #q [value]="quality()" (change)="setQuality(q.value)"><option value="high">High</option><option value="standard">Standard</option><option value="low">Low</option></select></label>
            <label>絞り込み <select #f (change)="setFilter(f.value)"><option value="all">All</option><option value="illust">illust</option><option value="movie">movie</option></select></label>
            <label>ゆらぎ <select #v (change)="setVariation(v.value)"><option value="1">あり</option><option value="0">なし</option></select></label><label>配置 <select #l (change)="setLayout(l.value)">@for (option of layouts; track option.key) { <option [value]="option.key">{{ option.label }}</option> }</select></label>
            <label>縁 <select #e [value]="edgeFinish()" (change)="setEdgeFinish(e.value)"><option value="glass">glass</option><option value="matte">matte</option></select></label>
            <button type="button" (click)="touring() ? stopTour() : startTour()">ツアー開始・停止</button><button type="button" (click)="resetView()">全体を見る</button><button type="button" (click)="command('previous')">前の作品</button><button type="button" (click)="command('next')">次の作品</button><button type="button" (click)="command('release')">フォーカス解除</button><span>WASD / Q・E / ドラッグ</span>
          </div>
        }
      }
    </main>
  `,
  styles: `
    .whitebox { position:fixed; inset:0; overflow:hidden; background:#eee; --ink:#1d3039; --surface:rgba(245,249,250,.94); }
    .whitebox > canvas { display:block; width:100%; height:100%; touch-action:none; }
    .hud { position:absolute; inset:0; z-index:1; color:var(--ink); pointer-events:none; font-size:11px; line-height:1.4; letter-spacing:.035em; transition:opacity .8s ease; }
    .hud.idle:not(:focus-within):not(.open) { opacity:.2; }
    .hud button,.hud a,.profile { pointer-events:auto; }
    .hud button { color:inherit; font:inherit; letter-spacing:inherit; background:transparent; border:0; min-height:40px; min-width:40px; padding:5px 8px; cursor:pointer; }
    .hud button:hover,.hud button[aria-pressed=true] { text-decoration:underline; text-underline-offset:4px; }
    .hud button:focus-visible,.hud a:focus-visible { outline:2px solid currentColor; outline-offset:2px; }
    .hud-header { position:absolute; top:20px; left:24px; display:grid; justify-items:start; }
    .wordmark { font-size:13px; font-weight:600; letter-spacing:.06em; }
    .back { margin-left:-8px; }
    .map-wrap { position:absolute; top:20px; right:24px; } .map-wrap canvas { display:block; width:80px; height:80px; }
    .profile { position:absolute; right:24px; top:112px; display:flex; gap:12px; width:min(300px,calc(100% - 48px)); padding:12px; border-left:1px solid currentColor; background:var(--surface); font-size:12px; }
    .profile img { width:48px; height:48px; object-fit:cover; border-radius:50%; }
    .profile p { margin:5px 0 8px; } .profile a { color:inherit; margin-right:12px; }
    .work-info { position:absolute; left:24px; bottom:104px; display:grid; gap:2px; max-width:30%; } .work-info strong { font-size:14px; } .work-info span { font-size:10px; text-transform:uppercase; }
    .controls { position:absolute; left:16px; bottom:16px; display:flex; gap:3px; align-items:end; }
    .row { display:flex; align-items:center; flex-wrap:wrap; gap:1px; } .row > span { padding:5px 8px; font-size:10px; }
    .options { position:absolute; bottom:48px; left:0; width:min(340px,calc(100vw - 32px)); padding:8px; border-left:1px solid currentColor; background:var(--surface); }
    .mobile-actions { display:none; }
    .index { position:absolute; right:24px; bottom:24px; text-align:right; font-size:13px; } .index > span { font-size:36px; font-weight:200; } .index small { display:block; font-size:9px; letter-spacing:.1em; }
    .zoom-access { position:absolute; width:1px; height:1px; padding:0; min-width:0; min-height:0; overflow:hidden; clip-path:inset(50%); }
    .zoom-access:focus-visible { position:static; width:auto; height:auto; clip-path:none; overflow:visible; min-width:40px; min-height:40px; padding:5px 8px; }
    .zoom { position:absolute; inset:0; z-index:5; background:rgba(10,16,20,.95); display:grid; grid-template-rows:auto 1fr auto; color:white; }
    .zoom button { justify-self:end; margin:12px; padding:10px; }
    .zoom-view { overflow:auto; display:grid; place-items:center; touch-action:none; }
    .zoom-view img { max-width:90%; max-height:70vh; transform-origin:center; -webkit-user-drag:none; user-select:none; }
    .zoom-controls { display:flex; justify-content:center; }
    .stats,.debug,.fallback { position:absolute; z-index:3; color:#222; background:rgba(255,255,255,.95); padding:8px; font:12px/1.5 sans-serif; }
    .stats { top:8px; left:8px; pointer-events:none; } .debug { right:8px; top:55px; max-width:70%; } .fallback { inset:0; display:grid; place-content:center; text-align:center; font-size:16px; }
    @media(max-width:600px) { .hud-header { top:12px; left:16px; } .wordmark { font-size:11px; } .map-wrap { top:12px; right:16px; } .map-wrap canvas { width:58px; height:58px; } .controls { left:8px; bottom:8px; max-width:calc(100% - 84px); flex-wrap:wrap; } .hud:not(.focused) .primary, .hud:not(.focused) .hud-header, .hud:not(.focused) .index { display:none; } .mobile-actions { display:flex; } .desktop-tour { display:none; } .hud button { min-width:40px; min-height:40px; padding:4px 6px; } .index { right:16px; bottom:16px; } .index > span { font-size:28px; font-weight:200; } .work-info { left:16px; bottom:124px; max-width:65%; } .profile { right:16px; top:80px; } }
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
  readonly edgeFinishes: EdgeFinish[] = ['glass', 'matte'];
  readonly edgeFinish = signal<EdgeFinish>(this.debug && new URLSearchParams(window.location.search).get('edges') === 'matte' ? 'matte' : 'glass');
  readonly layouts = [{ key: 'winding' as const, label: 'S: 奥行き' }, ...(Object.keys(LAYOUTS) as LayoutName[]).map(key => ({ key, label: LAYOUTS[key].label }))];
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
    this.engine.setZoomListener(() => this.openZoom());
    queueMicrotask(() => this.quality.set(this.engine!.initialQuality));
    window.addEventListener('keydown', event => {
      this.wake();
      if (event.key === 'Escape' && this.zoomUrl()) this.closeZoom();
      if (event.key === 'Enter' && this.position() && !this.zoomUrl()) {
        if (event.target instanceof HTMLElement && /^(INPUT|TEXTAREA|BUTTON|A|SELECT)$/.test(event.target.tagName)) return;
        event.preventDefault();
        this.openZoom();
      }
    }, { signal: this.activity.signal });
    this.wake();
  }
  wake(): void { this.idle.set(false); clearTimeout(this.timer); this.timer = setTimeout(() => this.idle.set(true), 4000); }
  setQuality(value: string): void { if (value === 'high' || value === 'standard' || value === 'low') { this.quality.set(value); this.engine?.setQuality(value); } }
  setEdgeFinish(value: string): void { if (value === 'glass' || value === 'matte') { this.edgeFinish.set(value); this.engine?.setEdgeFinish(value); } }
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
