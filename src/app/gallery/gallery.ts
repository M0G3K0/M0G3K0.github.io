import {
  AfterViewInit,
  Component,
  ElementRef,
  OnDestroy,
  signal,
  viewChild,
} from '@angular/core';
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

  setFilter(value: WorkFilter): void {
    this.filter.set(value);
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
  }

  ngOnDestroy(): void {
    this.lightbox?.destroy();
    this.lightbox = undefined;
  }
}
