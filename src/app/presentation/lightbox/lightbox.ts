import {
  Component,
  ElementRef,
  HostListener,
  signal,
  viewChild,
} from '@angular/core';

export interface LightboxItem {
  src: string;
  alt?: string;
  caption?: string;
}

interface Gesture {
  mode: 'none' | 'track' | 'pan' | 'pinch';
  startX: number;
  startY: number;
  startTx: number;
  startTy: number;
  startScale: number;
  startDist: number;
  midX: number;
  midY: number;
  moved: boolean;
  samples: { t: number; x: number }[];
}

const MIN_SCALE = 1;
const MAX_SCALE = 4;
const DOUBLE_TAP_SCALE = 2.5;
const EASE = 'cubic-bezier(.2,.8,.25,1)';
const CHROME_HIDE_MS = 2600;

/**
 * 自前ライトボックス。
 * ズーム/パンは transform のみで処理し、ポインタイージスチャ中は
 * transition を切って指に直接追随させる。
 */
@Component({
  selector: 'app-lightbox',
  templateUrl: './lightbox.html',
  styleUrl: './lightbox.css',
})
export class Lightbox {
  readonly items = signal<LightboxItem[]>([]);
  readonly index = signal(0);
  readonly isOpen = signal(false);
  readonly chromeVisible = signal(true);

  private readonly backdropRef =
    viewChild<ElementRef<HTMLElement>>('backdrop');
  private readonly stageRef = viewChild<ElementRef<HTMLElement>>('stage');
  private readonly trackRef = viewChild<ElementRef<HTMLElement>>('track');

  private closing = false;
  private scale = 1;
  private tx = 0;
  private ty = 0;
  private dragX = 0;
  private readonly pointers = new Map<number, { x: number; y: number }>();
  private gesture: Gesture = {
    mode: 'none',
    startX: 0,
    startY: 0,
    startTx: 0,
    startTy: 0,
    startScale: 1,
    startDist: 0,
    midX: 0,
    midY: 0,
    moved: false,
    samples: [],
  };
  private lastTap = { t: 0, x: 0, y: 0 };
  private suppressClick = false;
  private sourceEl?: HTMLElement;
  private flipDone = false;
  private historyPushed = false;
  private prevBodyOverflow = '';
  private chromeTimer?: ReturnType<typeof setTimeout>;

  private readonly onPopState = (): void => {
    // 「戻る」で積んだ履歴が戻されたら閉じる
    if (this.isOpen()) this.doClose();
  };

  constructor() {
    window.addEventListener('popstate', this.onPopState);
  }

  ngOnDestroy(): void {
    window.removeEventListener('popstate', this.onPopState);
    if (this.chromeTimer) clearTimeout(this.chromeTimer);
    if (this.isOpen()) {
      document.body.style.overflow = this.prevBodyOverflow;
    }
  }

  /**
   * ライトボックスを開く。
   * sourceEl（クリックされたサムネイル画像）があれば、その位置・大きさから
   * 広がる FLIP アニメーションで開く。
   */
  open(items: LightboxItem[], startIndex: number, sourceEl?: HTMLElement): void {
    if (!items.length) return;
    this.items.set(items);
    this.index.set(Math.min(Math.max(startIndex, 0), items.length - 1));
    this.scale = 1;
    this.tx = 0;
    this.ty = 0;
    this.dragX = 0;
    this.closing = false;
    this.flipDone = false;
    this.sourceEl = sourceEl;
    this.prevBodyOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    this.isOpen.set(true);
    if (!this.historyPushed) {
      history.pushState({ mgkLightbox: true }, '');
      this.historyPushed = true;
    }
    this.showChrome();
    // 信号による描画が DOM に反映されたあと（2フレーム後）に初期配置と
    // FLIP の計測を行う
    requestAnimationFrame(() =>
      requestAnimationFrame(() => this.setupOpen()),
    );
  }

  /** 閉じる要求。履歴を積んでいたら「戻る」経由で閉じ、popstate 側で実処理する */
  requestClose(): void {
    if (!this.isOpen() || this.closing) return;
    if (this.historyPushed) {
      this.historyPushed = false;
      history.back();
    } else {
      this.doClose();
    }
  }

  goTo(i: number): void {
    if (!this.isOpen() || this.closing) return;
    const target = Math.min(Math.max(i, 0), this.items().length - 1);
    if (target === this.index() && this.dragX === 0) return;
    // 移動前に現在の画像のズームをリセットする
    const oldImg = this.currentImgEl();
    if (oldImg) {
      oldImg.style.transition = 'none';
      oldImg.style.transform = '';
    }
    this.scale = 1;
    this.tx = 0;
    this.ty = 0;
    this.index.set(target);
    this.dragX = 0;
    this.applyTrack(true);
    this.showChrome();
  }

  next(): void {
    this.goTo(this.index() + 1);
  }

  prev(): void {
    this.goTo(this.index() - 1);
  }

  onCloseClick(event: Event): void {
    event.stopPropagation();
    this.requestClose();
  }

  onNavClick(event: Event, dir: 1 | -1): void {
    event.stopPropagation();
    if (dir === 1) this.next();
    else this.prev();
  }

  // ---------- ポインタイージスチャ ----------

  onPointerDown(event: PointerEvent): void {
    if (!this.isOpen() || this.closing) return;
    if ((event.target as HTMLElement).closest('button')) return;
    this.showChrome();
    const stage = this.stageRef()?.nativeElement;
    if (!stage) return;
    stage.setPointerCapture(event.pointerId);
    this.pointers.set(event.pointerId, {
      x: event.clientX,
      y: event.clientY,
    });
    if (this.pointers.size === 1) {
      this.gesture = {
        mode: this.scale > 1 ? 'pan' : 'track',
        startX: event.clientX,
        startY: event.clientY,
        startTx: this.tx,
        startTy: this.ty,
        startScale: this.scale,
        startDist: 0,
        midX: 0,
        midY: 0,
        moved: false,
        samples: [{ t: performance.now(), x: event.clientX }],
      };
      this.setTrackTransition(false);
      this.setImgTransition(false);
    } else if (this.pointers.size === 2) {
      const [p1, p2] = [...this.pointers.values()];
      const c = this.stageCenter();
      this.gesture.mode = 'pinch';
      this.gesture.startDist = Math.hypot(p1.x - p2.x, p1.y - p2.y);
      this.gesture.startScale = this.scale;
      this.gesture.startTx = this.tx;
      this.gesture.startTy = this.ty;
      this.gesture.midX = (p1.x + p2.x) / 2 - c.x;
      this.gesture.midY = (p1.y + p2.y) / 2 - c.y;
      this.gesture.moved = true;
      this.setImgTransition(false);
    }
  }

  /** ボタンを押していないマウス移動でも UI を再表示する */
  onHoverMove(): void {
    if (this.isOpen() && !this.closing) this.showChrome();
  }

  onPointerMove(event: PointerEvent): void {
    if (!this.pointers.has(event.pointerId)) return;
    this.pointers.set(event.pointerId, {
      x: event.clientX,
      y: event.clientY,
    });
    this.showChrome();
    const g = this.gesture;
    if (g.mode === 'pinch' && this.pointers.size === 2) {
      const [p1, p2] = [...this.pointers.values()];
      const c = this.stageCenter();
      const dist = Math.hypot(p1.x - p2.x, p1.y - p2.y);
      if (g.startDist <= 0) return;
      const newScale = Math.min(
        MAX_SCALE,
        Math.max(MIN_SCALE, g.startScale * (dist / g.startDist)),
      );
      const midX = (p1.x + p2.x) / 2 - c.x;
      const midY = (p1.y + p2.y) / 2 - c.y;
      // 開始時の中点にあった画像上の点が、現在の中点に来るよう平行移動する
      const ratio = newScale / g.startScale;
      this.tx = midX - (g.midX - g.startTx) * ratio;
      this.ty = midY - (g.midY - g.startTy) * ratio;
      this.scale = newScale;
      if (this.scale === 1) {
        this.tx = 0;
        this.ty = 0;
      }
      this.clampPan();
      this.applyZoom(false);
      return;
    }
    if (this.pointers.size !== 1) return;
    const dx = event.clientX - g.startX;
    const dy = event.clientY - g.startY;
    if (Math.abs(dx) > 6 || Math.abs(dy) > 6) g.moved = true;
    if (g.mode === 'pan') {
      this.tx = g.startTx + dx;
      this.ty = g.startTy + dy;
      this.clampPan();
      this.applyZoom(false);
    } else if (g.mode === 'track') {
      let d = dx;
      // 端では抵抗を付けて「止まる」感触にする
      if (
        (this.index() === 0 && d > 0) ||
        (this.index() === this.items().length - 1 && d < 0)
      ) {
        d *= 0.35;
      }
      this.dragX = d;
      this.applyTrack(false);
      g.samples.push({ t: performance.now(), x: event.clientX });
      if (g.samples.length > 8) g.samples.shift();
    }
  }

  onPointerUp(event: PointerEvent): void {
    if (!this.pointers.has(event.pointerId)) return;
    this.pointers.delete(event.pointerId);
    const g = this.gesture;
    if (g.mode === 'pinch') {
      this.suppressClick = true;
      if (this.pointers.size === 1) {
        // ピンチから1本指に移行: 現在のオフセットを基点に取り直して跳ねを防ぐ
        const [p] = [...this.pointers.values()];
        this.gesture = {
          mode: this.scale > 1 ? 'pan' : 'track',
          startX: p.x - (this.scale > 1 ? 0 : this.dragX),
          startY: p.y,
          startTx: this.tx,
          startTy: this.ty,
          startScale: this.scale,
          startDist: 0,
          midX: 0,
          midY: 0,
          moved: true,
          samples: [{ t: performance.now(), x: p.x }],
        };
        if (this.gesture.mode === 'pan') {
          this.gesture.startX = p.x;
          this.gesture.startY = p.y;
        }
      } else if (this.pointers.size === 0) {
        this.gesture.mode = 'none';
      }
      return;
    }
    if (this.pointers.size !== 0) return;
    const mode = g.mode;
    this.gesture.mode = 'none';
    if (g.moved) this.suppressClick = true;

    if (mode === 'track') {
      // 離した瞬間の速度と距離で進む/戻るを決める
      const now = performance.now();
      const samples = g.samples;
      let velocity = 0;
      for (let i = samples.length - 1; i >= 0; i--) {
        if (now - samples[i].t >= 60 || i === 0) {
          const dt = now - samples[i].t;
          if (dt > 0) velocity = (event.clientX - samples[i].x) / dt;
          break;
        }
      }
      const d = this.dragX;
      if (d <= -56 || velocity <= -0.35) {
        if (this.index() < this.items().length - 1) {
          this.goTo(this.index() + 1);
          return;
        }
      } else if (d >= 56 || velocity >= 0.35) {
        if (this.index() > 0) {
          this.goTo(this.index() - 1);
          return;
        }
      }
      // 進まない場合は元の位置へスナップして戻す
      this.dragX = 0;
      this.applyTrack(true);
    }

    // ダブルタップ判定（タップ = ほぼ動かず短時間）
    if (!g.moved) {
      const now = performance.now();
      if (
        now - this.lastTap.t < 320 &&
        Math.hypot(event.clientX - this.lastTap.x, event.clientY - this.lastTap.y) < 40
      ) {
        this.lastTap = { t: 0, x: 0, y: 0 };
        this.suppressClick = true;
        this.toggleZoom(event.clientX, event.clientY);
      } else {
        this.lastTap = { t: now, x: event.clientX, y: event.clientY };
      }
    }
  }

  onWheel(event: WheelEvent): void {
    if (!this.isOpen() || this.closing) return;
    event.preventDefault();
    this.showChrome();
    const factor = Math.exp(-event.deltaY * 0.0016);
    this.setZoomAt(this.scale * factor, event.clientX, event.clientY, false);
  }

  /** 背景（画像の外側）のクリックで閉じる。ドラッグやズーム操作後の click は無視する */
  onStageClick(event: MouseEvent): void {
    if (this.suppressClick) {
      this.suppressClick = false;
      return;
    }
    if (!this.isOpen() || this.closing || this.scale > 1) return;
    const img = this.currentImgEl();
    if (!img) return;
    const r = img.getBoundingClientRect();
    if (
      event.clientX >= r.left &&
      event.clientX <= r.right &&
      event.clientY >= r.top &&
      event.clientY <= r.bottom
    ) {
      return;
    }
    this.requestClose();
  }

  @HostListener('document:keydown', ['$event'])
  onKey(event: KeyboardEvent): void {
    if (!this.isOpen() || this.closing) return;
    if (event.key === 'Escape') {
      this.requestClose();
    } else if (event.key === 'ArrowRight') {
      this.next();
    } else if (event.key === 'ArrowLeft') {
      this.prev();
    }
  }

  @HostListener('window:resize')
  onResize(): void {
    if (!this.isOpen()) return;
    this.applyTrack(false);
    this.clampPan();
    this.applyZoom(false);
  }

  // ---------- 内部処理 ----------

  private setupOpen(): void {
    const backdrop = this.backdropRef()?.nativeElement;
    if (!backdrop || !this.isOpen()) return;
    backdrop.classList.add('lb-in');
    this.applyTrack(false);
    const src = this.sourceEl;
    const img = this.currentImgEl();
    if (src && img) {
      const run = (): void => this.runFlipOpen(src);
      if (img.complete && img.naturalWidth) {
        run();
      } else {
        img.addEventListener('load', run, { once: true });
        setTimeout(run, 160);
      }
    }
  }

  /** サムネイルの位置・大きさから広がる FLIP アニメーション */
  private runFlipOpen(src: HTMLElement): void {
    if (this.flipDone || !this.isOpen() || this.closing) return;
    this.flipDone = true;
    const stage = this.stageRef()?.nativeElement;
    const img = this.currentImgEl();
    if (!stage || !img) return;
    const thumb = src.getBoundingClientRect();
    if (!thumb.width) return;
    const stageRect = stage.getBoundingClientRect();
    const natW =
      (src as HTMLImageElement).naturalWidth || thumb.width;
    const natH =
      (src as HTMLImageElement).naturalHeight || thumb.height;
    const maxW = stageRect.width * 0.94;
    const maxH = stageRect.height * 0.88;
    const fit = Math.min(maxW / natW, maxH / natH);
    const fitW = natW * fit;
    if (!fitW) return;
    const dx =
      thumb.left + thumb.width / 2 - (stageRect.left + stageRect.width / 2);
    const dy =
      thumb.top + thumb.height / 2 - (stageRect.top + stageRect.height / 2);
    const s = thumb.width / fitW;
    img.style.transition = 'none';
    img.style.transform = `translate(${dx}px, ${dy}px) scale(${s})`;
    img.getBoundingClientRect();
    img.style.transition = `transform .34s ${EASE}`;
    img.style.transform = 'translate(0px, 0px) scale(1)';
    setTimeout(() => {
      if (this.scale === 1 && !this.closing) img.style.transition = '';
    }, 380);
  }

  private doClose(): void {
    if (this.closing || !this.isOpen()) return;
    this.closing = true;
    this.historyPushed = false;
    if (this.chromeTimer) clearTimeout(this.chromeTimer);
    const backdrop = this.backdropRef()?.nativeElement;
    const img = this.currentImgEl();
    const src = this.sourceEl;
    let flipped = false;
    if (img && src && this.scale === 1 && src.isConnected) {
      const thumb = src.getBoundingClientRect();
      const r = img.getBoundingClientRect();
      if (thumb.width > 0 && r.width > 0) {
        const dx = thumb.left + thumb.width / 2 - (r.left + r.width / 2);
        const dy = thumb.top + thumb.height / 2 - (r.top + r.height / 2);
        const s = thumb.width / r.width;
        img.style.transition = `transform .3s ${EASE}`;
        img.style.transform = `translate(${dx}px, ${dy}px) scale(${s})`;
        flipped = true;
      }
    }
    backdrop?.classList.remove('lb-in');
    setTimeout(() => this.teardown(), flipped ? 300 : 200);
  }

  private teardown(): void {
    this.isOpen.set(false);
    document.body.style.overflow = this.prevBodyOverflow;
    this.sourceEl = undefined;
    this.scale = 1;
    this.tx = 0;
    this.ty = 0;
    this.dragX = 0;
    this.pointers.clear();
    this.gesture.mode = 'none';
    this.closing = false;
  }

  private showChrome(): void {
    this.chromeVisible.set(true);
    if (this.chromeTimer) clearTimeout(this.chromeTimer);
    this.chromeTimer = setTimeout(() => {
      this.chromeVisible.set(false);
    }, CHROME_HIDE_MS);
  }

  private stageCenter(): { x: number; y: number } {
    const stage = this.stageRef()?.nativeElement;
    if (!stage) return { x: window.innerWidth / 2, y: window.innerHeight / 2 };
    const r = stage.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  }

  private currentImgEl(): HTMLImageElement | undefined {
    const backdrop = this.backdropRef()?.nativeElement;
    if (!backdrop) return undefined;
    const imgs = backdrop.querySelectorAll<HTMLImageElement>('.lb-slide img');
    return imgs[this.index()];
  }

  private setTrackTransition(animate: boolean): void {
    const track = this.trackRef()?.nativeElement;
    if (track) {
      track.style.transition = animate ? `transform .3s ${EASE}` : 'none';
    }
  }

  private setImgTransition(animate: boolean): void {
    const img = this.currentImgEl();
    if (img) {
      img.style.transition = animate ? `transform .3s ${EASE}` : 'none';
    }
  }

  private applyTrack(animate: boolean): void {
    const track = this.trackRef()?.nativeElement;
    const stage = this.stageRef()?.nativeElement;
    if (!track) return;
    const w = stage?.clientWidth || window.innerWidth;
    this.setTrackTransition(animate);
    track.style.transform = `translate3d(${-this.index() * w + this.dragX}px, 0, 0)`;
  }

  private applyZoom(animate: boolean): void {
    const img = this.currentImgEl();
    if (!img) return;
    this.setImgTransition(animate);
    img.style.transform = `translate(${this.tx}px, ${this.ty}px) scale(${this.scale})`;
  }

  private setZoomAt(
    newScale: number,
    clientX: number,
    clientY: number,
    animate: boolean,
  ): void {
    const clamped = Math.min(MAX_SCALE, Math.max(MIN_SCALE, newScale));
    const c = this.stageCenter();
    const px = clientX - c.x;
    const py = clientY - c.y;
    const ratio = clamped / this.scale;
    this.tx = px - (px - this.tx) * ratio;
    this.ty = py - (py - this.ty) * ratio;
    this.scale = clamped;
    if (this.scale === 1) {
      this.tx = 0;
      this.ty = 0;
    }
    this.clampPan();
    this.applyZoom(animate);
  }

  private toggleZoom(clientX: number, clientY: number): void {
    if (this.scale > 1.05) {
      this.scale = 1;
      this.tx = 0;
      this.ty = 0;
      this.applyZoom(true);
    } else {
      this.setZoomAt(DOUBLE_TAP_SCALE, clientX, clientY, true);
    }
    this.showChrome();
  }

  private clampPan(): void {
    const img = this.currentImgEl();
    const stage = this.stageRef()?.nativeElement;
    if (!img || !stage) return;
    const maxTx = Math.max(0, (img.clientWidth * this.scale - stage.clientWidth) / 2);
    const maxTy = Math.max(
      0,
      (img.clientHeight * this.scale - stage.clientHeight) / 2,
    );
    this.tx = Math.min(maxTx, Math.max(-maxTx, this.tx));
    this.ty = Math.min(maxTy, Math.max(-maxTy, this.ty));
  }
}
