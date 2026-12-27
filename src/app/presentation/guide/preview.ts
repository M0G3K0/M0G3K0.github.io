import { AfterViewInit, Component, ElementRef, OnDestroy, ViewChild } from '@angular/core';
import * as T from 'three';
import { createGuide, GUIDE } from './model';

@Component({
  selector: 'app-guide-preview',
  template: `<main>
    <header>
      <strong>MGK / GUIDE · SHAPE STUDY</strong><span>13面の頭・表面の眉斑と目・仮の色</span>
    </header>
    <div #view class="view"></div>
    <nav>
      <button (click)="angle('front')">正面</button><button (click)="angle('side')">側面</button
      ><button (click)="angle('three')">斜め</button
      ><button (click)="angle('small')">小さく</button>
    </nav>
    <p>形の調整値は model.ts の GUIDE。ドラッグで回転。</p>
  </main>`,
  styles: `
    main {
      position: fixed;
      inset: 0;
      background: #e9e5df;
      color: #574f48;
      font: 13px/1.5 sans-serif;
    }
    header {
      position: absolute;
      top: 24px;
      left: 24px;
      display: grid;
      z-index: 1;
    }
    header span {
      font-size: 11px;
    }
    .view {
      width: 100%;
      height: 100%;
    }
    nav {
      position: absolute;
      bottom: 42px;
      left: 24px;
      display: flex;
      gap: 8px;
      flex-wrap: wrap;
    }
    button {
      background: transparent;
      border: 1px solid #b8afa5;
      padding: 8px 12px;
      color: inherit;
      cursor: pointer;
    }
    p {
      position: absolute;
      bottom: 8px;
      left: 24px;
      font-size: 11px;
    }
  `,
})
export class GuidePreview implements AfterViewInit, OnDestroy {
  @ViewChild('view', { static: true }) view!: ElementRef<HTMLElement>;
  private renderer?: T.WebGLRenderer;
  private scene = new T.Scene();
  private camera = new T.PerspectiveCamera(35, 1, 0.1, 100);
  private model?: T.Group;
  private resize?: ResizeObserver;
  private abort = new AbortController();
  ngAfterViewInit(): void {
    this.renderer = new T.WebGLRenderer({ antialias: true });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
    this.renderer.setClearColor('#e9e5df');
    this.renderer.toneMapping = T.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.25;
    this.view.nativeElement.appendChild(this.renderer.domElement);
    this.model = createGuide();
    this.scene.add(this.model);
    this.scene.add(new T.HemisphereLight('#ffffff', '#c7c6c1', GUIDE.ambient));
    const light = new T.DirectionalLight('#fff8f1', GUIDE.directional);
    light.position.set(-3, 5, 6);
    this.scene.add(light);
    this.resize = new ResizeObserver(() => {
      let e = this.view.nativeElement;
      this.camera.aspect = e.clientWidth / e.clientHeight;
      this.camera.updateProjectionMatrix();
      this.renderer!.setSize(e.clientWidth, e.clientHeight);
    });
    this.resize.observe(this.view.nativeElement);
    this.angle('front');
    let last: number | undefined;
    const canvas = this.renderer.domElement;
    canvas.style.touchAction = 'none';
    canvas.addEventListener(
      'pointerdown',
      (e) => {
        last = e.clientX;
        canvas.setPointerCapture(e.pointerId);
      },
      { signal: this.abort.signal },
    );
    canvas.addEventListener(
      'pointermove',
      (e) => {
        if (last !== undefined) {
          this.model!.rotation.y += (e.clientX - last) * 0.008;
          last = e.clientX;
        }
      },
      { signal: this.abort.signal },
    );
    canvas.addEventListener('pointerup', () => (last = undefined), { signal: this.abort.signal });
    canvas.addEventListener('pointercancel', () => (last = undefined), {
      signal: this.abort.signal,
    });
    this.renderer.setAnimationLoop(() => this.renderer!.render(this.scene, this.camera));
  }
  angle(view: string): void {
    if (!this.model) return;
    this.model.rotation.y = view === 'side' ? Math.PI / 2 : view === 'three' ? -0.6 : 0;
    this.camera.position.set(0, 2.0, view === 'small' ? 20 : 7.2);
    this.camera.lookAt(0, 1.65, 0);
  }
  ngOnDestroy(): void {
    this.abort.abort();
    this.resize?.disconnect();
    this.renderer?.setAnimationLoop(null);
    const materials = new Set<T.Material>();
    const textures = new Set<T.Texture>();
    this.scene.traverse((o) => {
      if (o instanceof T.Mesh) {
        o.geometry.dispose();
        for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
          materials.add(m);
          if ('map' in m && m.map instanceof T.Texture) textures.add(m.map);
        }
      }
    });
    materials.forEach((m) => m.dispose());
    textures.forEach((t) => t.dispose());
    this.renderer?.dispose();
  }
}
