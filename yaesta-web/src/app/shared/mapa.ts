import { rutaLocal } from './enlace-local';
import { Component, Input, output, computed, inject, signal } from '@angular/core';
import { DomSanitizer } from '@angular/platform-browser';
import { RouterLink } from '@angular/router';
import { Negocio } from '../models/negocio';

@Component({
  selector: 'app-mapa',
  imports: [RouterLink],
  template: ` <details class="agenda-box" (toggle)="abierto.set($any($event.target).open)">
    <summary>⌖ Buscar negocios cerca de mí</summary>
    @if (abierto()) {
      @if (ordenados().length) {
      <button (click)="ubicar()">Usar mi ubicación</button>
      <p>
        {{
          aviso() ||
            'Selecciona una sede con ubicación disponible para verla en el mapa.'
        }}
      </p>
        <label
          >Local en el mapa<select
            [value]="actual()?.id"
            (change)="seleccion.set(+$any($event.target).value)"
          >
            @for (n of ordenados(); track n.id) {
              <option [value]="n.id">
                {{ n.nombre }} {{ origen() ? ' · ' + distancia(n).toFixed(1) + ' km' : '' }}
              </option>
            }
          </select></label
        >
        <iframe title="Ubicación del local seleccionado" loading="lazy" [src]="url()"></iframe>
        @if (actual(); as n) {
          @if(n.direccion?.startsWith('Sede · ')){<p>Ubicación aproximada de la sede.</p>}
          <a [routerLink]="rutaLocal(n)">Ver {{ n.nombre }} →</a>
        }
      } @else {
        <p>Ninguno de estos locales tiene una ubicación disponible en el mapa.</p>
        <button type="button" (click)="volver.emit()">Volver a la lista de locales</button>
      }
    }
  </details>`,
})
export class Mapa {
  readonly volver = output<void>();
  readonly rutaLocal = rutaLocal;
  private lista = signal<Negocio[]>([]);
  @Input() set locales(n: Negocio[]) {
    this.lista.set(n);
  }
  private sanitizer = inject(DomSanitizer);
  abierto = signal(false);
  origen = signal<{ lat: number; lon: number } | null>(null);
  aviso = signal('');
  seleccion = signal<number | null>(null);
  distancia(n: Negocio) {
    const o = this.origen();
    if (!o) return 0;
    const rad = Math.PI / 180;
    const a =
      Math.sin(((n.latitud! - o.lat) * rad) / 2) ** 2 +
      Math.cos(o.lat * rad) *
        Math.cos(n.latitud! * rad) *
        Math.sin(((n.longitud! - o.lon) * rad) / 2) ** 2;
    return 12742 * Math.asin(Math.sqrt(Math.min(1, a)));
  }
  ordenados = computed(() =>
    this.lista()
      .filter((n) => n.latitud != null && n.longitud != null)
      .sort((a, b) => this.distancia(a) - this.distancia(b)),
  );
  actual = computed<Negocio | undefined>(
    () => this.ordenados().find((n) => n.id === this.seleccion()) ?? this.ordenados()[0],
  );
  url = computed(() => {
    const n = this.actual();
    const x = n?.longitud ?? -79.03,
      y = n?.latitud ?? -8.11;
    return this.sanitizer.bypassSecurityTrustResourceUrl(
      'https://www.openstreetmap.org/export/embed.html?layer=mapnik&bbox=' +
        [x - 0.012, y - 0.007, x + 0.012, y + 0.007].join(',') +
        '&marker=' +
        y +
        ',' +
        x,
    );
  });
  ubicar() {
    if (!navigator.geolocation) {
      this.aviso.set('Puedes seleccionar un local manualmente.');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (p) => {
        this.origen.set({ lat: p.coords.latitude, lon: p.coords.longitude });
        this.seleccion.set(null);
        this.aviso.set('Locales ordenados por distancia aproximada en línea recta.');
      },
      () => this.aviso.set('Ubicación no disponible. Selecciona el local manualmente.'),
      { timeout: 10000 },
    );
  }
}
