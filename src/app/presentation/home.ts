import { Component } from '@angular/core';
import { Hero } from './hero/hero';
import { Gallery } from './gallery/gallery';

@Component({
  selector: 'app-home',
  imports: [Hero, Gallery],
  templateUrl: './app.html',
  styleUrl: './app.css',
})
export class Home {}
