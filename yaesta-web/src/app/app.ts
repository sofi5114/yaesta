import { esFicha, retornoCliente } from './shared/retorno-cliente';
import { EnlacesLocales, rutaLocal } from './shared/enlace-local';
import {TelefonoLocal, PATRON_TELEFONO, telefonoNacional} from './shared/telefono-local';
import {HttpClient} from '@angular/common/http';
import {HostListener} from '@angular/core';
import {NavigationEnd} from '@angular/router';
import { FormsModule } from '@angular/forms';
import { Mapa } from './shared/mapa';
import { linkedSignal } from '@angular/core';
import { Subject, catchError, of, switchMap, timer } from 'rxjs';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { categoriaDeLocal, OPCIONES_CATEGORIA, CATEGORIAS } from './shared/categorias-visuales';
import { Component, computed, effect, inject, signal } from '@angular/core';
import { Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { Negocio } from './models/negocio';
import { NegocioService } from './services/negocio.service';
import { AuthService } from './services/auth.service';

@Component({
  selector: 'app-root',
  imports: [TelefonoLocal, FormsModule, Mapa, RouterLink, RouterOutlet],
  templateUrl: './app.html',
  styleUrl: './app.css',
})
export class App {
  parametrosAcceso() {
    const ruta = this.router.url;
    if (esFicha(ruta.split(/[?#]/)[0])) return { volver: retornoCliente(ruta) };
    if (['/registro', '/login'].includes(ruta.split('?')[0])) {
      const volver = this.router.parseUrl(ruta).queryParams['volver'];
      if (volver) return { volver: retornoCliente(volver) };
    }
    return {};
  }
  readonly rutaLocal = rutaLocal;
  readonly enlaces = inject(EnlacesLocales);
  readonly patronTelefono=PATRON_TELEFONO;
  private readonly servicio = inject(NegocioService);
  readonly auth = inject(AuthService);
  readonly router = inject(Router);
  get entradaNegocios() {
    const ruta = this.router.url.split(/[?#]/)[0];
    return ruta === '/registro-negocio' || ruta === '/portal-negocios';
  }
  readonly negocios = signal<Negocio[]>([]);
  readonly cargando = signal(true);
  readonly error = signal('');
  readonly busqueda = signal('');
  readonly distrito = signal('');
  readonly categoria = signal('Todos');
  readonly orden = signal<'recomendados' | 'nombre'>('recomendados');
  private http=inject(HttpClient);
  readonly cobertura=signal<string[]>([]);
  readonly indice=signal<{id:number;sede:number;nombre:string}[]>([]);
  readonly sugerir=signal(false);
  private coincide(texto:string,consulta:string) {
    const palabras=this.normalizar(texto).split(/[^a-z0-9]+/);
    return consulta.split(/\s+/).every(q=>palabras.some(p=>p.startsWith(q) || (q.endsWith('s') && p.startsWith(q.slice(0,-1)))));
  }
  readonly sugerencias=computed(()=>{
    const q=this.normalizar(this.busqueda());
    if(!q) return [];
    return this.filtrados().flatMap(local=>{
      const servicios=this.indice().filter(s=>s.sede===local.id && this.coincide(s.nombre+' '+local.nombre,q))
        .map(s=>({clave:'s'+s.id,local,titulo:s.nombre,servicio:s.id}));
      return servicios.length ? servicios : [{clave:'n'+local.id,local,titulo:local.categoria,servicio:0}];
    }).slice(0,8);
  });
  @HostListener('window:favoritos-actualizados') refrescarFavoritos(){if(this.auth.usuario()?.rol==='CLIENTE')this.leerFavoritos();}
  readonly categorias = computed(() => CATEGORIAS.map(c => ({
    ...c, imagen: this.negocios().find(n => this.categoriaDe(n).nombre === c.nombre)?.foto
  })));
  readonly distritos = computed(() =>
    [...new Set(this.negocios().map((n) => n.distrito))].sort((a, b) => a.localeCompare(b, 'es')),
  );
  readonly favoritos = signal<number[]>([]);
  readonly soloFavoritos = signal(false);
  readonly avisoError = signal('');
  readonly alertas = signal<
    { id: number; nombre: string; categoria: string; hasta: string; descuento: number }[]
  >([]);
  readonly filtrados = computed(() => {
    const texto = this.normalizar(this.busqueda());
    const lista = this.negocios().filter(
      (n) =>
        (!this.soloFavoritos() || this.favoritos().includes(n.id)) &&
        (!this.distrito() || n.distrito === this.distrito()) &&
        (this.categoria() === 'Todos' || this.categoriaDe(n).nombre === this.categoria()) &&
        this.coincide([n.nombre,n.categoria,n.distrito,this.categoriaDe(n).nombre,...this.indice().filter(s=>s.sede===n.id).map(s=>s.nombre)].join(" "),texto),
    );
    return this.orden() === 'nombre'
      ? [...lista].sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'))
      : this.mezclar(lista);
  });
  readonly tamano = computed(() => (this.categoria() === 'Todos' ? 6 : 3));
  readonly pagina = linkedSignal(() => {
    this.filtrados();
    return 0;
  });
  readonly paginas = computed(() => Math.ceil(this.filtrados().length / this.tamano()));
  readonly visibles = computed(() =>
    this.filtrados().slice(this.pagina() * this.tamano(), (this.pagina() + 1) * this.tamano()),
  );
  private mezclar(lista: Negocio[]) {
    const grupos = new Map<string, Negocio[]>();
    for (const n of lista) {
      const key = this.categoriaDe(n).nombre;
      if (!grupos.has(key)) grupos.set(key, []);
      grupos.get(key)!.push(n);
    }
    const salida: Negocio[] = [];
    for (let i = 0; salida.length < lista.length; i++) {
      for (const grupo of grupos.values()) if (grupo[i]) salida.push(grupo[i]);
    }
    return salida;
  }
  marcar(id: number) {
    const usuario = this.auth.usuario()?.id;
    this.servicio.favorito(id, !this.favoritos().includes(id)).subscribe({
      next: () => {
        if (usuario === this.auth.usuario()?.id) this.leerFavoritos();
      },
      error: () => this.avisoError.set('No se pudo guardar el favorito.'),
    });
  }
  leerFavoritos() {
    const usuario = this.auth.usuario()?.id;
    return this.servicio.favoritos().subscribe({
      next: (r) => {
        if (usuario === this.auth.usuario()?.id) this.favoritos.set(r);
      },
      error: () => this.avisoError.set('No se pudieron cargar los favoritos.'),
    });
  }
  readonly avisoOculto=signal('');
  readonly avisoDestacado=computed(()=>{
    const oferta=this.alertas()[0];
    if(!oferta)return null;
    const clave=[this.auth.usuario()?.id,oferta.id,oferta.hasta,oferta.descuento].join('-');
    return clave===this.avisoOculto()?null:{...oferta,clave};
  });
  cerrarAviso(){
    const a=this.avisoDestacado();
    if(a){this.avisoOculto.set(a.clave);try{sessionStorage.setItem('yaesta.aviso',a.clave);}catch{}}
  }
  notificaciones() {
    const usuario = this.auth.usuario()?.id;
    this.servicio.avisos().subscribe({
      next: (r) => {
        if (usuario === this.auth.usuario()?.id) this.alertas.set(r);
      },
      error: () => this.avisoError.set('No se pudieron cargar las promociones.'),
    });
  }
  private readonly preferencias = effect(() => {
    const usuario = this.auth.usuario();
    try{this.avisoOculto.set(sessionStorage.getItem('yaesta.aviso') || '');}catch{}
    this.soloFavoritos.set(false);
    this.favoritos.set([]);
    this.alertas.set([]);
    this.avisoError.set('');
    if (usuario?.rol === 'CLIENTE') {
      this.leerFavoritos();
      this.notificaciones();
    }
  });
  constructor() {
    this.consultaSlug.pipe(switchMap(f => f ? timer(200).pipe(
      switchMap(() => this.http.get<{slug:string}>('/api/negocios/vista-previa-url', {
        params: {nombre: f.nombre, distrito: f.distrito, direccion: f.direccion || ''}
      })), catchError(() => of({slug:''}))
    ) : of({slug:''})), takeUntilDestroyed()).subscribe(r => this.slugPrevio.set(r.slug));
    this.http.get<string[]>('/api/negocios/distritos').subscribe({next:d=>this.cobertura.set(d),error:()=>this.avisoFicha.set('No se pudieron cargar los distritos.')});
    this.router.events.subscribe(e=>{
      if (e instanceof NavigationEnd && e.urlAfterRedirects.split(/[?#]/)[0] === '/') {
        const params = this.router.parseUrl(e.urlAfterRedirects).queryParams;
        this.busqueda.set(String(params['q'] ?? ''));
        this.distrito.set(String(params['distrito'] ?? ''));
        this.categoria.set(String(params['categoria'] ?? 'Todos'));
      }
      if(e instanceof NavigationEnd && e.urlAfterRedirects==='/?crear=1' && this.auth.usuario()?.rol==='NEGOCIO')this.abrirFicha();
    });
    effect((onCleanup) => {
      // Only session changes reload the catalogue; filter signals remain independent.
      this.auth.usuario();
      const consulta = this.cargar();
      onCleanup(() => consulta.unsubscribe());
    });
  }
  cargar() {
    this.http.get<{id:number;sede:number;nombre:string}[]>('/api/negocios/indice-servicios').subscribe({
      next:s=>this.indice.set(s),error:()=>this.avisoError.set('No se pudieron cargar las sugerencias de servicios.')});
    const propietario = this.auth.usuario()?.rol === 'NEGOCIO';
    this.cargando.set(true);
    this.error.set('');
    return (propietario ? this.servicio.misNegocios() : this.servicio.listar()).subscribe({
      next: (n) => {
        this.enlaces.actualizar(n);
        this.negocios.set(n);
        this.cargando.set(false);
      },
      error: () => {
        this.negocios.set([]);
        this.error.set('No pudimos cargar los negocios. Revisa tu conexión e intenta nuevamente.');
        this.cargando.set(false);
      },
    });
  }
  categoriaDe(n: Negocio) {
    const texto = this.normalizar(n.categoria);
    return CATEGORIAS.find((c) => c.claves.some((k) => texto.includes(k))) ?? CATEGORIAS[7];
  }
  readonly opcionesCategoria = OPCIONES_CATEGORIA;
  readonly slugPrevio = signal('');
  private readonly consultaSlug = new Subject<Negocio | null>();
  actualizarVistaPrevia() {
    this.slugPrevio.set('');
    this.consultaSlug.next(this.ficha && !this.ficha.id && this.ficha.nombre.trim() ? {...this.ficha} : null);
  }
  vistaPrevia(ficha: Negocio) {
    const slug = ficha.slug || this.slugPrevio();
    return slug ? '/' + categoriaDeLocal(ficha.categoria).ruta + '/' + slug : '';
  }
  ficha: Negocio | null = null;
  guardando = signal(false);
  avisoFicha = signal('');
  abrirFicha(local?: Negocio, sede = false) {
    this.avisoFicha.set('');
    this.ficha = local && !sede ? {...local, categoria:categoriaDeLocal(local.categoria).opcion, capacidadSimultanea:local.capacidadSimultanea ?? 1, contacto:telefonoNacional(local.contacto??"")} : {
      id: 0, capacidadSimultanea:1, nombre: sede ? local!.nombre + ' · ' : '', categoria: local ? categoriaDeLocal(local.categoria).opcion : 'Barbería',
      distrito: '', direccion: '', contacto: '', foto: '', matrizId: sede ? local!.matrizId ?? local!.id : null
    };
    this.actualizarVistaPrevia();
    setTimeout(() => document.getElementById('ficha-local')?.scrollIntoView({block:'center'}));
  }
  capacidadValida(valor?: number) { return Number.isInteger(valor) && (valor ?? 0) >= 1; }
  guardarFicha() {
    if (!this.ficha || this.guardando()) return;
    this.guardando.set(true);
    this.servicio.guardar(this.ficha).subscribe({
      next: (id) => {
        this.guardando.set(false); this.ficha=null; this.limpiar(); this.cargar(); this.avisoFicha.set('Local guardado.');
        if(typeof id==='number')void this.router.navigate(['/tablero'],{queryParams:{sede:id}});
      },
      error: () => {this.guardando.set(false); this.avisoFicha.set('Revisa los datos y la dirección de la foto.');}
    });
  }
  nombreMatriz(id: number) {
    return this.negocios().find(n => n.id === id)?.nombre ?? 'negocio principal';
  }
  fotoClase(n: Negocio) {
    return 'f-' + this.categoriaDe(n).foto;
  }
  elegirCategoria(nombre: string) {
    this.categoria.set(this.categoria() === nombre ? 'Todos' : nombre);
    this.actualizarUrl();
    this.irAlCatalogo();
  }
  limpiar() {
    this.soloFavoritos.set(false);
    this.busqueda.set('');
    this.distrito.set('');
    this.categoria.set('Todos');
    this.orden.set('recomendados');
    this.actualizarUrl();
  }
  actualizarUrl(reemplazar = false) {
    void this.router.navigate(['/'], {
      queryParamsHandling: 'merge',
      queryParams: {
        q: this.busqueda() || null,
        distrito: this.distrito() || null,
        categoria: this.categoria() === 'Todos' ? null : this.categoria()
      },
      replaceUrl: reemplazar
    });
  }
  buscar(event: Event) {
    event.preventDefault();
    this.sugerir.set(false);
    this.actualizarUrl();
    this.irAlCatalogo();
  }
  irAlCatalogo() {
    document.getElementById('catalogo')?.scrollIntoView({
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches
        ? 'instant'
        : 'smooth',
      block: 'start',
    });
  }
  iniciales(nombre: string) {
    return nombre
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((x) => x[0])
      .join('');
  }
  private normalizar(s: string) {
    return s
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .trim();
  }
  cerrarSesion() {
    this.ficha = null;
    this.avisoFicha.set('');
    this.auth.cerrarSesion();
    void this.router.navigateByUrl('/');
  }
}
