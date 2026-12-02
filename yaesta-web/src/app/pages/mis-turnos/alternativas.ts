import { Component, Input, Output, EventEmitter, inject, signal } from '@angular/core';
import { CurrencyPipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { NegocioService } from '../../services/negocio.service';
import { Negocio } from '../../models/negocio';
import { PlusService, Alternativa } from '../../services/plus.service';
@Component({
  selector: 'app-alternativas',
  imports: [FormsModule, CurrencyPipe],
  template: `
    <section class="alternativas">
      <h3>¿No puedes esperar?</h3>
      <p>
        Encuentra otra opción cercana para tu servicio. Revisar opciones
        conserva tu turno.
      </p>
      <button [disabled]="ocupado()" (click)="ubicar()">Buscar cerca de mí</button>
      <details (toggle)="$any($event.target).open && cargarLugares()">
        <summary>Buscar cerca de una sede o distrito</summary>
        <label>Punto de referencia
          <select [disabled]="ocupado()" [(ngModel)]="referencia" (ngModelChange)="limpiarOpciones()">
            <option [ngValue]="null">Elige una ubicación</option>
            @for(n of lugares();track n.id){<option [ngValue]="n">{{n.distrito}} · {{n.nombre}} · {{n.direccion}}</option>}
          </select>
        </label>
        <button [disabled]="ocupado() || !referencia" (click)="buscarReferencia()">Buscar cerca de este lugar</button>
        @if(lugaresListos && !lugares().length){<p>No hay sedes con ubicación registrada.</p>}
      </details>
      @if (error()) {
        <p role="alert">{{ error() }}</p>
      }
      @if (buscado() && !opciones().length) {
        <p>
          No encontramos alternativas con disponibilidad reciente y espera conocida. Conservas tu
          turno.
        </p>
      }
      @for (a of opciones(); track a.servicioId) {
        <article>
          <h4>{{ a.negocio }}</h4>
          <p>{{ a.servicio }} · {{ a.distanciaKm }} km en línea recta</p>
          <p>
            Espera aproximada: {{ a.esperaMinutos }} min · Atención: {{ a.duracionMinutos }} min
          </p>
          <strong>{{ a.precioFinal | currency: 'PEN' : 'S/ ' }}</strong>
          @if (a.descuento) {
            <span> · {{ a.descuento }} % de beneficio por demora</span>
          }
          @if (elegida()?.servicioId === a.servicioId) {
            <p>
              Cambiarás de {{sedeActual}} a {{a.negocio}} para {{a.servicio}}. Confirma el tiempo que necesitas para llegar: el negocio no te llamará antes de que
              termine ese plazo. Después se aplica su cola y tolerancia. Al confirmar se cancelará
              tu turno actual. Precio aceptado: {{ a.precioFinal | currency: 'PEN' : 'S/ ' }}.
            </p>
            <label
              >¿Cuántos minutos necesitas para llegar?
              <input type="number" min="1" max="60" [(ngModel)]="minutosTraslado"
            /></label>
            <button
              [disabled]="ocupado() || minutosTraslado < 1 || minutosTraslado > 60"
              (click)="cambiar(a)"
            >
              Confirmar cambio de negocio</button
            ><button [disabled]="ocupado()" (click)="elegida.set(null)">Conservar mi turno</button>
          } @else {
            <button [disabled]="ocupado()" (click)="elegir(a)">Revisar cambio</button>
          }
        </article>
      }
      <p class="nota">
        Las distancias no son rutas de viaje. Confirma el servicio y las condiciones del local. El
        beneficio se fija al confirmar y no se combina con saldo.
      </p>
    </section>
  `,
  styles: [
    `
      .alternativas {
        margin-top: 20px;
        padding: 18px;
        background: #f0f6f4;
        border-radius: 14px;
      }
      button {
        padding: 11px 14px;
        margin: 8px 8px 8px 0;
        border: 0;
        border-radius: 8px;
        background: #a54f35;
        color: white;
      }
      button:disabled {
        opacity: 0.5;
      }
      article {
        border-top: 1px solid #c3d8d1;
        margin-top: 16px;
        padding-top: 14px;
      }
      label {
        display: block;
        margin: 10px 0;
      }
      input {
        padding: 8px;
        max-width: 160px;
        margin-left: 8px;
      }
      .nota {
        font-size: 12px;
      }
      p {
        line-height: 1.6;
      }
    `,
  ],
})
export class Alternativas {
  @Input({ required: true }) turnoId!: number;
  @Input() sedeActual = '';
  private negocios = inject(NegocioService);
  lugares=signal<Negocio[]>([]);
  lugaresListos=false;
  private cargandoLugares=false;
  referencia: Negocio|null=null;
  cargarLugares(){
    if(this.lugaresListos || this.cargandoLugares)return;
    this.cargandoLugares=true;
    this.negocios.listar().subscribe({
      next:lista=>{this.lugares.set(lista.filter(n=>n.latitud!=null && n.longitud!=null)
        .sort((a,b)=>a.distrito.localeCompare(b.distrito)||a.nombre.localeCompare(b.nombre)));
        this.lugaresListos=true;this.cargandoLugares=false;},
      error:()=>{this.cargandoLugares=false;this.error.set('No pudimos cargar los lugares de referencia.');}
    });
  }
  limpiarOpciones(){this.opciones.set([]);this.elegida.set(null);this.buscado.set(false);}
  buscarReferencia(){
    if(!this.referencia)return;
    this.latitud=this.referencia.latitud??null;this.longitud=this.referencia.longitud??null;this.buscar();
  }
  @Output() cambiado = new EventEmitter<void>();
  private api = inject(PlusService);
  readonly opciones = signal<Alternativa[]>([]);
  readonly elegida = signal<Alternativa | null>(null);
  readonly error = signal('');
  readonly ocupado = signal(false);
  readonly buscado = signal(false);
  minutosTraslado = 10;
  latitud: number | null = null;
  longitud: number | null = null;
  ubicar() {
    if (!navigator.geolocation) {
      this.error.set('Selecciona una ubicación manualmente.');
      return;
    }
    this.ocupado.set(true); this.limpiarOpciones();
    navigator.geolocation.getCurrentPosition(
      (p) => {
        this.ocupado.set(false); this.referencia=null;
        this.latitud = p.coords.latitude;
        this.longitud = p.coords.longitude;
        this.buscar();
      },
      () => {this.ocupado.set(false);this.error.set('Puedes elegir un punto de referencia por distrito.');},
      {timeout:10000},
    );
  }
  buscar() {
    if (this.latitud === null || this.longitud === null || this.ocupado()) return;
    this.ocupado.set(true);
    this.error.set('');
    this.limpiarOpciones();
    this.api
      .get<Alternativa[]>(
        `/api/turnos/${this.turnoId}/alternativas?latitud=${this.latitud}&longitud=${this.longitud}`,
      )
      .subscribe({
        next: (a) => {
          this.opciones.set(a);
          this.buscado.set(true);
          this.ocupado.set(false);
        },
        error: (e) => {
          this.error.set(e.error?.data?.mensaje || 'No se pudo consultar');
          this.ocupado.set(false);
        },
      });
  }
  elegir(a: Alternativa) {
    this.minutosTraslado = Math.min(60, Math.max(1, Math.ceil(a.distanciaKm * 4)));
    this.elegida.set(a);
  }
  cambiar(a: Alternativa) {
    if (this.ocupado()) return;
    this.ocupado.set(true);
    this.error.set('');
    this.api
      .post(`/api/turnos/${this.turnoId}/derivacion`, {
        servicioId: a.servicioId,
        precioAceptado: a.precioFinal,
        minutosTraslado: this.minutosTraslado,
      })
      .subscribe({
        next: () => {
          this.opciones.set([]);
          this.elegida.set(null);
          this.ocupado.set(false);
          this.cambiado.emit();
        },
        error: (e) => {
          this.error.set(
            e.error?.data?.mensaje ||
              'No se pudo cambiar. Conservas tu turno si la operación no fue confirmada. Actualiza Mis turnos antes de reintentar.',
          );
          this.ocupado.set(false);
        },
      });
  }
}
