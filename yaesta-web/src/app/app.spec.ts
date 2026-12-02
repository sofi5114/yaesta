import {HttpClient} from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { signal } from '@angular/core';
import { of } from 'rxjs';
const locales = [
  { id: 1, nombre: 'Huella Sana', slug: 'huella-sana', categoria: 'Veterinaria', distrito: 'Trujillo' },
  { id: 2, nombre: 'Estudio 28', slug: 'estudio-veintiocho', categoria: 'Barbería', distrito: 'Víctor Larco Herrera' },
  { id: 3, nombre: 'Brillo Studio', slug: 'brillo-studio', categoria: 'Salón de uñas', distrito: 'Trujillo' },
];
import { App } from './app';
import { AuthService } from './services/auth.service';
import { NegocioService } from './services/negocio.service';

describe('Navegación de YAESTÁ', () => {
  const usuario = signal<any>(null);
  beforeEach(async () => {
    usuario.set(null);
    await TestBed.configureTestingModule({
      imports: [App],
      providers: [
        provideRouter([]),
        {provide: HttpClient, useValue:{get:()=>of([])}},
        { provide: AuthService, useValue: { usuario, cerrarSesion: () => usuario.set(null) } },
        {
          provide: NegocioService,
          useValue: {
            favoritos: () => of([]),
            avisos: () => of([]),
            listar: () => of(locales),
            misNegocios: () => of(locales),
          },
        },
      ],
    }).compileComponents();
  });
  it('mantiene el catálogo disponible sin membresía ni sesión', async () => {
    const f = TestBed.createComponent(App);
    await f.whenStable();
    expect(f.nativeElement.querySelector('h1')?.textContent).toContain('Tu tiempo vale.');
    const enlaces = Array.from<HTMLAnchorElement>(f.nativeElement.querySelectorAll('.cabecera-acciones a'));
    expect(enlaces.map(a => a.getAttribute('href'))).toEqual(['/registro-negocio', '/portal-negocios', '/login']);
    expect(enlaces[2].textContent).toContain('Ingresar');
    expect(f.nativeElement.querySelectorAll('.local').length).toBe(3);
  });
  it('permite acceder a Plus desde una cuenta de cliente', async () => {
    usuario.set({ id: 1, nombre: 'Ana', rol: 'CLIENTE' });
    const f = TestBed.createComponent(App);
    await f.whenStable();
    expect(f.nativeElement.querySelector('.cuenta-opciones a[href="/plus"]')).not.toBeNull();
    expect(f.nativeElement.querySelector('a[href="/turnos"]')).not.toBeNull();
  });
  it('conserva el panel del negocio al incorporar Plus', async () => {
    usuario.set({ id: 2, nombre: 'Local', rol: 'NEGOCIO' });
    const f = TestBed.createComponent(App);
    await f.whenStable();
    expect(f.nativeElement.querySelector('h1')?.textContent).toContain('Gestiona tu negocio');
    expect(f.nativeElement.querySelector('a[href="/plus"]')).not.toBeNull();
  });
  it('encuentra salones de uñas y veterinarias en las categorías visuales correspondientes', async () => {
    const f = TestBed.createComponent(App);
    await f.whenStable();
    f.componentInstance.categoria.set('Salones de uñas');
    f.detectChanges();
    expect(f.nativeElement.querySelectorAll('.local').length).toBe(1);
    expect(f.nativeElement.querySelector('.local h3').textContent).toContain('Brillo Studio');
    f.componentInstance.categoria.set('Veterinarias');
    f.detectChanges();
    expect(f.nativeElement.querySelector('.local h3').textContent).toContain('Huella Sana');
  });
  it('combina búsqueda y distrito sin inventar resultados para nuevas categorías', async () => {
    const f = TestBed.createComponent(App);
    await f.whenStable();
    f.componentInstance.distrito.set('Trujillo');
    f.componentInstance.busqueda.set('Estudio');
    f.detectChanges();
    expect(f.nativeElement.querySelectorAll('.local').length).toBe(0);
    expect(f.nativeElement.textContent).toContain('Aún no hay locales');
    f.componentInstance.limpiar();
    f.componentInstance.categoria.set('Restaurantes');
    f.detectChanges();
    expect(f.nativeElement.querySelectorAll('.local').length).toBe(0);
    f.componentInstance.limpiar();
    f.detectChanges();
    expect(f.nativeElement.querySelectorAll('.local').length).toBe(3);
  });
  it('recupera la búsqueda compartida y actualiza el enlace al escribir', async () => {
    const f = TestBed.createComponent(App);
    const router = TestBed.inject(Router);
    await router.navigateByUrl('/?q=Huella&distrito=Trujillo');
    await f.whenStable();
    const input = f.nativeElement.querySelector('input[type=search]') as HTMLInputElement;
    expect(input.value).toBe('Huella');
    expect(f.componentInstance.visibles().map(n => n.nombre)).toEqual(['Huella Sana']);
    input.value = 'Brillo';
    input.dispatchEvent(new Event('input'));
    await f.whenStable();
    expect(router.parseUrl(router.url).queryParams).toEqual({q:'Brillo', distrito:'Trujillo'});
  });

  it('conserva el slug de una sede y actualiza el prefijo de categoría al editar', async () => {
    usuario.set({id:2,nombre:'Local',rol:'NEGOCIO'});
    const f=TestBed.createComponent(App);
    await f.whenStable();
    const app=f.componentInstance;
    app.abrirFicha({...locales[0], categoria:'Taller de bicicletas'});
    expect(app.ficha?.categoria).toBe('Taller');
    expect(app.ficha?.capacidadSimultanea).toBe(1);
    app.ficha!.categoria='Barbería';
    app.ficha!.nombre='Nombre actualizado';
    expect(app.vistaPrevia(app.ficha!)).toBe('/barberia/huella-sana');
    expect(app.capacidadValida(1.5)).toBe(false);
  });
  it('enlaza cada local con su ficha real y usa sastrería para servicios locales', async () => {
    const f = TestBed.createComponent(App);
    await f.whenStable();
    expect(f.nativeElement.querySelector('.local a').getAttribute('href')).toBe('/veterinaria/huella-sana');
    const botones = [...f.nativeElement.querySelectorAll('.categoria')] as HTMLElement[];
    expect(
      botones.find((b) => b.textContent?.includes('Servicios locales'))?.querySelector('.f-7'),
    ).not.toBeNull();
  });

  it('muestra seis locales mezclados y cuatro páginas por categoría', async () => {
    const f = TestBed.createComponent(App);
    await f.whenStable();
    const catalogo = Array.from({ length: 36 }, (_, i) => ({
      ...locales[Math.floor(i / 12)],
      id: i + 1,
    }));
    const app = f.componentInstance;
    app.negocios.set(catalogo);
    expect(app.visibles().length).toBe(6);
    expect(new Set(app.visibles().map((n) => n.categoria)).size).toBe(3);
    app.pagina.set(5);
    app.categoria.set('Veterinarias');
    expect(app.pagina()).toBe(0);
    expect(app.paginas()).toBe(4);
    const ids: number[] = [];
    for (let i = 0; i < 4; i++) {
      app.pagina.set(i);
      expect(app.visibles().length).toBe(3);
      ids.push(...app.visibles().map((n) => n.id));
    }
    expect(new Set(ids).size).toBe(12);
  });
});
