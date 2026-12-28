import { AfterViewInit, Component, ElementRef, OnDestroy, signal, ViewChild } from '@angular/core';
import { RouterLink } from '@angular/router';
import { LAYOUTS, LayoutName } from './layouts';
import { Quality } from './environment';
import { WhiteboxEngine } from './whitebox-engine';
import { EdgeFinish } from './board-finish';
import { selectedIndexLabel } from './hud-index';
import { LOD_TRIALS, type LodTrial } from './artwork-lod';
import type { PerfSnapshot } from './perf-meter';

@Component({
  selector: 'app-whitebox',
  imports: [RouterLink],
  template: `
    <main #container class="whitebox" (pointermove)="wake()" (pointerdown)="engage()" (keydown)="engage()" aria-label="3Dギャラリー">
      @if (unsupported()) {
        <div class="fallback"><p>この環境では WebGL2 を利用できません。</p><a routerLink="/">現行ギャラリーへ</a></div>
      } @else {
        <div #stats class="stats" [hidden]="!debug" aria-label="描画情報">描画を準備中…</div>
        <div class="hud" [class.idle]="idle()" [class.open]="profileOpen()" [class.focused]="position() > 0">
          <header class="hud-header">
            <div class="wordmark"><span>MGK</span><span class="wordmark-rest">// PORTFOLIO</span></div>
            @if (position()) { <button type="button" class="pill back" (click)="command('release')">← BACK</button> }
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
                <button type="button" class="pill" (click)="command('previous')" aria-label="前の作品">‹ <span>PREV</span></button>
                <button type="button" class="pill" (click)="command('next')" aria-label="次の作品"><span>NEXT</span> ›</button>
                <button type="button" class="zoom-access" (click)="openZoom()" aria-label="Enlarge image">ZOOM</button>
              }
              @if (!position()) {
                <button type="button" class="pill" (click)="touring() ? stopTour() : startTour()">{{ touring() ? '■ STOP' : '▶ TOUR' }}</button>
                <button type="button" class="pill" (click)="profileOpen.set(!profileOpen())" [attr.aria-expanded]="profileOpen()">ABOUT</button>
              }
            </div>
          </nav>
          @if (indexLabel()) {
            <div class="index" aria-live="polite"><span>{{ position() < 10 ? '0' + position() : position() }}</span> / {{ total() }}</div>
          }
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
            <label>ゆらぎ <select #v (change)="setVariation(v.value)"><option value="1">あり</option><option value="0">なし</option></select></label><label>配置 <select #l (change)="setLayout(l.value)">@for (option of layouts; track option.key) { <option [value]="option.key">{{ option.label }}</option> }</select></label>
            <label>縁 <select #e [value]="edgeFinish()" (change)="setEdgeFinish(e.value)"><option value="glass">glass</option><option value="matte">matte</option></select></label>
            <label>空間 <select [value]="spaceTrial()" (change)="setSpaceTrial($any($event.target).value)">@for (option of spaceTrials; track option.key) { <option [value]="option.key">{{ option.label }}</option> }</select></label>
            <label>点数 <select [value]="debugCount()" (change)="setDebugCount($any($event.target).value)"><option value="9">9</option><option value="13">13</option><option value="17">17</option><option value="30">30</option></select></label>
            <label>水面 <select [value]="waterTrial()" (change)="setWaterTrial($any($event.target).value)">@for (option of waterTrials; track option.key) { <option [value]="option.key">{{ option.label }}</option> }</select></label>
            <label>画像 <select [value]="lodTrial()" (change)="setLodTrial($any($event.target).value)">@for (option of lodTrials; track option.key) { <option [value]="option.key">{{ option.label }}</option> }</select></label>
            <button type="button" (click)="startMeasure()" [disabled]="measuring()">{{ measuring() ? '計測中…' : '30秒計測' }}</button>
            <button type="button" (click)="touring() ? stopTour() : startTour()">ツアー開始・停止</button><button type="button" (click)="command('previous')">前の作品</button><button type="button" (click)="command('next')">次の作品</button><button type="button" (click)="command('release')">フォーカス解除</button><span>WASD / Q・E / ドラッグ</span>
            @if (perfResult(); as perf) {
              <div class="perf" aria-live="polite">{{ perf.failed ? '計測失敗: ' + (perf.failReason ?? 'unknown') : '正式計測' }} {{ (perf.foregroundMs / 1000).toFixed(1) }}s前景 / wall {{ (perf.wallMs / 1000).toFixed(1) }}s / 平均 {{ perf.meanFps?.toFixed(1) ?? '—' }} FPS / 中央 {{ perf.medianFps?.toFixed(1) ?? '—' }} FPS / p95 {{ perf.p95FrameMs?.toFixed(1) ?? '—' }} ms / stall {{ perf.stallFrames }} / draws {{ perf.drawCalls ?? '—' }} / textures {{ perf.textures ?? '—' }}（個数） / 除外 hidden {{ perf.excludedHidden }} resume {{ perf.excludedResume }}。画像容量は概算。</div>
            }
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
    .hud button.pill { position:relative; z-index:0; color:#2a3338; background:transparent; border:0; padding:0 11px; }
    .hud button.pill::before { content:""; position:absolute; z-index:-1; left:0; right:0; top:50%; height:29px; transform:translateY(-50%); border:1px solid rgba(42,51,56,.22); border-radius:5px; background:rgba(255,255,255,.22); backdrop-filter:blur(8px); -webkit-backdrop-filter:blur(8px); pointer-events:none; }
    .hud button.pill:hover { text-decoration:none; }
    .hud button.pill:hover::before { background:rgba(255,255,255,.36); }
    .hud-header { position:absolute; top:20px; left:24px; display:grid; justify-items:start; gap:6px; }
    .wordmark { display:flex; align-items:baseline; gap:.45em; font-size:13px; font-weight:600; letter-spacing:.06em; }
    .wordmark-rest { font-size:11px; font-weight:600; color:rgba(29,48,57,.58); letter-spacing:.08em; }
    .back { margin-left:0; }
    .map-wrap { position:absolute; top:20px; right:24px; } .map-wrap canvas { display:block; width:80px; height:80px; }
    .profile { position:absolute; right:24px; top:112px; display:flex; gap:12px; width:min(300px,calc(100% - 48px)); padding:12px; border-left:1px solid currentColor; background:var(--surface); font-size:12px; }
    .profile img { width:48px; height:48px; object-fit:cover; border-radius:50%; }
    .profile p { margin:5px 0 8px; } .profile a { color:inherit; margin-right:12px; }
    .work-info { position:absolute; left:24px; bottom:76px; display:grid; gap:2px; max-width:30%; } .work-info strong { font-size:14px; } .work-info span { font-size:10px; text-transform:uppercase; }
    .controls { position:absolute; left:16px; bottom:16px; display:flex; gap:3px; align-items:end; }
    .row { display:flex; align-items:center; flex-wrap:wrap; gap:1px; } .row > span { padding:5px 8px; font-size:10px; }
    .index { position:absolute; right:24px; bottom:24px; text-align:right; font-size:13px; } .index > span { font-size:36px; font-weight:200; }
    .zoom-access { position:absolute; width:1px; height:1px; padding:0; min-width:0; min-height:0; overflow:hidden; clip-path:inset(50%); }
    .zoom-access:focus-visible { position:static; width:auto; height:auto; clip-path:none; overflow:visible; min-width:40px; min-height:40px; padding:5px 8px; }
    .zoom { position:absolute; inset:0; z-index:5; background:rgba(10,16,20,.95); display:grid; grid-template-rows:auto 1fr auto; color:white; }
    .zoom button { justify-self:end; margin:12px; padding:10px; }
    .zoom-view { overflow:auto; display:grid; place-items:center; touch-action:none; }
    .zoom-view img { max-width:90%; max-height:70vh; transform-origin:center; -webkit-user-drag:none; user-select:none; }
    .zoom-controls { display:flex; justify-content:center; }
    .stats,.debug,.fallback { position:absolute; z-index:3; color:#222; background:rgba(255,255,255,.95); padding:8px; font:12px/1.5 sans-serif; }
    .stats { top:8px; left:8px; pointer-events:none; } .debug { right:8px; top:55px; max-width:70%; } .fallback { inset:0; display:grid; place-content:center; text-align:center; font-size:16px; }
    @media(max-width:600px) { .hud-header { top:12px; left:16px; } .wordmark { font-size:11px; } .wordmark-rest { font-size:9px; } .map-wrap { top:12px; right:16px; } .map-wrap canvas { width:58px; height:58px; } .controls { left:8px; bottom:8px; max-width:calc(100% - 84px); flex-wrap:wrap; } .hud button { min-width:40px; min-height:40px; padding:4px 6px; } .hud button.pill { padding:0 11px; } .index { right:16px; bottom:16px; } .index > span { font-size:28px; font-weight:200; } .work-info { left:16px; bottom:68px; max-width:65%; } .profile { right:16px; top:80px; } }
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
  readonly layout = signal<LayoutName | 'winding'>('winding');
  readonly touring = signal(false);
  readonly profileOpen = signal(false);
  readonly idle = signal(false);
  readonly position = signal(0);
  readonly total = signal(13);
  readonly title = signal('');
  readonly kind = signal('');
  readonly debug = new URLSearchParams(window.location.search).get('debug') === '1';
  indexLabel(): string | null { return selectedIndexLabel(this.position(), this.total()); }
  readonly edgeFinish = signal<EdgeFinish>(this.debug && new URLSearchParams(window.location.search).get('edges') === 'matte' ? 'matte' : 'glass');
  readonly layouts = [{ key: 'winding' as const, label: 'S: 奥行き' }, ...(Object.keys(LAYOUTS) as LayoutName[]).map(key => ({ key, label: LAYOUTS[key].label }))];
  readonly spaceTrial = signal('current');
  readonly debugCount = signal('13');
  readonly waterTrial = signal('current');
  readonly lodTrial = signal<LodTrial>('baseline');
  readonly lodTrials = LOD_TRIALS;
  readonly measuring = signal(false);
  readonly perfResult = signal<PerfSnapshot | null>(null);
  readonly waterTrials = [
    { key: 'current', label: '現行' },
    { key: 'ripple', label: '試作: さざ波' },
    { key: 'depth', label: '試作: 奥行き' },
    { key: 'floor', label: '試作: 細波と床' },
  ];
  readonly spaceTrials = [
    { key: 'current', label: '現行' },
    { key: 'camera', label: '試作: 入口カメラ' },
    { key: 'field', label: '試作: 入口の中景' },
    { key: 'mist', label: '試作: 霧の曲線' },
    { key: 'arc', label: '試作: 弧の配置' },
    { key: 'focus', label: '試作: 詳細の周囲' },
    { key: 'arcfocus', label: '試作: 弧と詳細' },
  ];
  private timer?: ReturnType<typeof setTimeout>;
  private readonly activity = new AbortController();
  private engine?: WhiteboxEngine;

  ngAfterViewInit(): void {
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('webgl2', { antialias: true, stencil: true });
    if (!context) { queueMicrotask(() => this.unsupported.set(true)); return; }
    this.engine = new WhiteboxEngine(this.container.nativeElement, this.stats!.nativeElement, context, canvas);
    if (this.debug) {
      const engine = this.engine;
      (window as Window & { __galleryDebug?: unknown }).__galleryDebug = {
        focus: (index: number) => engine.focusWork(index),
        snapshot: () => engine.getLayoutSnapshot(),
        ripple: () => engine.getRippleSnapshot(),
        settled: () => engine.isFocusSettled(),
        lod: () => engine.getLodSnapshot(),
        setLod: (trial: LodTrial) => engine.setLodTrial(trial),
        measure: (durationMs = 30000) => engine.startPerfMeasure(durationMs),
        perf: () => engine.getPerfSnapshot(),
      };
    }
    this.engine.setMap(this.map!.nativeElement);
    this.engine.setTourListener(active => this.touring.set(active));
    this.engine.setSelectionListener((position, total, title, kind) => { this.position.set(position); this.total.set(total); this.title.set(title); this.kind.set(kind); if (position) this.profileOpen.set(false); });
    this.engine.setZoomListener(() => this.openZoom());
    queueMicrotask(() => { this.quality.set(this.engine!.initialQuality); this.spaceTrial.set(this.engine!.getSpaceTrial()); this.waterTrial.set(this.engine!.getWaterTrial()); this.lodTrial.set(this.engine!.getLodTrial()); this.debugCount.set(String(this.engine!.getDebugCount())); });
    window.addEventListener('keydown', event => {
      this.engage();
      if (event.key === 'Escape' && this.zoomUrl()) this.closeZoom();
      if (event.key === 'Enter' && this.position() && !this.zoomUrl()) {
        if (event.target instanceof HTMLElement && /^(INPUT|TEXTAREA|BUTTON|A|SELECT)$/.test(event.target.tagName)) return;
        event.preventDefault();
        this.openZoom();
      }
    }, { signal: this.activity.signal });
  }
  private engaged = false;
  engage(): void { this.engaged = true; this.wake(); }
  wake(): void { if (!this.engaged) return; this.idle.set(false); clearTimeout(this.timer); this.timer = setTimeout(() => this.idle.set(true), 4000); }
  setQuality(value: string): void { if (value === 'high' || value === 'standard' || value === 'low') { this.quality.set(value); this.engine?.setQuality(value); } }
  setEdgeFinish(value: string): void { if (value === 'glass' || value === 'matte') { this.edgeFinish.set(value); this.engine?.setEdgeFinish(value); } }
  setLayout(value: string): void { if (value === 'winding' || value in LAYOUTS) { this.layout.set(value as LayoutName | 'winding'); this.engine?.setLayout(value as LayoutName | 'winding'); } }
  setVariation(value: string): void { this.engine?.setVariation(Number(value)); }
  setSpaceTrial(value: string): void {
    if (value === 'current' || value === 'camera' || value === 'field' || value === 'mist' || value === 'arc' || value === 'focus' || value === 'arcfocus') {
      this.spaceTrial.set(value);
      this.engine?.setSpaceTrial(value);
    }
  }
  setDebugCount(value: string): void {
    if (value === '9' || value === '13' || value === '17' || value === '30') {
      this.debugCount.set(value);
      this.engine?.setDebugCount(Number(value));
    }
  }
  setWaterTrial(value: string): void {
    if (value === 'current' || value === 'ripple' || value === 'depth' || value === 'floor') {
      this.waterTrial.set(value);
      this.engine?.setWaterTrial(value);
    }
  }
  setLodTrial(value: string): void {
    if (value === 'baseline' || value === 'adaptive' || value === '512' || value === '1024' || value === 'original') {
      this.lodTrial.set(value);
      this.engine?.setLodTrial(value);
    }
  }
  startMeasure(): void {
    if (!this.engine || this.measuring()) return;
    this.measuring.set(true);
    this.engine.startPerfMeasure(30000).then(result => {
      this.perfResult.set(result);
      this.measuring.set(false);
    }).catch(() => {
      this.perfResult.set({
        running: false, failed: true, failReason: 'measure-error', durationMs: 30000, foregroundMs: 0, wallMs: 0,
        frames: 0, stallFrames: 0, stallMs: 0, excludedHidden: 0, excludedResume: 0, meanFps: null, medianFps: null,
        p95FrameMs: null, drawCalls: null, textures: null, note: '計測失敗',
      });
      this.measuring.set(false);
    });
  }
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
  command(type: 'next' | 'previous' | 'release'): void { this.engine?.command({ type }); }
  ngOnDestroy(): void { this.activity.abort(); clearTimeout(this.timer); this.engine?.cancelPerfMeasure('left'); this.engine?.dispose(); }
}
