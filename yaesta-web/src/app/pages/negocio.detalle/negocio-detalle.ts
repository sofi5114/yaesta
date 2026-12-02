import { PasoCliente, retornoCliente } from '../../shared/retorno-cliente';
import { idDelLocal, rutaLocal } from '../../shared/enlace-local';
import { AgendaLocal } from '../../shared/agenda-local';
import { categoriaDeLocal, fotoCategoria } from '../../shared/categorias-visuales';
import { VistaCabecera } from '../../shared/vista-cabecera';
import { Canal } from './canal';
import { CurrencyPipe } from '@angular/common';
import { Component, DestroyRef, inject, signal } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { map, switchMap } from 'rxjs';

import { Negocio } from '../../models/negocio';
import { Pagina, Servicio } from '../../models/servicio';
import { NegocioService } from '../../services/negocio.service';
import { ServicioService } from '../../services/servicio.service';

import { HttpErrorResponse } from '@angular/common/http';

import { AuthService } from '../../services/auth.service';
import { TurnoService } from '../../services/turno.service';
import { Turno } from '../../models/turno';

@Component({
  selector: 'app-negocio-detalle',
  imports: [AgendaLocal, VistaCabecera, CurrencyPipe, RouterLink, Canal],
  templateUrl: './negocio-detalle.html',
  styleUrl: './negocio-detalle.css',
})
export class NegocioDetalle {
  readonly rutaLocal = rutaLocal;
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  readonly fotoCategoria = fotoCategoria;
  private readonly ruta = inject(ActivatedRoute);
  private readonly negocios = inject(NegocioService);
  private readonly servicios = inject(ServicioService);

  private readonly turnos = inject(TurnoService);

  readonly negocio = signal<Negocio | null>(null);
  readonly resultado = signal<Pagina<Servicio> | null>(null);
  readonly seleccionado = signal<Servicio | null>(null);
  readonly cargando = signal(true);
  readonly cambiandoPagina = signal(false);
  readonly error = signal('');
  readonly errorPagina = signal('');
  readonly auth = inject(AuthService);
  readonly solicitando = signal(false);
  readonly errorTurno = signal('');
  readonly turnoCreado = signal<Turno | null>(null);

  readonly fechaInicial = this.ruta.snapshot.queryParamMap.get('fecha') ?? '';
  readonly horaInicial = this.ruta.snapshot.queryParamMap.get('hora') ?? '';
  fecha = this.fechaInicial;
  hora = this.horaInicial;

  retorno(paso: PasoCliente) {
    const local = this.negocio();
    if (!local) return '/';
    const params = new URLSearchParams({paso});
    const servicio = this.seleccionado();
    if (servicio) params.set('servicio', String(servicio.id));
    if (paso === 'reserva') {
      if (this.fecha) params.set('fecha', this.fecha);
      if (this.hora) params.set('hora', this.hora);
    }
    return retornoCliente(rutaLocal(local) + '?' + params.toString());
  }

  elegir(servicio: Servicio) {
    this.seleccionado.set(servicio);
    this.hora = '';
    this.actualizarBorrador();
  }

  cambiarFechaHora(datos: {fecha: string; hora: string}) {
    this.fecha = datos.fecha;
    this.hora = datos.hora;
    this.actualizarBorrador();
  }

  private actualizarBorrador() {
    // El enlace de acceso de la cabecera también puede recuperar la selección.
    void this.router.navigate([], {
      relativeTo: this.ruta, replaceUrl: true, queryParamsHandling: 'merge',
      queryParams: {servicio: this.seleccionado()?.id, paso: 'reserva',
        fecha: this.fecha || null, hora: this.hora || null}
    });
  }

  tituloServicios(categoria: string) {
    const titulos: Record<string, string> = {
      veterinaria: 'Elige la atención para tu mascota',
      barberia: 'Elige tu servicio de barbería',
      'salon-de-unas': 'Elige tu servicio de uñas',
      restaurante: 'Elige tu atención en el restaurante',
      cafeteria: 'Elige tu atención en la cafetería',
      taller: 'Elige el servicio de taller',
      lavanderia: 'Elige el servicio para tus prendas'
    };
    return titulos[categoriaDeLocal(categoria).ruta] ?? 'Elige un servicio del local';
  }

  constructor() {
    this.cargar();
  }

  cargar() {
    const segmento = this.ruta.snapshot.paramMap.get('id') ?? '';
    const anterior = idDelLocal(segmento);
    const ficha = anterior === null
      ? this.negocios.buscarPorEnlace(segmento)
      : this.negocios.buscar(anterior);
    this.cargando.set(true);
    this.error.set('');
    ficha.pipe(switchMap(negocio => this.servicios.listar(negocio.id).pipe(
      map(servicios => ({ negocio, servicios }))
    ))).subscribe({
      next: (datos) => {
        if (this.destroyRef.destroyed) return;
        const id = datos.negocio.id;
        const canonico = datos.negocio.slug;
        if (canonico && this.ruta.snapshot.url.map(s => s.path).join('/') !== rutaLocal(datos.negocio).slice(1)) {
          void this.router.navigate([rutaLocal(datos.negocio)], {
            replaceUrl: true, queryParamsHandling: 'preserve', preserveFragment: true
          });
          return;
        }
        this.negocio.set(datos.negocio);
        this.resultado.set(datos.servicios);
        const idServicio=Number(this.ruta.snapshot.queryParamMap.get('servicio'));
        if(idServicio){
          const visible=datos.servicios.contenido.find(s=>s.id===idServicio);
          if(visible)this.seleccionado.set(visible);
          else this.servicios.buscar(id,idServicio).subscribe({next:s=>this.seleccionado.set(s),error:()=>this.errorPagina.set('El servicio ya no está disponible.')});
        }
        this.cargando.set(false);
        const paso = this.ruta.snapshot.queryParamMap.get('paso');
        if (paso === 'reserva' || paso === 'cola') {
          requestAnimationFrame(() => {
            if (!this.destroyRef.destroyed) document.getElementById(paso)?.focus();
          });
        }
      },
      error: () => {
        this.error.set('No pudimos abrir este negocio. Revisa tu conexión e intenta nuevamente.');
        this.cargando.set(false);
      },
    });
  }

  cambiarPagina(pagina: number) {
    const negocio = this.negocio();
    const resultado = this.resultado();

    if (
      !negocio ||
      !resultado ||
      this.cambiandoPagina() ||
      pagina < 0 ||
      pagina >= resultado.totalPaginas
    ) {
      return;
    }

    this.cambiandoPagina.set(true);
    this.errorPagina.set('');

    this.servicios.listar(negocio.id, pagina).subscribe({
      next: (datos) => {
        this.resultado.set(datos);
        this.cambiandoPagina.set(false);
      },
      error: () => {
        this.errorPagina.set('No pudimos cargar esa página.');
        this.cambiandoPagina.set(false);
      },
    });
  }
  sacarTurno() {
    const negocio = this.negocio();
    const servicio = this.seleccionado();

    if (!negocio || !servicio || this.solicitando() || this.turnoCreado()) {
      return;
    }

    if (this.auth.usuario()?.rol !== 'CLIENTE') {
      this.errorTurno.set('Inicia sesión con una cuenta de cliente para sacar turno.');
      return;
    }

    this.solicitando.set(true);
    this.errorTurno.set('');

    this.turnos.solicitar(negocio.id, servicio.id).subscribe({
      next: (turno) => {
        this.turnoCreado.set(turno);
        this.solicitando.set(false);
      },
      error: (respuesta: HttpErrorResponse) => {
        this.solicitando.set(false);

        const mensaje = respuesta.error?.data?.mensaje;

        this.errorTurno.set(
          respuesta.status === 401
            ? 'Tu sesión venció. Inicia sesión nuevamente.'
            : typeof mensaje === 'string'
              ? mensaje
              : 'No pudimos registrar el turno. Intenta nuevamente.',
        );
      },
    });
  }
}
