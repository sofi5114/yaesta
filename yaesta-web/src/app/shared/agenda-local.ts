import { Component, Input, output, OnDestroy, OnChanges, SimpleChanges, inject, signal } from '@angular/core';
import { TareaSede } from './tareas-sede';
import { finalize, Subscription } from 'rxjs';
import { RouterLink } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { AuthService } from '../services/auth.service';

interface Producto {
  id: number;
  nombre: string;
  precio: number;
}
export interface Cita {
  id: number;
  inicio: string;
  servicio: string;
  local: string;
  cliente: string;
  precio: number;
}
interface Horario {
  apertura: string;
  cierre: string;
  promoHasta: string;
}

@Component({
  selector: 'app-citas',
  template: ` <section class="agenda-box">
    <h2>{{ local ? 'Agenda del local' : 'Mis citas programadas' }}</h2>
    @for (c of visibles(); track c.id) {
      <p>
        <strong>{{ c.inicio }}</strong> · {{ c.servicio }} · {{ local ? c.cliente : c.local }} · S/
        {{ c.precio.toFixed(2) }}
        @if (!local) {
          <button [disabled]="enviando()" (click)="abrir(c, dialogo)">Cancelar cita</button>
        }
      </p>
    } @empty {
      @if (listo()) {
        <p>No hay citas próximas.</p>
      }
    }
    <dialog #dialogo aria-label="Confirmar cancelación de cita" (cancel)="enviando() && $event.preventDefault()" (close)="pendiente.set(null)">
      @if (pendiente(); as cita) {
        <h3>¿Cancelar esta cita?</h3>
        <p>{{cita.local}} · {{cita.servicio}}</p>
        <p>Fecha: {{cita.inicio.slice(0,10)}} · Hora: {{cita.inicio.slice(11,16)}} (Perú)</p>
        <button autofocus [disabled]="enviando()" (click)="dialogo.close()">Conservar cita</button>
        <button [disabled]="enviando()" (click)="cancelar(dialogo)">Confirmar cancelación</button>
        @if(error()){<p role="alert">{{error()}}</p>}
      }
    </dialog>
    @if (aviso()) {<p role="status">{{aviso()}}</p>}
    @if (error() && !pendiente()) {
      <p role="alert">{{ error() }}</p>
    }
  </section>`,
})
export class ListaCitas implements OnChanges, OnDestroy {
  @Input() local?: number;
  private solicitud?: Subscription;
  private iniciada=false;
  @Input() diaElegido:string|null=null;
  cambios=output<Cita[]>();
  visibles(){return this.citas().filter(c=>!this.diaElegido || c.inicio.slice(0,10)===this.diaElegido);}

  private http = inject(HttpClient);
  citas = signal<Cita[]>([]);
  listo = signal(false);
  error = signal('');
  ngOnChanges(cambios:SimpleChanges) {
    if(!this.iniciada || cambios['local']) {
      this.iniciada=true;
      this.cargar();
    }
  }
  ngOnDestroy(){this.solicitud?.unsubscribe();}
  cargar() {
    const ruta = this.local ? this.local + '/gestion/citas' : 'mis-citas';
    this.solicitud?.unsubscribe();
    this.citas.set([]); this.listo.set(false); this.error.set('');
    this.solicitud=this.http.get<Cita[]>('/api/agenda/' + ruta).subscribe({
      next: (r) => {
        this.citas.set(r);
        this.cambios.emit(r);
        this.listo.set(true);
        this.error.set('');
      },
      error: () => this.error.set('No se pudo consultar la agenda.'),
    });
  }
  readonly pendiente = signal<Cita|null>(null);
  readonly enviando = signal(false);
  readonly aviso = signal('');
  abrir(cita: Cita, dialogo: HTMLDialogElement) {
    this.error.set(''); this.aviso.set(''); this.pendiente.set(cita); dialogo.showModal();
  }
  cancelar(dialogo: HTMLDialogElement) {
    const cita = this.pendiente();
    if (!cita || this.enviando()) return;
    const id = cita.id;
    this.enviando.set(true);
    this.http
      .delete('/api/agenda/mis-citas/' + id)
      .subscribe({
        next: () => {
          this.enviando.set(false); dialogo.close();
          this.citas.update(lista=>lista.filter(c=>c.id!==id)); this.cambios.emit(this.citas());
          this.aviso.set('Cita cancelada en ' + cita.local + '.'); this.cargar();
        },
        error: () => {this.enviando.set(false); this.error.set('No se pudo cancelar la cita. Intenta nuevamente.');},
      });
  }
}

@Component({
  selector: 'app-agenda-local',
  imports: [FormsModule, ListaCitas, RouterLink],
  template: ` <section [class.agenda-box]="!gestion || seccion !== 'productos'">
      @if (gestion) {
        @if(seccion === 'horarios'){<h2>Horario de citas</h2>
        <form #horarioForm="ngForm" (ngSubmit)="horarioForm.valid && guardarHorario()">
          <label>Apertura<input type="time" name="abre" [(ngModel)]="abre" required /></label>
          <label>Cierre<input type="time" name="cierra" [(ngModel)]="cierra" required /></label>
          <button [disabled]="guardando() || horarioForm.invalid">{{guardando() === 'horarios' ? 'Guardando…' : 'Guardar horario'}}</button>
        </form>
        } @if(seccion === 'promociones'){<h2>Promoción semanal</h2>
        <p>10 % en citas y 15 % para miembros Plus que tengan este local en favoritos.</p>
        <button [disabled]="guardando()" (click)="campana()">{{guardando() === 'promociones' ? 'Guardando…' : 'Activar por 7 días desde hoy'}}</button>
        } @if(seccion === 'citas'){<app-citas [local]="local" />}
      } @else {
        <h2>Reservar para otro día</h2>
        @if (horario(); as h) {
          <p>
            Atención diaria de {{ h.apertura.slice(0, 5) }} a {{ h.cierre.slice(0, 5) }} · Hora de
            Perú
          </p>
        }
        @if (auth.usuario()?.rol === 'CLIENTE' || previa) {
          @if (servicio) {
            <div class="agenda-form">
              <label
                >Fecha<input
                  type="date"
                  [min]="hoy" [max]="limite"
                  [ngModel]="dia"
                  (ngModelChange)="cambiarDia($event)"
              /></label>
              <label
                >Horas disponibles<select [disabled]="buscando() || !horas().length" [(ngModel)]="hora" (ngModelChange)="cambiarHora($event)">
                  <option value="">Elige una hora</option>
                  @for (h of horas(); track h) {
                    <option [value]="h">{{ h }}</option>
                  }
                </select></label
              >
              <button [disabled]="!hora || ocupado()" (click)="reservar()">{{previa ? 'Ver confirmación de ejemplo' : 'Confirmar cita'}}</button>
            </div>
            @if (buscando()) { <p role="status">Buscando horarios...</p> }
            @if (errorHoras()) { <p role="alert">{{ errorHoras() }}</p> }
            @if (sinHoras() && !buscando()) {
              <p role="status">{{ agotado() || dia === limite ? 'No quedan horarios dentro del periodo de reserva.' : 'No quedan horas disponibles para esta fecha.' }}</p>
              @if (!agotado() && dia < limite) {
                <button type="button" (click)="siguienteDia()">Ir al siguiente día disponible</button>
              }
            }
          } @else {
            <p>Elige uno de los servicios para consultar sus horarios.</p>
          }
        } @else if (!auth.usuario()) {
          @if (servicio) {
            <div class="agenda-form">
              <label>Fecha preferida<input type="date" [min]="hoy" [max]="limite" [ngModel]="dia"
                (ngModelChange)="cambiarDia($event)" /></label>
              <label>Hora preferida (opcional)<input type="time" [ngModel]="hora"
                (ngModelChange)="cambiarHora($event)" /></label>
            </div>
            <p>Al ingresar comprobaremos si esa hora sigue disponible.</p>
          }
          <a routerLink="/login" [queryParams]="{volver}">Iniciar sesión para reservar una cita</a>
        }
      }
      @if (avisoFecha()) { <p role="alert">{{ avisoFecha() }}</p> }
      @if (mensaje()) {
        <p role="status">{{ mensaje() }}</p>
      }
      @if (error()) {
        <p role="alert">{{ error() }}</p>
      }
    </section>
    <ng-content />
    @if(!gestion || seccion === 'productos'){<section class="agenda-box">
      <h2>Productos del local</h2>
      @for (p of productos(); track p.id) {
        <p>
          {{ p.nombre }} · <strong>S/ {{ p.precio.toFixed(2) }}</strong>
          @if (gestion) {
            <button [disabled]="guardando()" (click)="editar(p)">Editar</button>
          }
        </p>
      } @empty {
        <p>Aún no hay productos.</p>
      }
      @if (gestion) {
        <form #productoForm="ngForm" (ngSubmit)="productoForm.valid && guardarProducto()">
          <label
            >Nombre del producto<input
              name="producto"
              [(ngModel)]="nombre"
              maxlength="100"
              required
          /></label>
          <label
            >Precio en soles<input
              type="number"
              name="precio"
              min="0"
              step="0.01"
              [(ngModel)]="precio"
              required
          /></label>
          <button [disabled]="guardando() || productoForm.invalid">{{ guardando() === 'productos' ? 'Guardando…' : productoId ? 'Guardar cambios' : 'Agregar producto' }}</button>
          @if (productoId) {
            <button type="button" [disabled]="guardando()" (click)="limpiar()">Cancelar edición</button>
          }
        </form>
      }
    </section>}`,
})
export class AgendaLocal implements OnChanges, OnDestroy {
  @Input({ required: true }) local!: number;
  @Input() servicio?: number;
  @Input() gestion = false;
  @Input() seccion: TareaSede = 'horarios';
  readonly guardando = signal<TareaSede | null>(null);
  private iniciarGuardado(tarea: TareaSede) {
    if (this.guardando()) return false;
    this.guardando.set(tarea);
    this.error.set('');
    this.mensaje.set('');
    return true;
  }
  @Input() fechaInicial = '';
  @Input() horaInicial = '';
  @Input() volver = '/';
  readonly preferencia = output<{fecha: string; hora: string}>();
  private horaPendiente = '';
  readonly auth = inject(AuthService);
  private http = inject(HttpClient);
  private pedido?: Subscription;
  readonly buscando = signal(false);
  readonly agotado = signal(false);
  readonly errorHoras = signal('');
  readonly avisoFecha = signal('');
  private readonly horaLima = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'America/Lima', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23'
  });
  private readonly reloj = signal(this.horaLima.format(new Date()));
  private temporizador?: ReturnType<typeof setInterval>;
  ngOnInit() {
    if (!this.gestion) this.temporizador = setInterval(() => this.reloj.set(this.horaLima.format(new Date())), 1000);
  }
  enHorarioCola() {
    const h = this.horario();
    const hora = this.reloj();
    return !!h && hora >= h.apertura && hora < h.cierre;
  }
  ngOnDestroy() { this.pedido?.unsubscribe(); clearInterval(this.temporizador); }
  readonly hoy = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Lima' }).format(new Date());
  readonly limite = new Date(Date.parse(this.hoy + 'T00:00:00Z') + 90 * 86400000).toISOString().slice(0,10);
  dia = this.hoy;

  private fechaValida(dia: string) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dia) || dia < this.hoy || dia > this.limite) return false;
    const instante = Date.parse(dia + 'T00:00:00Z');
    return Number.isFinite(instante) && new Date(instante).toISOString().startsWith(dia);
  }
  hora = '';
  abre = '';
  cierra = '';
  nombre = '';
  precio: number | null = null;
  productoId: number | null = null;
  horario = signal<Horario | null>(null);
  horas = signal<string[]>([]);
  productos = signal<Producto[]>([]);
  mensaje = signal('');
  error = signal('');
  ocupado = signal(false);
  sinHoras = signal(false);
  get previa(){return !this.gestion && this.auth.usuario()?.rol==='NEGOCIO';}
  get base() {
    return '/api/agenda/' + this.local;
  }
  ngOnChanges(c: SimpleChanges) {
    if (c['local']) {
      this.horario.set(null);
      this.dia = this.fechaInicial || this.hoy;
      const valida = this.fechaValida(this.dia);
      if (!valida) {
        this.dia = this.hoy;
        this.avisoFecha.set('La fecha anterior está fuera del periodo de reserva. Elige una nueva fecha.');
      }
      this.horaPendiente = valida ? this.horaInicial : '';
      this.hora = this.horaPendiente;
      this.cargarProductos();
      this.http.get<Horario>(this.base + '/horario').subscribe({
        next: (h) => {
          this.horario.set(h);
          this.abre = h.apertura.slice(0, 5);
          this.cierra = h.cierre.slice(0, 5);
        },
        error: (e) => this.fallo(e),
      });
    }
    if (c['servicio']?.previousValue && c['servicio'].previousValue !== this.servicio) {
      this.horaPendiente = '';
    }
    if (c['local'] || c['servicio']) {
      this.mensaje.set('');
      this.consultar();
    }
  }
  cambiarDia(dia: string) {
    this.dia = this.fechaValida(dia) ? dia : '';
    this.avisoFecha.set(this.dia ? '' : 'Elige una fecha desde hoy hasta ' + this.limite + '.');
    this.mensaje.set('');
    this.horaPendiente = '';
    this.hora = '';
    this.preferencia.emit({fecha: this.dia, hora: ''});
    this.consultar();
  }
  cambiarHora(hora: string) {
    this.hora = hora;
    this.preferencia.emit({fecha: this.dia, hora});
  }
  consultar() {
    this.pedido?.unsubscribe();
    this.buscando.set(false);
    this.agotado.set(false);
    this.errorHoras.set('');
    this.hora = !this.auth.usuario() ? this.horaPendiente : '';
    this.horas.set([]);
    this.sinHoras.set(false);
    if (!this.servicio || !this.dia || (!this.previa && this.auth.usuario()?.rol !== 'CLIENTE')) return;
    this.buscando.set(true);
    this.pedido = this.http
      .get<string[]>(this.base + (this.previa ? '/gestion/horas' : '/horas'), { params: { dia: this.dia, servicio: this.servicio } })
      .subscribe({
        next: (r) => {
          this.buscando.set(false);
            this.horas.set(r);
            this.sinHoras.set(!r.length);
            if (this.horaPendiente) {
              if (r.includes(this.horaPendiente)) this.hora = this.horaPendiente;
              else this.mensaje.set('La hora que elegiste ya no está disponible. Selecciona otra para continuar.');
              this.horaPendiente = '';
            }
        },
        error: (e) => {
          this.buscando.set(false);
          this.errorHoras.set(e.error?.data?.mensaje || 'No pudimos consultar los horarios.');
        },
      });
  }
  siguienteDia() {
    if (this.buscando() || !this.servicio || !this.sinHoras() || this.dia >= this.limite) return;
    this.buscando.set(true);
    this.errorHoras.set('');
    const url = this.base + (this.previa ? '/gestion' : '') + '/siguiente-dia';
    this.pedido = this.http.get<{dia: string | null; horas: string[]}>(url, {
      params: { dia: this.dia, servicio: this.servicio }
    }).subscribe({
      next: resultado => {
        this.buscando.set(false);
        if (!resultado.dia) {
          this.agotado.set(true);
          return;
        }
        this.dia = resultado.dia;
        this.horas.set(resultado.horas);
        this.sinHoras.set(false);
        this.hora = '';
        this.mensaje.set('Próximo día disponible: ' + this.dia + '. Elige una hora.');
        this.preferencia.emit({fecha: this.dia, hora: ''});
      },
      error: () => {
        this.buscando.set(false);
        this.errorHoras.set('No pudimos buscar el próximo día. Intenta otra vez.');
      }
    });
  }
  reservar() {
    if (this.ocupado() || !this.hora) return;
    if(this.previa){this.mensaje.set('Vista previa · '+this.dia+' a las '+this.hora+'. La hora sigue disponible.');return;}
    this.ocupado.set(true);
    this.error.set('');
    this.mensaje.set('');
    this.http
      .post<{ inicio: string; precio: number; descuento: number }>(this.base + '/reservar', {
        servicio: this.servicio,
        inicio: this.dia + 'T' + this.hora,
      })
      .subscribe({
        next: (r) => {
          this.ocupado.set(false);
          this.mensaje.set(
            'Cita confirmada para el ' +
              r.inicio.replace('T', ' ').slice(0, 16) +
              '. Total S/ ' +
              r.precio.toFixed(2) +
              (r.descuento ? ' con ' + r.descuento + '% de descuento.' : '.'),
          );
          this.consultar();
        },
        error: (e) => {
          this.ocupado.set(false);
          this.fallo(e);
          this.consultar();
        },
      });
  }
  cargarProductos() {
    this.http
      .get<Producto[]>(this.base + '/productos')
      .subscribe({ next: (p) => this.productos.set(p), error: (e) => this.fallo(e) });
  }
  campana() {
    if (!this.iniciarGuardado('promociones')) return;
    this.http
      .put(this.base + '/gestion/campana', {})
      .pipe(finalize(() => this.guardando.set(null)))
      .subscribe({
        next: () => this.exito('Promoción activa por siete días.'),
        error: (e) => this.fallo(e),
      });
  }
  guardarHorario() {
    if (!this.iniciarGuardado('horarios')) return;
    this.http
      .put(this.base + '/gestion/horario', { apertura: this.abre, cierre: this.cierra })
      .pipe(finalize(() => this.guardando.set(null)))
      .subscribe({ next: () => this.exito('Horario actualizado.'), error: (e) => this.fallo(e) });
  }
  editar(p: Producto) {
    this.productoId = p.id;
    this.nombre = p.nombre;
    this.precio = p.precio;
  }
  limpiar() {
    this.productoId = null;
    this.nombre = '';
    this.precio = null;
  }
  guardarProducto() {
    if (!this.nombre.trim() || this.precio === null || this.precio < 0) return;
    if (!this.iniciarGuardado('productos')) return;
    this.http
      .put(this.base + '/gestion/productos', {
        id: this.productoId,
        nombre: this.nombre,
        precio: this.precio,
      })
      .pipe(finalize(() => this.guardando.set(null)))
      .subscribe({
        next: () => {
          this.limpiar();
          this.cargarProductos();
          this.exito('Producto guardado.');
        },
        error: (e) => this.fallo(e),
      });
  }
  exito(texto: string) {
    this.error.set('');
    this.mensaje.set(texto);
  }
  fallo(e: HttpErrorResponse) {
    this.error.set(e.error?.data?.mensaje || 'No se pudo completar la operación.');
  }
}
