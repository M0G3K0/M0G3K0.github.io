import {
  AfterViewInit,
  Component,
  ElementRef,
  OnDestroy,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import imagesLoaded from 'imagesloaded';
import Masonry from 'masonry-layout';
import { Gallery as GalleryService, ImageItem, type GalleryRef } from 'ng-gallery';
import { Lightbox } from 'ng-gallery/lightbox';
import { WORKS, type Work } from '../../domain/works/works';
import { WorkCard } from './work-card';

export type WorkFilter = 'all' | Work['type'];

/** ng-gallery 側でこのギャラリーを識別する ID */
const LIGHTBOX_ID = 'works-lightbox';

@Component({
  selector: 'app-gallery',
  imports: [WorkCard],
  templateUrl: './gallery.html',
  styleUrl: './gallery.css',
})
export class Gallery implements AfterViewInit, OnDestroy {
  readonly works = WORKS;
  readonly filter = signal<WorkFilter>('all');

  private readonly grid = viewChild.required<ElementRef<HTMLElement>>('grid');
  private readonly gallery = inject(GalleryService);
  private readonly lightbox = inject(Lightbox);
  private readonly galleryRef: GalleryRef;
  private masonry?: Masonry;
  private gridImages?: NodeListOf<HTMLImageElement>;
  private readonly relayout = (): void => {
    this.masonry?.layout?.();
  };
  private readonly onGridClick = (event: Event): void => {
    const anchor = (event.target as HTMLElement).closest<HTMLAnchorElement>(
      'a.modal-image',
    );
    if (!anchor) return;
    // リンク先を別タブで開く代わりにライトボックスで表示する
    event.preventDefault();
    const index = this.visibleImageLinks().indexOf(anchor);
    if (index < 0) return;
    this.syncLightboxItems();
    this.lightbox.open(index, LIGHTBOX_ID);
  };

  constructor() {
    this.galleryRef = this.gallery.ref(LIGHTBOX_ID, { counter: true });
    this.syncLightboxItems();
  }

  setFilter(value: WorkFilter): void {
    this.filter.set(value);
    this.syncLightboxItems();
    // 表示切替（filtered-out クラス）が DOM に反映されたあとで並べ直す
    requestAnimationFrame(this.relayout);
  }

  isVisible(work: Work): boolean {
    return this.filter() === 'all' || work.type === this.filter();
  }

  /** 現在のフィルターで表示中のイラスト作品だけをライトボックスの対象にする */
  private syncLightboxItems(): void {
    const items = this.works
      .filter((w) => w.type === 'illust' && this.isVisible(w))
      .map(
        (w) =>
          new ImageItem({
            src: w.image,
            thumb: w.image,
            alt: w.alt,
          }),
      );
    this.galleryRef.load(items);
  }

  /** DOM 上で表示中（filtered-out でない）イラスト作品へのリンク一覧 */
  private visibleImageLinks(): HTMLAnchorElement[] {
    return Array.from(
      this.grid().nativeElement.querySelectorAll<HTMLAnchorElement>(
        'a.modal-image',
      ),
    ).filter((a) => !a.closest('.item')?.classList.contains('filtered-out'));
  }

  ngAfterViewInit(): void {
    const gridEl = this.grid().nativeElement;
    gridEl.addEventListener('click', this.onGridClick);

    // Masonry で旧 Muuri のように隙間なく詰める配置にする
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
    this.grid().nativeElement.removeEventListener('click', this.onGridClick);
    this.gridImages?.forEach((img) => {
      img.removeEventListener('load', this.relayout);
    });
    this.gridImages = undefined;
    this.masonry?.destroy?.();
    this.masonry = undefined;
  }
}
