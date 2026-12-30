import { afterNextRender, AfterViewInit, Component, ElementRef, inject, Injector, OnDestroy, signal, ViewChild } from '@angular/core';
import { RouterLink } from '@angular/router';
import { LAYOUTS, LayoutName } from './layouts';
import { parseDustTrial, parseWalkRippleTrial, parseWaterLook } from './water-trial';
import { Quality } from './environment';
import { WhiteboxEngine } from './whitebox-engine';
import { EdgeFinish } from './board-finish';
import { isUsableMoviePoster, LOD_TRIALS, nextMoviePosterFallback, type LodTrial } from './artwork-lod';
import type { PerfSnapshot } from './perf-meter';
import { hudTrialClass, parseHudTrial, type HudTrial } from './hud-trial';
import { parseBackTrial, parseTourEndTrial, parseUiStateTrial, parseZoomHint, type BackTrial, type TourEndTrial, type UiStateTrial } from './ui-state-trial';
import { mapAriaLabel } from './map-draw';
import { guidePresenceEnabled } from './guide-review-placement';
import { canShowPlayAffordance, initialVideoUiState, isVideoViewing, parseVideoTrial, reduceVideoUi, VIDEO_MOCK_NOTE, videoFocusSelector, type VideoTrial, type VideoUiState } from './video-ui';
import { avoidHudOverlap, fitFacingPlayer, letterbox16x9, type ScreenRect } from './video-projection';

@Component({
  selector: 'app-whitebox',
  imports: [RouterLink],
  template: `
    <main #container class="whitebox" [class.video-viewing]="videoViewing()" [class.video-nav-ready]="showNavPlay()" (pointermove)="wake()" (pointerdown)="engage()" (keydown)="engage()" aria-label="3Dギャラリー">
      @if (unsupported()) {
        <div class="fallback"><p>この環境では WebGL2 を利用できません。</p><a routerLink="/">現行ギャラリーへ</a></div>
      } @else {
        <div #stats class="stats" [hidden]="!debug || hidePanel || clearZoomOpen()" aria-label="描画情報">描画を準備中…</div>
        <div class="hud" [class.idle]="idle() && !touring()" [class.open]="profileOpen()" [class.focused]="position() > 0" [class.touring]="touring()" [class.zoom-open]="clearZoomOpen()" [class.hud-trial-frame]="trialHudClass() === 'hud-trial-frame'" [class.hud-trial-bracket]="trialHudClass() === 'hud-trial-bracket'" [attr.inert]="clearZoomOpen() ? '' : null">
          <header class="hud-header">
            <div class="wordmark"><span>MGK</span><span class="wordmark-rest">// PORTFOLIO</span>
              @if (guidePresence) {
                <button type="button" class="guide-profile-access" (click)="toggleGuideProfile()"
                  aria-label="代理ちゃんのプロフィール" aria-controls="guide-profile" [attr.aria-expanded]="profileOpen()">代理ちゃん</button>
              }
            </div>
            @if (position()) { <button type="button" class="stage-close" (click)="command('release')" aria-label="詳細を閉じる"><span class="hud-label">CLOSE</span></button> }
            @else if (nearRetreat() && !target() && !profileOpen()) {
              <button type="button" class="stage-close" (click)="backAway()" aria-label="作品から少し離れる"><span class="hud-label">少し離れる</span></button>
            }
          </header>
          <div class="map-wrap" [class.map-clear]="uiState() === 'clear'">
            <canvas #map width="100" height="100" [attr.aria-label]="mapLabel()"></canvas>
          </div>
          @if (profileOpen()) {
            <section class="profile" id="guide-profile" aria-label="プロフィール">
              <img src="img/icon.png" alt="MGKのアイコン">
              <div><strong>MGK</strong>
                @if (guidePresence) {
                  <button class="guide-profile-close" type="button" (click)="toggleGuideProfile()" aria-label="プロフィールを閉じる">閉じる</button>
                }
                <p>X(Twitter)では主に実況者のファンアートを描いたり、動画を制作したりしています。</p>
                <a href="https://x.com/KMG__mgk" target="_blank" rel="noopener noreferrer">X(Twitter)</a><a href="https://www.youtube.com/@mgk9472" target="_blank" rel="noopener noreferrer">YouTube</a><br><a routerLink="/">現行ギャラリーへ</a></div>
            </section>
          }
          @if (position()) {
            <div class="work-info" aria-live="polite">
              <div class="index"><span>{{ position() < 10 ? '0' + position() : position() }}</span> / {{ total() }}</div>
              <div class="work-title"><strong>{{ title() }}</strong><span>{{ kind() }}</span></div>
            </div>
          }
          <nav class="controls" aria-label="ギャラリー操作">
            <div class="row primary">
              <button type="button" class="pill tour" (click)="touring() ? stopTour() : startTour()"><span class="hud-label">{{ touring() ? '■ STOP' : '▶ TOUR' }}</span></button>
              @if (position()) {
                <button type="button" class="pill" (click)="command('previous')" aria-label="前の作品"><span class="hud-label">‹ PREV</span></button>
                <button type="button" class="pill" (click)="command('next')" aria-label="次の作品"><span class="hud-label">NEXT ›</span></button>
                @if (showNavPlay()) {
                  <button #videoPlay type="button" class="video-play video-play-nav" (click)="openVideoMock($event)" aria-label="動画を再生">
                    <span class="hud-label">▶ PLAY</span>
                  </button>
                }
                @if (position()) {
                  <button type="button" class="zoom-access" (click)="openZoom($event)" aria-label="Enlarge image">ZOOM</button>
                }
              }
              @if (!guidePresence && !target() && !touring()) {
                <button type="button" class="pill about" (click)="profileOpen.set(!profileOpen())" [attr.aria-expanded]="profileOpen()"><span class="hud-label">ABOUT</span></button>
              }
            </div>
          </nav>
        </div>
        @if (showCenterPlay()) {
          <button #videoPlay type="button" class="video-play" [attr.inert]="clearZoomOpen() ? '' : null" [style.left.px]="playLeft()" [style.top.px]="playTop()" (click)="openVideoMock($event)" aria-label="動画を再生">
            <span class="video-play-ring">▶</span>
          </button>
        }
        @if (videoViewing()) {
          <div class="video-stage" role="dialog" aria-modal="true" aria-label="動画の視聴面">
            <button type="button" class="video-dim" tabindex="-1" (click)="closeVideoMock()" aria-label="視聴面を閉じる"></button>
            <p class="video-mock-note">{{ videoMockNote }}</p>
            <button #videoClose type="button" class="video-close" (click)="closeVideoMock()">閉じる</button>
            <div class="video-player" [style.left.px]="playerRect().left" [style.top.px]="playerRect().top" [style.width.px]="playerRect().width" [style.height.px]="playerRect().height">
              <div class="video-picture" [style.width.px]="pictureRect().width" [style.height.px]="pictureRect().height">
                @if (videoPoster()) { <img [src]="videoPoster()" alt="選択中の動画ポスター" (load)="onVideoPosterLoad($event)" (error)="fallbackVideoPoster()"> }
              </div>
            </div>
          </div>
        }
        @if (zoomUrl()) {
          @if (uiState() === 'clear') {
            <div #zoomDialog class="zoom zoom-clear" role="dialog" aria-modal="true" aria-label="画像の拡大" tabindex="-1">
              <button #zoomClose type="button" class="zoom-close stage-close" (click)="closeZoom()" aria-label="閉じる / CLOSE"><span class="hud-label">CLOSE</span></button>
              <div #zoomView class="zoom-view" [class.zoomed]="zoomScale() > 1" [class.grabbing]="zoomGrabbing()" (wheel)="zoomWheel($event)" (pointerdown)="zoomPointerDown($event)" (pointermove)="zoomPointerMove($event)" (pointerup)="zoomPointerUp($event)" (pointercancel)="zoomPointerUp($event)" (lostpointercapture)="zoomPointerUp($event)" (dblclick)="zoomDoubleClick($event)">
                <img [src]="zoomUrl()" alt="選択中の作品" draggable="false" [style.transform]="'translate(' + zoomX() + 'px,' + zoomY() + 'px) scale(' + zoomScale() + ')' " (load)="onZoomPosterLoad($event)" (error)="fallbackZoomPoster()">
              </div>
              @if (zoomHint) { <p class="zoom-hint">ホイール、ピンチ、ダブルクリックで拡大できます</p> }
              <div class="zoom-keys">
                <button type="button" (click)="nudgeZoom(-0.5)">縮小</button>
                <button type="button" (click)="nudgeZoom(0.5)">拡大</button>
              </div>
            </div>
          } @else {
            <div class="zoom" role="dialog" aria-modal="true" aria-label="画像の拡大">
              <button type="button" (click)="closeZoom()">閉じる</button>
              <div class="zoom-view" (wheel)="zoomWheel($event)" (pointerdown)="zoomPointerDown($event)" (pointermove)="zoomPointerMove($event)" (pointerup)="zoomPointerUp($event)" (pointercancel)="zoomPointerUp($event)" (dblclick)="zoomScale.set(zoomScale() > 1 ? 1 : 2)">
                <img [src]="zoomUrl()" alt="選択中の作品" draggable="false" [style.transform]="'translate(' + zoomX() + 'px,' + zoomY() + 'px) scale(' + zoomScale() + ')' " (load)="onZoomPosterLoad($event)" (error)="fallbackZoomPoster()">
              </div>
              <div class="zoom-controls"><button type="button" (click)="zoomScale.set(Math.max(1, zoomScale() - 0.5))">縮小</button><button type="button" (click)="zoomScale.set(Math.min(4, zoomScale() + 0.5))">拡大</button></div>
            </div>
          }
        }
        @if (debug && !hidePanel) {
          <div class="debug" [hidden]="clearZoomOpen()" [attr.inert]="clearZoomOpen() ? '' : null" aria-label="操作検証">
            <label>品質 <select #q [value]="quality()" (change)="setQuality(q.value)"><option value="high">High</option><option value="standard">Standard</option><option value="low">Low</option></select></label>
            <label>ゆらぎ <select #v (change)="setVariation(v.value)"><option value="1">あり</option><option value="0">なし</option></select></label><label>配置 <select #l (change)="setLayout(l.value)">@for (option of layouts; track option.key) { <option [value]="option.key">{{ option.label }}</option> }</select></label>
            <label>縁 <select #e [value]="edgeFinish()" (change)="setEdgeFinish(e.value)"><option value="glass">glass</option><option value="matte">matte</option></select></label>
            <label>空間 <select [value]="spaceTrial()" (change)="setSpaceTrial($any($event.target).value)">@for (option of spaceTrials; track option.key) { <option [value]="option.key">{{ option.label }}</option> }</select></label>
            <label>点数 <select [value]="debugCount()" (change)="setDebugCount($any($event.target).value)"><option value="9">9</option><option value="13">13</option><option value="17">17</option><option value="30">30</option></select></label>
            <label>水面 <select [value]="waterTrial()" (change)="setWaterTrial($any($event.target).value)">@for (option of waterTrials; track option.key) { <option [value]="option.key">{{ option.label }}</option> }</select></label>
            <label>水面動き <select [value]="waterMotion()" (change)="setWaterMotion($any($event.target).value)">@for (option of waterMotions; track option.key) { <option [value]="option.key">{{ option.label }}</option> }</select></label>
            <label>反射 <select [value]="waterLook()" (change)="setWaterLook($any($event.target).value)">@for (option of waterLooks; track option.key) { <option [value]="option.key">{{ option.label }}</option> }</select></label>
            <label>粒子 <select [value]="dustTrial()" (change)="setDustTrial($any($event.target).value)">@for (option of dustTrials; track option.key) { <option [value]="option.key">{{ option.label }}</option> }</select></label>
            <label>波紋 <select [value]="walkRippleTrial()" (change)="setWalkRippleTrial($any($event.target).value)">@for (option of walkRippleTrials; track option.key) { <option [value]="option.key">{{ option.label }}</option> }</select></label>
            <label>移動 <select [value]="moveTrial()" (change)="setMoveTrial($any($event.target).value)">@for (option of moveTrials; track option.key) { <option [value]="option.key">{{ option.label }}</option> }</select></label>
            <label>画像 <select [value]="lodTrial()" (change)="setLodTrial($any($event.target).value)">@for (option of lodTrials; track option.key) { <option [value]="option.key">{{ option.label }}</option> }</select></label>
            <button type="button" (click)="startMeasure()" [disabled]="measuring()">{{ measuring() ? '計測中…' : '30秒計測' }}</button>
            <label>HUD <select [value]="hudTrial()" (change)="setHudTrial($any($event.target).value)">@for (option of hudTrials; track option.key) { <option [value]="option.key">{{ option.label }}</option> }</select></label>
            <label>UI <select [value]="uiState()" (change)="setUiState($any($event.target).value)"><option value="current">現行</option><option value="clear">既定: clear</option></select></label>
            <label>BACK <select [value]="backTrial()" (change)="setBackTrial($any($event.target).value)"><option value="pull">引き</option><option value="tone">周辺トーン</option></select></label>
            <label>ツアー終端 <select [value]="tourEnd()" (change)="setTourEnd($any($event.target).value)"><option value="last">最後まで</option><option value="loop">1周</option></select></label>
            <label>動画 <select [value]="videoTrial()" (change)="setVideoTrial($any($event.target).value)">@for (option of videoTrials; track option.key) { <option [value]="option.key">{{ option.label }}</option> }</select></label>
            <button type="button" (click)="touring() ? stopTour() : startTour()">ツアー開始・停止</button><button type="button" (click)="command('previous')">前の作品</button><button type="button" (click)="command('next')">次の作品</button><button type="button" (click)="command('release')">フォーカス解除</button><span>WASD / Q・E / ドラッグ</span>
            @if (perfResult(); as perf) {
              <div class="perf" aria-live="polite">{{ perf.failed ? '計測失敗: ' + (perf.failReason ?? 'unknown') : '正式計測' }} {{ (perf.foregroundMs / 1000).toFixed(1) }}s前景 / wall {{ (perf.wallMs / 1000).toFixed(1) }}s / 平均 {{ perf.meanFps?.toFixed(1) ?? '—' }} FPS / 中央 {{ perf.medianFps?.toFixed(1) ?? '—' }} FPS / p95 {{ perf.p95FrameMs?.toFixed(1) ?? '—' }} ms / stall {{ perf.stallFrames }} / draws {{ perf.drawCalls ?? '—' }} / textures {{ perf.textures ?? '—' }}（個数） / 除外 hidden {{ perf.excludedHidden }} resume {{ perf.excludedResume }}。画像容量は概算。</div>
            }
          </div>
        }
      }
    </main>
  `,
  styleUrls: ['./hud-trial.css', './video-ui.css'],
  styles: `
    .whitebox { position:fixed; inset:0; overflow:hidden; background:#eee; --ink:#1d3039; --surface:rgba(245,249,250,.94); }
    .whitebox > canvas { display:block; width:100%; height:100%; touch-action:none; }
    .hud { position:absolute; inset:0; z-index:1; color:var(--ink); pointer-events:none; font-size:11px; line-height:1.4; letter-spacing:.035em; transition:opacity .8s ease; }
    .hud.idle:not(:focus-within):not(.open) { opacity:.2; }
    .hud button,.hud a,.profile { pointer-events:auto; }
    .hud button { color:inherit; font:inherit; letter-spacing:inherit; background:transparent; border:0; min-height:40px; min-width:40px; padding:5px 8px; cursor:pointer; }
    .hud button[aria-pressed=true] { text-decoration:underline; text-underline-offset:4px; }
    .hud button:focus-visible,.hud a:focus-visible { outline:2px solid currentColor; outline-offset:2px; }
    .hud button.pill { position:relative; z-index:0; color:#2a3338; background:transparent; border:0; padding:0 11px; }
    .hud button.pill::before { content:""; position:absolute; z-index:-1; left:0; right:0; top:50%; height:29px; transform:translateY(-50%); border:1px solid rgba(42,51,56,.22); border-radius:5px; background:rgba(255,255,255,.22); backdrop-filter:blur(8px); -webkit-backdrop-filter:blur(8px); pointer-events:none; }
    @media (hover:hover) and (pointer:fine) {
      .hud button:not(.pill):hover { text-decoration:underline; text-underline-offset:4px; }
      .hud button.pill:hover::before { background:rgba(255,255,255,.36); }
    }
    .hud-header { position:absolute; top:20px; left:24px; display:grid; justify-items:start; gap:6px; }
    .wordmark { display:flex; align-items:baseline; gap:.45em; font-size:13px; font-weight:600; letter-spacing:.06em; }
    .wordmark-rest { font-size:11px; font-weight:600; color:rgba(29,48,57,.58); letter-spacing:.08em; }
    .whitebox { --close-top:48px; --close-left:24px; }
    .stage-close { position:absolute; top:var(--close-top); left:var(--close-left); width:82px; min-height:44px; white-space:nowrap; z-index:1; }
    .hud-header .stage-close { top:calc(var(--close-top) - 20px); left:0; }
    .hud .stage-close { min-height:44px; }
    .map-wrap { position:absolute; top:20px; right:24px; } .map-wrap canvas { display:block; width:80px; height:80px; }
    /* Preserve the minimap's clearance from the guide's world-space poses. */
    .map-clear { padding-bottom:12px; }
    .map-clear canvas { width:88px; height:88px; }
    .profile { position:absolute; right:24px; top:112px; display:flex; gap:12px; width:min(300px,calc(100% - 48px)); padding:12px; border-left:1px solid currentColor; background:var(--surface); font-size:12px; }
    .profile img { width:48px; height:48px; object-fit:cover; border-radius:50%; }
    .profile p { margin:5px 0 8px; } .profile a { color:inherit; margin-right:12px; }
    .work-info { position:absolute; left:24px; bottom:76px; display:flex; align-items:center; gap:12px; max-width:calc(100% - 48px); } .work-title { display:grid; gap:2px; min-width:0; overflow-wrap:anywhere; } .work-info strong { font-size:14px; } .work-title span { font-size:10px; text-transform:uppercase; }
    .controls { position:absolute; left:16px; bottom:16px; display:flex; gap:3px; align-items:end; }
    .row { display:flex; align-items:center; flex-wrap:wrap; gap:1px; } .row > span { padding:5px 8px; font-size:10px; }
    .index { flex:none; font-size:12px; font-variant-numeric:tabular-nums; white-space:nowrap; } .index > span { font-size:36px; font-weight:200; }
    .zoom-access { position:absolute; width:1px; height:1px; padding:0; min-width:0; min-height:0; overflow:hidden; clip-path:inset(50%); }
    .zoom-access:focus-visible { position:static; width:auto; height:auto; clip-path:none; overflow:visible; min-width:40px; min-height:40px; padding:5px 8px; }
    .zoom { position:absolute; inset:0; z-index:5; background:rgba(10,16,20,.95); display:grid; grid-template-rows:auto 1fr auto; color:white; }
    .zoom button { justify-self:end; margin:12px; padding:10px; }
    .zoom-view { overflow:auto; display:grid; place-items:center; touch-action:none; }
    .zoom-view img { max-width:90%; max-height:70vh; transform-origin:center; -webkit-user-drag:none; user-select:none; }
    .zoom-controls { display:flex; justify-content:center; }
    .zoom-clear { background:#0a1014; outline:none; grid-template-rows:minmax(0,1fr) auto auto; }
    .zoom-clear .zoom-close { margin:0; min-width:44px; min-height:44px; padding:6px 8px; background:transparent; border:0; color:#f4f7f8; cursor:pointer; appearance:none; -webkit-appearance:none; box-shadow:none; }
    .zoom-clear .zoom-close:focus-visible { outline:1px solid rgba(244,247,248,.7); outline-offset:3px; }
    .zoom-clear .zoom-close .hud-label { display:inline-flex; align-items:center; min-height:28px; text-shadow:0 0 1px rgba(10,16,20,.9), 0 0 6px rgba(10,16,20,.7); }
    .zoom-clear .zoom-close .hud-label::before { content:"["; margin-right:.28em; }
    .zoom-clear .zoom-close .hud-label::after { content:"]"; margin-left:.28em; }
    .zoom-clear .zoom-view { min-height:0; overflow:hidden; cursor:zoom-in; }
    .zoom-clear .zoom-view.zoomed { cursor:grab; }
    .zoom-clear .zoom-view.grabbing { cursor:grabbing; }
    .zoom-hint { margin:0; padding:8px 16px 16px; text-align:center; color:rgba(244,247,248,.62); font-size:11px; letter-spacing:.04em; }
    .zoom-keys { position:absolute; width:1px; height:1px; overflow:hidden; clip-path:inset(50%); }
    .zoom-keys:focus-within { position:static; width:auto; height:auto; overflow:visible; clip-path:none; display:flex; justify-content:center; gap:12px; padding:0 0 16px; }
    .zoom-clear .zoom-keys button { margin:0; padding:6px 4px; background:transparent; border:0; color:#f4f7f8; }
    .hud.zoom-open { opacity:0 !important; }
    .stats,.debug,.fallback { position:absolute; z-index:3; color:#222; background:rgba(255,255,255,.95); padding:8px; font:12px/1.5 sans-serif; }
    .stats { top:8px; left:8px; pointer-events:none; } .debug { right:8px; top:55px; max-width:70%; } .fallback { inset:0; display:grid; place-content:center; text-align:center; font-size:16px; }
    .controls .tour { flex:0 0 84px; }
    .controls .row.primary { gap:4px; }
    @media(max-width:600px) {
      .whitebox { --close-top:calc(38px + env(safe-area-inset-top,0px)); --close-left:16px; }
      .hud-header { top:calc(12px + env(safe-area-inset-top,0px)); left:16px; }
      .hud-header .stage-close { top:26px; }
      .wordmark { font-size:11px; } .wordmark-rest { font-size:9px; }
      .map-wrap { top:12px; right:16px; } .map-wrap canvas { width:58px; height:58px; }
      .map-clear canvas { width:68px; height:68px; }
      .controls { left:8px; right:8px; bottom:calc(8px + env(safe-area-inset-bottom,0px)); }
      .hud button { min-width:44px; min-height:44px; padding:4px 6px; }
      .hud button.pill { padding:0 6px; }
      .index > span { font-size:26px; }
      .work-info { left:16px; bottom:calc(60px + env(safe-area-inset-bottom,0px)); max-width:calc(100% - 32px); }
      .video-nav-ready .work-info { bottom:calc(108px + env(safe-area-inset-bottom,0px)); }
      .profile { right:16px; top:80px; }
    }
    @media(max-width:340px) {
      .map-clear { top:calc(12px + env(safe-area-inset-top,0px)); padding-bottom:14px; }
    }

  `,
})
export class Whitebox implements AfterViewInit, OnDestroy {
  @ViewChild('container', { static: true }) private container!: ElementRef<HTMLElement>;
  @ViewChild('stats') private stats?: ElementRef<HTMLElement>;
  @ViewChild('map') private map?: ElementRef<HTMLCanvasElement>;
  @ViewChild('videoPlay') private videoPlay?: ElementRef<HTMLButtonElement>;
  @ViewChild('videoClose') private videoClose?: ElementRef<HTMLButtonElement>;
  @ViewChild('zoomClose') private zoomClose?: ElementRef<HTMLButtonElement>;
  @ViewChild('zoomDialog') private zoomDialog?: ElementRef<HTMLElement>;
  @ViewChild('zoomView') private zoomView?: ElementRef<HTMLElement>;
  readonly unsupported = signal(false);
  readonly zoomUrl = signal<string | null>(null);
  clearZoomOpen(): boolean { return !!this.zoomUrl() && this.uiState() === 'clear'; }
  readonly zoomScale = signal(1);
  readonly zoomX = signal(0);
  readonly zoomY = signal(0);
  private zoomPointers = new Map<number, {x: number; y: number}>();
  private zoomBackdropTap?: { id: number; x: number; y: number };
  readonly nearRetreat = signal(false);
  private zoomPointerType = '';
  private zoomTouchStart?: { x: number; y: number };
  private zoomTap?: { x: number; y: number; time: number };
  private pinchDistance = 0;
  private lastTap = 0;
  readonly zoomGrabbing = signal(false);
  private zoomOpener?: HTMLElement;
  readonly Math = Math;
  readonly quality = signal<Quality>('standard');
  readonly layout = signal<LayoutName | 'winding'>('winding');
  readonly touring = signal(false);
  readonly profileOpen = signal(false);
  readonly guidePresence = guidePresenceEnabled(new URLSearchParams(window.location.search));

  toggleGuideProfile(): void {
    const opening = !this.profileOpen();
    this.profileOpen.set(opening);
    requestAnimationFrame(() => {
      const selector = opening ? '.guide-profile-close' : '.guide-profile-access';
      this.container.nativeElement.querySelector<HTMLElement>(selector)?.focus({ preventScroll: true });
    });
  }
  readonly idle = signal(false);
  readonly target = signal(0);
  readonly position = signal(0);
  readonly total = signal(13);
  readonly title = signal('');
  readonly kind = signal('');
  readonly debug = new URLSearchParams(window.location.search).get('debug') === '1';
  readonly hidePanel = this.debug && new URLSearchParams(window.location.search).get('panel') === '0';
  readonly hudTrial = signal<HudTrial>(parseHudTrial(this.debug, new URLSearchParams(window.location.search).get('hud')));
  readonly hudTrials = [
    { key: 'current' as const, label: '現行' },
    { key: 'frame' as const, label: '試作A: 細枠' },
    { key: 'bracket' as const, label: '試作B: 角括弧' },
  ];
  trialHudClass(): string { return hudTrialClass(this.hudTrial()); }
  readonly videoTrial = signal<VideoTrial>(parseVideoTrial(this.debug, new URLSearchParams(window.location.search).get('video')));
  readonly videoTrials = [
    { key: 'current' as const, label: '現行' },
    { key: 'center' as const, label: '試作: 中央環' },
    { key: 'nav' as const, label: '試作: PLAY' },
  ];
  readonly videoState = signal<VideoUiState>(initialVideoUiState());
  readonly videoPoster = signal<string | null>(null);
  readonly playerRect = signal<ScreenRect>({ left: 0, top: 0, width: 200, height: 200 });
  readonly pictureRect = signal<ScreenRect>({ left: 0, top: 0, width: 200, height: 112 });
  readonly playLeft = signal(0);
  readonly playTop = signal(0);
  readonly videoMockNote = VIDEO_MOCK_NOTE;
  videoViewing(): boolean { return isVideoViewing(this.videoState()); }
  showCenterPlay(): boolean { return this.videoTrial() === 'center' && canShowPlayAffordance(this.videoState()) && !this.videoViewing(); }
  showNavPlay(): boolean { return this.videoTrial() === 'nav' && canShowPlayAffordance(this.videoState()) && !this.videoViewing(); }
  mapLabel(): string { return mapAriaLabel(this.uiState() === 'clear'); }
  readonly edgeFinish = signal<EdgeFinish>(this.debug && new URLSearchParams(window.location.search).get('edges') === 'matte' ? 'matte' : 'glass');
  readonly layouts = [{ key: 'winding' as const, label: 'S: 奥行き' }, ...(Object.keys(LAYOUTS) as LayoutName[]).map(key => ({ key, label: LAYOUTS[key].label }))];
  readonly spaceTrial = signal('current');
  readonly debugCount = signal('13');
  readonly waterTrial = signal('current');
  readonly waterMotion = signal('still');
  readonly waterLook = signal('contact');
  readonly dustTrial = signal('off');
  readonly walkRippleTrial = signal('modest');
  readonly moveTrial = signal('far');
  readonly moveTrials = [
    { key: 'fixed', label: '現行: 1.8秒' },
    { key: 'tour', label: '試作: ツアー徒歩' },
    { key: 'all', label: '試作: 自動移動すべて徒歩' },
    { key: 'compact', label: '試作: ツアー短縮' },
    { key: 'far', label: '既定: 遠距離だけ短縮' },
  ];
  readonly uiState = signal<UiStateTrial>(parseUiStateTrial(this.debug, new URLSearchParams(window.location.search).get('uiState')));
  readonly backTrial = signal<BackTrial>(parseBackTrial(this.debug, this.uiState(), new URLSearchParams(window.location.search).get('back')));
  readonly tourEnd = signal<TourEndTrial>(parseTourEndTrial(this.debug, this.uiState(), new URLSearchParams(window.location.search).get('tourEnd')));
  readonly zoomHint = parseZoomHint(this.debug, this.uiState(), new URLSearchParams(window.location.search).get('hint'));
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
  readonly waterMotions = [
    { key: 'still', label: '現行: 静止' },
    { key: 'drift', label: '試作: ドリフト' },
    { key: 'swell', label: '比較: 水面の陰影' },
    { key: 'swell-refined', label: '比較: 短い反射と水面の陰影' },
    { key: 'swell-visible', label: '比較: 反射の揺れを強く' },
    { key: 'swell-continuous', label: '比較: 連続した水面反射' },
  ];
  readonly waterLooks = [
    { key: 'ghost', label: '現行: 離散タップ' },
    { key: 'melt', label: '試作: 1サンプル溶解' },
    { key: 'soft', label: '試作: 近接カーネル' },
    { key: 'wash', label: '比較: 水面溶解' },
    { key: 'contact', label: '既定: 板直下を保つ (High)' },
  ];
  readonly dustTrials = [
    { key: 'current', label: '現行: 近景と遠景' },
    { key: 'nearoff', label: '試作: 近粒子なし' },
    { key: 'off', label: '既定: 完全なし' },
    { key: 'modest', label: '試作: 控えめ遠景' },
  ];
  readonly walkRippleTrials = [
    { key: 'current', label: '現行: 歩行波紋' },
    { key: 'modest', label: '既定: 控えめ波紋' },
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
  private readonly injector = inject(Injector);
  private engine?: WhiteboxEngine;
  backAway(): void { this.engine?.backAway(); }

  ngAfterViewInit(): void {
    const canvas = document.createElement('canvas');
    if (this.uiState() === 'clear') canvas.tabIndex = -1;
    canvas.addEventListener('pointermove', event => {
      if (this.guidePresence && event.pointerType === 'mouse') {
        const overGuide = this.engine?.isGuideProfileAt(event.clientX, event.clientY);
        canvas.title = overGuide ? '代理ちゃんのプロフィール' : '';
        if (overGuide) { canvas.style.cursor = 'pointer'; return; }
      }
      if (event.pointerType !== 'mouse' || this.uiState() !== 'clear' || !this.engine?.isFocusSettled()) {
        canvas.style.cursor = '';
        return;
      }
      const artwork = this.engine.getFocusedScreenRect();
      const bounds = canvas.getBoundingClientRect();
      const x = event.clientX - bounds.left, y = event.clientY - bounds.top;
      canvas.style.cursor = artwork && x >= artwork.left && x <= artwork.left + artwork.width
        && y >= artwork.top && y <= artwork.top + artwork.height ? 'zoom-in' : '';
    }, { signal: this.activity.signal });
    const context = canvas.getContext('webgl2', { antialias: true, stencil: true });
    if (!context) { queueMicrotask(() => this.unsupported.set(true)); return; }
    this.engine = new WhiteboxEngine(this.container.nativeElement, this.stats!.nativeElement, context, canvas);
    if (this.debug) {
      const engine = this.engine;
      (window as Window & { __galleryDebug?: unknown }).__galleryDebug = {
        focus: (index: number) => engine.focusWork(index),
        snapshot: () => engine.getLayoutSnapshot(),
        route: () => engine.getFocusSnapshot(),
        ripple: () => engine.getRippleSnapshot(),
        water: () => engine.getWaterMotionSnapshot(),
        setQuality: (quality: Quality) => engine.setQuality(quality),
        setWaterLook: (value: string) => this.setWaterLook(parseWaterLook(true, value)),
        setDust: (value: string) => this.setDustTrial(parseDustTrial(true, value)),
        setWalkRipple: (value: string) => this.setWalkRippleTrial(parseWalkRippleTrial(true, value)),
        settled: () => engine.isFocusSettled(),
        lod: () => engine.getLodSnapshot(),
        setLod: (trial: LodTrial) => engine.setLodTrial(trial),
        measure: (durationMs = 30000) => engine.startPerfMeasure(durationMs),
        perf: () => engine.getPerfSnapshot(),
      };
    }
    this.engine.setMap(this.map!.nativeElement);
    this.engine.setTourListener(active => this.touring.set(active));
    this.engine.setSelectionListener((target, position, total, title, kind) => {
      canvas.style.cursor = '';
      this.target.set(target);
      this.position.set(position);
      this.total.set(total);
      this.title.set(title);
      this.kind.set(kind);
      if (target) this.profileOpen.set(false);
      if (position) this.wake();
    });
    this.engine.setZoomListener(() => this.openZoom());
    if (this.guidePresence) this.engine.setGuideProfileListener(() => this.toggleGuideProfile());
    this.engine.setNearRetreatListener(available => this.nearRetreat.set(available));
    this.startVideoUiLoop();
    queueMicrotask(() => {
      const engine = this.engine;
      if (!engine) return;
      this.quality.set(engine.initialQuality);
      this.spaceTrial.set(engine.getSpaceTrial());
      this.waterTrial.set(engine.getWaterTrial());
      this.waterMotion.set(engine.getWaterMotion());
      this.waterLook.set(engine.getWaterLook());
      this.dustTrial.set(engine.getDustTrial());
      this.walkRippleTrial.set(engine.getWalkRippleTrial());
      this.moveTrial.set(engine.getMoveTrial());
      this.lodTrial.set(engine.getLodTrial());
      this.uiState.set(engine.getUiState());
      this.backTrial.set(engine.getBackTrial());
      this.tourEnd.set(engine.getTourEnd());
      this.debugCount.set(String(engine.getDebugCount()));
    });
    window.addEventListener('keydown', event => {
      this.engage();
      if (event.key === 'Escape' && this.guidePresence && this.profileOpen()) { this.toggleGuideProfile(); return; }
      if (event.key === 'Escape' && this.videoViewing()) { this.closeVideoMock(); return; }
      if (event.key === 'Tab' && this.videoViewing()) {
        event.preventDefault();
        this.focusVideoControl(videoFocusSelector(true));
        return;
      }
      if (this.clearZoomOpen()) {
        if (event.key === 'Tab') { event.preventDefault(); this.cycleZoomFocus(event.shiftKey); return; }
        if (event.key === 'Escape') { event.preventDefault(); this.closeZoom(); return; }
        if (event.key === '+' || event.key === '=' || event.key === 'Add') { event.preventDefault(); this.nudgeZoom(0.5); return; }
        if (event.key === '-' || event.key === '_' || event.key === 'Subtract') { event.preventDefault(); this.nudgeZoom(-0.5); return; }
        if (event.key === '0') { event.preventDefault(); this.zoomScale.set(1); this.zoomX.set(0); this.zoomY.set(0); return; }
        if (this.zoomScale() > 1 && ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) {
          event.preventDefault();
          const step = 40;
          const dx = event.key === 'ArrowLeft' ? step : event.key === 'ArrowRight' ? -step : 0;
          const dy = event.key === 'ArrowUp' ? step : event.key === 'ArrowDown' ? -step : 0;
          this.setZoomPan(this.zoomX() + dx, this.zoomY() + dy);
          return;
        }
      }
      if (event.key === 'Escape') {
        if (this.zoomUrl()) this.closeZoom();
        else if (this.position()) this.command('release');
        else if (this.nearRetreat()) this.engine?.backAway();
        return;
      }
      if (event.key === 'Enter' && this.position() && !this.zoomUrl() && !this.videoViewing()) {
        if (event.target instanceof HTMLElement && /^(INPUT|TEXTAREA|BUTTON|A|SELECT)$/.test(event.target.tagName)) return;
        event.preventDefault();
        this.openZoom();
      }
    }, { signal: this.activity.signal });
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.dismissVideoMock(); }, { signal: this.activity.signal });
    window.addEventListener('pagehide', () => this.dismissVideoMock(), { signal: this.activity.signal });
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
  setMoveTrial(value: string): void {
    if (value === 'fixed' || value === 'tour' || value === 'all' || value === 'compact' || value === 'far') {
      this.moveTrial.set(value);
      this.engine?.setMoveTrial(value);
    }
  }
  setWaterTrial(value: string): void {
    if (value === 'current' || value === 'ripple' || value === 'depth' || value === 'floor') {
      this.waterTrial.set(value);
      this.engine?.setWaterTrial(value);
    }
  }
  setWaterMotion(value: string): void {
    if (value === 'still' || value === 'drift' || value === 'swell' || value === 'swell-refined' || value === 'swell-visible' || value === 'swell-continuous') {
      this.waterMotion.set(value);
      this.engine?.setWaterMotion(value);
    }
  }
  setWaterLook(value: string): void {
    if (value === 'ghost' || value === 'melt' || value === 'soft' || value === 'wash' || value === 'contact') {
      this.waterLook.set(value);
      this.engine?.setWaterLook(value);
    }
  }
  setWalkRippleTrial(value: string): void {
    if (value === 'current' || value === 'modest') {
      this.walkRippleTrial.set(value);
      this.engine?.setWalkRippleTrial(value);
    }
  }
  setDustTrial(value: string): void {
    if (value === 'current' || value === 'nearoff' || value === 'off' || value === 'modest') {
      this.dustTrial.set(value);
      this.engine?.setDustTrial(value);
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
  setHudTrial(value: string): void {
    this.hudTrial.set(parseHudTrial(this.debug, value));
  }
  setUiState(value: string): void {
    const trial = parseUiStateTrial(this.debug, value);
    this.uiState.set(trial);
    const canvas = this.container.nativeElement.querySelector(':scope > canvas');
    if (trial === 'clear') canvas?.setAttribute('tabindex', '-1');
    else canvas?.removeAttribute('tabindex');
    this.engine?.setUiState(trial);
    this.backTrial.set(this.engine?.getBackTrial() ?? 'pull');
    this.tourEnd.set(this.engine?.getTourEnd() ?? 'last');
  }
  setBackTrial(value: string): void {
    const trial = parseBackTrial(this.debug, this.uiState(), value);
    this.backTrial.set(trial);
    this.engine?.setBackTrial(trial);
  }
  setTourEnd(value: string): void {
    const trial = parseTourEndTrial(this.debug, this.uiState(), value);
    this.tourEnd.set(trial);
    this.engine?.setTourEnd(trial);
  }
  setVideoTrial(value: string): void {
    this.dismissVideoMock();
    this.videoTrial.set(parseVideoTrial(this.debug, value));
    this.syncVideoUi();
  }
  openZoom(event?: Event): void {
    if (this.uiState() === 'clear' && (this.zoomUrl() || !this.engine?.isFocusSettled())) return;
    if (this.videoTrial() !== 'current' && this.kind() === 'movie') {
      this.openVideoMock();
      return;
    }
    const url = this.engine?.getFocusedImage(this.position());
    if (url) {
      const opener = event?.currentTarget ?? document.activeElement;
      this.zoomOpener = opener instanceof HTMLElement ? opener : undefined;
      this.engine?.setPaused(true);
      this.zoomScale.set(1); this.zoomX.set(0); this.zoomY.set(0); this.zoomGrabbing.set(false); this.zoomUrl.set(url);
      if (this.uiState() === 'clear') {
        const canvas = this.container.nativeElement.querySelector<HTMLElement>(':scope > canvas');
        if (canvas) canvas.inert = true;
        afterNextRender(() => {
          (this.zoomClose?.nativeElement ?? this.zoomDialog?.nativeElement)?.focus({ preventScroll: true });
        }, { injector: this.injector });
      }
    }
  }
  openVideoMock(event?: Event): void {
    this.syncVideoUi();
    if (!canShowPlayAffordance(this.videoState())) return;
    this.videoState.set(reduceVideoUi(this.videoState(), { type: 'play' }));
    if (!this.videoViewing()) return;
    this.videoOpener = event?.currentTarget instanceof HTMLElement ? event.currentTarget : this.videoPlay?.nativeElement;
    this.engine?.setPaused(true);
    this.layoutVideoSurface();
    this.focusVideoControl(videoFocusSelector(true));
  }
  closeVideoMock(): void {
    if (!this.videoViewing()) return;
    this.videoState.set(reduceVideoUi(this.videoState(), { type: 'close' }));
    this.engine?.setPaused(false);
    this.focusVideoControl(videoFocusSelector(false));
  }
  private focusVideoControl(selector: '.video-close' | '.video-play'): void {
    afterNextRender(() => {
      const node = this.container.nativeElement.querySelector(selector);
      if (node instanceof HTMLElement) node.focus();
    }, { injector: this.injector });
  }
  dismissVideoMock(): void {
    if (this.videoState().phase === 'off' || this.videoState().phase === 'idle') return;
    const wasViewing = this.videoViewing();
    this.videoState.set(reduceVideoUi(this.videoState(), { type: 'dismiss' }));
    if (wasViewing) this.engine?.setPaused(false);
  }
  private videoOpener?: HTMLElement;
  private videoFrame = 0;
  private startVideoUiLoop(): void {
    const tick = () => {
      this.syncVideoUi();
      this.videoFrame = requestAnimationFrame(tick);
    };
    this.videoFrame = requestAnimationFrame(tick);
  }
  private syncVideoUi(): void {
    if (!this.engine) return;
    const meta = this.engine.getFocusedMeta();
    this.videoPoster.set(meta?.poster ?? null);
    this.videoState.set(reduceVideoUi(this.videoState(), {
      type: 'sync',
      input: {
        debug: this.debug,
        trial: this.videoTrial(),
        selected: this.position() > 0,
        kind: meta?.kind ?? this.kind(),
        settled: this.engine.isFocusSettled(),
        workIndex: meta?.workIndex ?? -1,
      },
    }));
    const board = this.engine.getFocusedScreenRect();
    if (board) {
      this.playLeft.set(board.left + board.width / 2 - 28);
      this.playTop.set(board.top + board.height / 2 - 28);
    }
    if (this.videoViewing()) this.layoutVideoSurface();
  }
  private layoutVideoSurface(): void {
    const viewport = { width: this.container.nativeElement.clientWidth, height: this.container.nativeElement.clientHeight };
    const exclusions = ['.work-info', '.index', '.controls', '.hud-header'].flatMap(selector => {
      const node = this.container.nativeElement.querySelector(selector);
      if (!node) return [];
      const box = node.getBoundingClientRect();
      return [{ left: box.left, top: box.top, width: box.width, height: box.height }];
    });
    const player = avoidHudOverlap(fitFacingPlayer(this.engine?.getFocusedScreenRect() ?? null, viewport), exclusions, viewport);
    this.playerRect.set(player);
    this.pictureRect.set(letterbox16x9({ left: 0, top: 0, width: player.width, height: player.height }));
  }
  closeZoom(): void {
    this.zoomPointers.clear();
    this.zoomBackdropTap = undefined;
    this.pinchDistance = 0;
    this.zoomPointerType = '';
    this.zoomTouchStart = undefined;
    this.zoomTap = undefined;
    this.zoomGrabbing.set(false);
    this.zoomUrl.set(null);
    this.engine?.setPaused(false);
    const opener = this.zoomOpener;
    this.zoomOpener = undefined;
    if (this.uiState() === 'clear') {
      const canvas = this.container.nativeElement.querySelector<HTMLElement>(':scope > canvas');
      if (canvas) canvas.inert = false;
      afterNextRender({
        write: () => {
          const usable = opener && opener !== document.body && opener !== document.documentElement && opener.isConnected;
          (usable ? opener : canvas)?.focus({ preventScroll: true });
        },
      }, { injector: this.injector });
    }
  }
  zoomDoubleClick(event: MouseEvent): void {
    // Touch double taps are handled using pointer events.
    if (this.zoomPointerType === 'touch') return;
    this.applyZoom(this.zoomScale() > 1 ? 1 : 2, event.clientX, event.clientY);
  }
  nudgeZoom(delta: number): void {
    this.applyZoom(this.zoomScale() + delta);
  }
  private applyZoom(requested: number, clientX?: number, clientY?: number): void {
    const scale = Math.max(1, Math.min(4, requested));
    const ratio = scale / this.zoomScale();
    const bounds = this.zoomView?.nativeElement.getBoundingClientRect();
    const x = bounds && clientX !== undefined ? clientX - bounds.left - bounds.width / 2 : 0;
    const y = bounds && clientY !== undefined ? clientY - bounds.top - bounds.height / 2 : 0;
    this.zoomScale.set(scale);
    this.setZoomPan(x + (this.zoomX() - x) * ratio, y + (this.zoomY() - y) * ratio);
  }
  private setZoomPan(x: number, y: number): void {
    const view = this.zoomView?.nativeElement;
    const image = view?.querySelector('img');
    const scale = this.zoomScale();
    if (!view || !image || scale === 1) {
      this.zoomX.set(0); this.zoomY.set(0);
      return;
    }
    const limitX = Math.max(0, (image.offsetWidth * scale - view.clientWidth) / 2);
    const limitY = Math.max(0, (image.offsetHeight * scale - view.clientHeight) / 2);
    this.zoomX.set(Math.max(-limitX, Math.min(limitX, x)));
    this.zoomY.set(Math.max(-limitY, Math.min(limitY, y)));
  }
  private cycleZoomFocus(backward: boolean): void {
    const nodes = [...this.container.nativeElement.querySelectorAll<HTMLElement>('.zoom-clear button')];
    if (!nodes.length) return;
    const index = nodes.indexOf(document.activeElement as HTMLElement);
    const next = index < 0 ? nodes[backward ? nodes.length - 1 : 0]
      : nodes[(index + (backward ? -1 : 1) + nodes.length) % nodes.length];
    next.focus();
  }
  onZoomPosterLoad(event: Event): void { this.replaceUnusablePoster(event, url => this.zoomUrl.set(url)); }
  fallbackZoomPoster(): void { this.advancePosterFallback(this.zoomUrl(), url => this.zoomUrl.set(url)); }
  onVideoPosterLoad(event: Event): void { this.replaceUnusablePoster(event, url => this.videoPoster.set(url)); }
  fallbackVideoPoster(): void { this.advancePosterFallback(this.videoPoster(), url => this.videoPoster.set(url)); }
  private replaceUnusablePoster(event: Event, apply: (url: string) => void): void {
    const image = event.target;
    if (!(image instanceof HTMLImageElement) || !image.src.includes('i.ytimg.com')) return;
    const file = image.src.slice(image.src.lastIndexOf('/') + 1);
    if (!isUsableMoviePoster(image.naturalWidth, image.naturalHeight, file)) this.advancePosterFallback(image.src, apply);
  }
  private advancePosterFallback(current: string | null, apply: (url: string) => void): void {
    const next = current ? nextMoviePosterFallback(current) : null;
    if (next) apply(next);
  }
  zoomPointerDown(event: PointerEvent): void {
    if (this.clearZoomOpen()) {
      if (event.button !== 0) return;
      this.zoomBackdropTap = this.zoomPointers.size === 0 && event.target === event.currentTarget
        ? { id: event.pointerId, x: event.clientX, y: event.clientY } : undefined;
      if (this.zoomPointers.size >= 2) return;
      this.zoomPointerType = event.pointerType;
      if (event.pointerType === 'touch' && this.zoomPointers.size === 0) {
        this.zoomTouchStart = { x: event.clientX, y: event.clientY };
      } else {
        this.zoomTouchStart = undefined;
        this.zoomTap = undefined;
      }
    }
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
    this.zoomPointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (this.zoomScale() > 1) this.zoomGrabbing.set(true);
    const points = [...this.zoomPointers.values()];
    if (points.length === 2) this.pinchDistance = Math.hypot(points[0].x - points[1].x, points[0].y - points[1].y);
  }
  zoomPointerMove(event: PointerEvent): void {
    const before = this.zoomPointers.get(event.pointerId);
    if (!before) return;
    const backdrop = this.zoomBackdropTap;
    if (backdrop && Math.hypot(event.clientX - backdrop.x, event.clientY - backdrop.y) > 8) {
      this.zoomBackdropTap = undefined;
    }
    const dx = event.clientX - before.x, dy = event.clientY - before.y;
    this.zoomPointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    const points = [...this.zoomPointers.values()];
    if (points.length === 2) {
      const distance = Math.hypot(points[0].x - points[1].x, points[0].y - points[1].y);
      if (this.pinchDistance) {
        if (this.clearZoomOpen()) {
          this.applyZoom(this.zoomScale() * distance / this.pinchDistance,
            (points[0].x + points[1].x) / 2, (points[0].y + points[1].y) / 2);
        } else {
          this.zoomScale.update(scale => Math.max(1, Math.min(4, scale * distance / this.pinchDistance)));
        }
      }
      this.pinchDistance = distance;
    } else if (this.clearZoomOpen()) {
      const start = this.zoomTouchStart;
      if (start && Math.hypot(event.clientX - start.x, event.clientY - start.y) > 8) {
        this.zoomTouchStart = undefined;
        this.zoomTap = undefined;
      }
      if (this.zoomScale() > 1) this.setZoomPan(this.zoomX() + dx, this.zoomY() + dy);
    } else if (this.zoomScale() > 1) {
      this.zoomX.update(x => x + dx); this.zoomY.update(y => y + dy);
    }
  }
  zoomPointerUp(event: PointerEvent): void {
    if (this.clearZoomOpen()) {
      if (!this.zoomPointers.has(event.pointerId)) return;
      const backdrop = this.zoomBackdropTap;
      this.zoomBackdropTap = undefined;
      if (event.type === 'pointerup' && backdrop?.id === event.pointerId
        && Math.hypot(event.clientX - backdrop.x, event.clientY - backdrop.y) <= 8
        && document.elementFromPoint(event.clientX, event.clientY) === event.currentTarget) {
        this.closeZoom();
        return;
      }
      if (event.type === 'pointerup' && this.zoomTouchStart) {
        const tap = { x: event.clientX, y: event.clientY, time: performance.now() };
        const prior = this.zoomTap;
        if (prior && tap.time - prior.time < 300 && Math.hypot(tap.x - prior.x, tap.y - prior.y) < 24) {
          this.applyZoom(this.zoomScale() > 1 ? 1 : 2, tap.x, tap.y);
          this.zoomTap = undefined;
        } else {
          this.zoomTap = tap;
        }
      } else if (event.type !== 'pointerup') {
        this.zoomTap = undefined;
      }
      this.zoomTouchStart = undefined;
    } else if (event.pointerType === 'touch' && this.zoomPointers.size === 1) {
      const now = performance.now();
      if (now - this.lastTap < 300) { this.zoomScale.set(this.zoomScale() > 1 ? 1 : 2); this.zoomX.set(0); this.zoomY.set(0); }
      this.lastTap = now;
    }
    this.zoomPointers.delete(event.pointerId);
    this.pinchDistance = 0;
    if (!this.zoomPointers.size) this.zoomGrabbing.set(false);
  }
  zoomWheel(event: WheelEvent): void {
    event.preventDefault();
    const delta = event.deltaY < 0 ? 0.25 : -0.25;
    if (this.clearZoomOpen()) {
      if (event.deltaY) this.applyZoom(this.zoomScale() + delta, event.clientX, event.clientY);
    } else {
      this.zoomScale.update(scale => Math.max(1, Math.min(4, scale + delta)));
    }
  }
  startTour(): void {
    this.dismissVideoMock();
    if (this.uiState() === 'clear') this.engine?.startTour(this.position() ? this.position() - 1 : 0, this.tourEnd());
    else this.engine?.startTour();
  }
  stopTour(): void { this.dismissVideoMock(); this.engine?.stopTour(); }
  command(type: 'next' | 'previous' | 'release'): void { this.dismissVideoMock(); this.engine?.command({ type }); }
  ngOnDestroy(): void { this.activity.abort(); clearTimeout(this.timer); cancelAnimationFrame(this.videoFrame); this.engine?.cancelPerfMeasure('left'); this.engine?.dispose(); }
}
