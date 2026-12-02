import { TestBed } from '@angular/core/testing';
import { HttpClient } from '@angular/common/http';
import { provideRouter } from '@angular/router';
import { of, Subject, throwError } from 'rxjs';
import { AgendaLocal } from '../shared/agenda-local';
import { Mapa } from '../shared/mapa';
import { Registro } from './registro/registro';
import { Tablero } from './tablero';
import { RouterTestingHarness } from '@angular/router/testing';
import { AuthService } from '../services/auth.service';
import { NegocioService } from '../services/negocio.service';
import { PerfilService } from '../services/perfil.service';
import { Favoritos } from './favoritos';
import { Perfil } from './perfil/perfil';

const local = {id: 2, categoria: 'Veterinaria', nombre: 'Clinipets', distrito: 'Trujillo', slug: 'clinipets'};
const cliente = {nombre: 'Ana', correo: 'ana@example.org', rol: 'CLIENTE'};
const auth = {provide: AuthService, useValue: {usuario: () => cliente}};

describe('Tareas del negocio', () => {
  for (const tarea of ['productos', 'horarios', 'promociones'] as const) {
    it('bloquea el doble envío y permite reintentar en ' + tarea, async () => {
      const pendiente = new Subject<void>();
      const http = {
        get: (url: string) => of(url.endsWith('/horario') ? {apertura:'09:00', cierre:'17:00'} : []),
        put: vi.fn(() => pendiente)
      };
      TestBed.configureTestingModule({providers: [provideRouter([]), auth, {provide: HttpClient, useValue: http}]});
      const f = TestBed.createComponent(AgendaLocal);
      f.componentRef.setInput('local', 2);
      f.componentRef.setInput('gestion', true);
      f.componentRef.setInput('seccion', tarea);
      const c = f.componentInstance;
      c.nombre = 'Champú';
      c.precio = 20;
      f.detectChanges();
      await f.whenStable();
      const enviar = () => {
        if (tarea === 'productos') c.guardarProducto();
        else if (tarea === 'horarios') c.guardarHorario();
        else c.campana();
      };
      enviar(); enviar();
      f.detectChanges();
      const boton = f.nativeElement.querySelector('button') as HTMLButtonElement;
      expect(http.put).toHaveBeenCalledTimes(1);
      expect(boton.disabled).toBe(true);
      expect(boton.textContent).toContain('Guardando…');
      pendiente.error({error:{}});
      f.detectChanges();
      expect(boton.disabled).toBe(false);
      expect(c.nombre).toBe('Champú');
    });
  }
});

describe('Pantallas del cliente', () => {
  it('mantiene la preferencia marcada al fallar y reintenta con el mismo valor', async () => {
    const preferencias = vi.fn().mockReturnValueOnce(throwError(() => new Error()))
      .mockReturnValueOnce(of({aceptaRecordatorios:true}));
    TestBed.configureTestingModule({providers: [auth, {provide: PerfilService, useValue: {
      consultar: () => of({aceptaRecordatorios:false}), preferencias
    }}]});
    const f = TestBed.createComponent(Perfil);
    f.detectChanges(); await f.whenStable();
    const campo = f.nativeElement.querySelector('input');
    campo.click();
    f.componentInstance.guardar();
    f.detectChanges();
    expect(f.nativeElement.querySelector('input')).toBe(campo);
    expect(campo.checked).toBe(true);
    const reintento = f.nativeElement.querySelector('button[type=button]');
    expect(reintento.textContent).toContain('Reintentar');
    reintento.click(); f.detectChanges();
    expect(preferencias.mock.calls).toEqual([[true],[true]]);
    expect(f.nativeElement.textContent).toContain('Preferencia guardada');
  });

  it('deshace la eliminación contra el servidor y restaura el local en su posición', () => {
    const otro = {...local, id:3, nombre:'Otra sede'};
    const favorito = vi.fn(() => of({}));
    TestBed.configureTestingModule({providers: [provideRouter([]), {provide: NegocioService, useValue: {
      listar: () => of([local, otro]), favoritos: () => of([2,3]), favorito
    }}]});
    const f = TestBed.createComponent(Favoritos);
    f.detectChanges();
    f.nativeElement.querySelector('article button').click(); f.detectChanges();
    expect(f.nativeElement.querySelector('[role=status]').textContent).toContain('Se quitó de favoritos');
    f.nativeElement.querySelector('.aviso button').click(); f.detectChanges();
    expect(favorito.mock.calls).toEqual([[2,false],[2,true]]);
    expect(f.componentInstance.lista()).toEqual([local,otro]);
  });

  it('ofrece una sola salida del mapa vacío y omite los controles de ubicación', () => {
    TestBed.configureTestingModule({providers:[provideRouter([])]});
    const f = TestBed.createComponent(Mapa);
    f.componentRef.setInput('locales',[local]);
    f.componentInstance.abierto.set(true);
    const volver = vi.fn();
    f.componentInstance.volver.subscribe(volver);
    f.detectChanges();
    expect(f.nativeElement.querySelectorAll('p')).toHaveLength(1);
    const botones = f.nativeElement.querySelectorAll('button');
    expect(botones).toHaveLength(1);
    botones[0].click();
    expect(volver).toHaveBeenCalledTimes(1);
  });
});

describe('Registro y tablero', () => {
  it('identifica los tres campos de la sucursal incompleta y permite continuar con la principal', async () => {
    TestBed.configureTestingModule({providers: [
      provideRouter([{path:'registro-negocio', component:Registro, data:{negocio:true}}]),
      auth, {provide: HttpClient, useValue:{get: () => of(['Trujillo'])}}
    ]});
    const h = await RouterTestingHarness.create();
    const c = await h.navigateByUrl('/registro-negocio', Registro);
    c.nombreLocal = 'Clinipets'; c.categoria = 'Veterinaria';
    c.sedes[0] = {distrito:'Trujillo', direccion:'Calle Lima', telefono:'999999999'};
    c.agregarSede(); h.detectChanges(); await h.fixture.whenStable();
    const form = h.routeNativeElement!.querySelector('form')!;
    form.dispatchEvent(new Event('submit', {cancelable:true})); h.detectChanges();
    const sucursal = form.querySelectorAll('fieldset')[1];
    expect(sucursal.querySelectorAll('[aria-invalid=true]')).toHaveLength(3);
    expect(sucursal.textContent).toContain('Falta el teléfono');
    expect(c.paso).toBe(1);
    sucursal.querySelector('button')!.click(); h.detectChanges(); await h.fixture.whenStable();
    form.dispatchEvent(new Event('submit', {cancelable:true})); h.detectChanges();
    expect(c.paso).toBe(2);
  });

  it('abre cada tarea desde el tablero y expone la fecha y el total al enfocar o tocar el gráfico', async () => {
    const datos = {sede:2, hoy:'2026-11-30', reservas:[], compras:[]};
    TestBed.configureTestingModule({providers: [provideRouter([]),
      {provide:NegocioService, useValue:{misNegocios:() => of([local])}},
      {provide:HttpClient, useValue:{get:(url:string) => of(url.endsWith('/actividad') ? datos : url.endsWith('/resumen') ? {} : [])}}
    ]});
    const f = TestBed.createComponent(Tablero);
    f.detectChanges(); await f.whenStable(); f.detectChanges();
    const el = f.nativeElement as HTMLElement;
    for (const tarea of ['servicios','productos','horarios','promociones','citas']) {
      expect(el.querySelector('nav a[href$="seccion='+tarea+'"]')).toBeTruthy();
    }
    const dias = el.querySelectorAll<HTMLButtonElement>('.grafico button');
    expect(dias).toHaveLength(7);
    dias[0].focus(); f.detectChanges();
    expect(el.querySelector('.grafico ~ [role=status]')?.textContent).toContain('2026-11-24 · 0 reservas');
    dias[6].click(); f.detectChanges();
    expect(el.querySelector('.grafico ~ [role=status]')?.textContent).toContain('2026-11-30 · 0 reservas');
    const clipboard = {writeText: vi.fn(async () => {})};
    const previo = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
    Object.defineProperty(navigator,'clipboard',{value:clipboard,configurable:true});
    try {
      await f.componentInstance.copiar(); f.detectChanges();
      expect(clipboard.writeText).toHaveBeenCalledWith(new URL('/veterinaria/clinipets',document.baseURI).href);
      expect(el.querySelector('header [role=status]')?.textContent).toBe('Enlace copiado');
    } finally {
      if (previo) Object.defineProperty(navigator,'clipboard',previo);
      else Reflect.deleteProperty(navigator,'clipboard');
    }
  });
});
