import { Component, CUSTOM_ELEMENTS_SCHEMA, input } from '@angular/core';
import type { Work } from '../works/works';

@Component({
  selector: 'app-work-card',
  templateUrl: './work-card.html',
  schemas: [CUSTOM_ELEMENTS_SCHEMA],
  host: { class: 'item' },
})
export class WorkCard {
  readonly work = input.required<Work>();
}
