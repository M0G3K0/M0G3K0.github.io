import {
  AfterViewInit,
  Component,
  CUSTOM_ELEMENTS_SCHEMA,
  ElementRef,
  input,
  viewChild,
} from '@angular/core';
import type { Work } from '../../domain/works/works';

@Component({
  selector: 'app-work-card',
  templateUrl: './work-card.html',
  styleUrl: './work-card.css',
  schemas: [CUSTOM_ELEMENTS_SCHEMA],
  host: { class: 'item' },
})
export class WorkCard implements AfterViewInit {
  readonly work = input.required<Work>();
  private readonly ytSlot = viewChild<ElementRef<HTMLElement>>('ytSlot');

  ngAfterViewInit() {
    const w = this.work();
    if (w.type !== 'movie' || !w.youtubeId) return;
    const slot = this.ytSlot()?.nativeElement;
    if (!slot) return;
    // lite-youtube reads the videoid attribute in its connectedCallback.
    // Binding the attribute in the template is too late (Angular applies it
    // after the element is connected), so create the element with the
    // attribute already set, then connect it.
    const el = document.createElement('lite-youtube');
    el.setAttribute('videoid', w.youtubeId);
    el.setAttribute('playlabel', 'Play');
    slot.append(el);
  }
}
