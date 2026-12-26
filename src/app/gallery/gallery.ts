import {
  AfterViewInit,
  Component,
  ElementRef,
  OnDestroy,
  signal,
  viewChild,
} from '@angular/core';
import imagesLoaded from 'imagesloaded';
import Masonry from 'masonry-layout';
import PhotoSwipeLightbox from 'photoswipe/lightbox';
import { WORKS, type Work } from '../works/works';
import { WorkCard } from './work-card';

export type WorkFilter = 'all' | Work['type'];

@Component({
  selector: 'app-gallery',
  imports: [WorkCard],
  templateUrl: './gallery.html',
})
export class Gallery implements AfterViewInit, OnDestroy {
  readonly works = WORKS;
  readonly filter = signal<WorkFilter>('all');

  private readonly grid = viewChild.required<ElementRef<HTMLElement>>('grid');
  private lightbox?: PhotoSwipeLightbox;
  private masonry?: Masonry;
  private gridImages?: NodeListOf<HTMLImageElement>;
  private readonly relayout = (): void => {
    this.masonry?.layout?.();
  };

  setFilter(value: WorkFilter): void {
    this.filter.set(value);
    // 表示切替（filtered-out クラス）が DOM に反映されたあとで並べ直す
    requestAnimationFrame(this.relayout);
  }

  isVisible(work: Work): boolean {
    return this.filter() === 'all' || work.type === this.filter();
  }

  ngAfterViewInit(): void {
    this.lightbox = new PhotoSwipeLightbox({
      gallery: this.grid().nativeElement,
      children: 'a.modal-image',
      pswpModule: () => import('photoswipe'),
      spacing: 0.1,
    });
    this.lightbox.init();

    // 現行版と同じく、実画像を読み込んで自然サイズを PhotoSwipe に渡す
    this.grid()
      .nativeElement.querySelectorAll<HTMLAnchorElement>('a.modal-image')
      .forEach((el) => {
        const img = new Image();
        img.onload = () => {
          el.setAttribute('data-pswp-width', String(img.naturalWidth));
          el.setAttribute('data-pswp-height', String(img.naturalHeight));
        };
        img.src = el.href;
      });

    // Masonry で旧 Muuri のように隙間なく詰める配置にする
    const gridEl = this.grid().nativeElement;
    this.masonry = new Masonry(gridEl, {
      itemSelector: '.item',
      columnWidth: '.grid-sizer',
      gutter: 10,
      percentPosition: true,
    });

    // 画像の高さが確定するたびに再レイアウトしてカードの重なりを防ぐ。
    // loading="lazy" の画像は imagesLoaded のプロキシでは検知できない
    // 場合があるため、実要素の load イベントでも再レイアウトする
    this.gridImages = gridEl.querySelectorAll('img');
    this.gridImages.forEach((img) => {
      img.addEventListener('load', this.relayout);
    });
    const imgLoad = imagesLoaded(gridEl);
    imgLoad.on('progress', this.relayout);
    imgLoad.on('always', this.relayout);
  }

  ngOnDestroy(): void {
    this.gridImages?.forEach((img) => {
      img.removeEventListener('load', this.relayout);
    });
    this.gridImages = undefined;
    this.masonry?.destroy?.();
    this.masonry = undefined;
    this.lightbox?.destroy();
    this.lightbox = undefined;
  }
}
