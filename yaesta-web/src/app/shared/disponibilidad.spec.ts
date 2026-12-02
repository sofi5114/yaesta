import { TestBed } from '@angular/core/testing';
import { HttpClient } from '@angular/common/http';
import { provideRouter } from '@angular/router';
import { of, Subject, throwError } from 'rxjs';
import { AgendaLocal } from './agenda-local';
import { AuthService } from '../services/auth.service';
import { Canal } from '../pages/negocio.detalle/canal';
import { PlusService } from '../services/plus.service';

function agenda() {
  const respuestas: Subject<string[]>[] = [];
  const siguiente = new Subject<{dia:string|null; horas:string[]}>();
  const get = vi.fn((url:string) => {
    if (url.endsWith('/siguiente-dia')) return siguiente;
    const s = new Subject<string[]>(); respuestas.push(s); return s;
  });
  TestBed.configureTestingModule({providers:[
    {provide: AuthService, useValue:{usuario:()=>({rol:'CLIENTE'})}},
    {provide: HttpClient,useValue:{get}}
  ]});
  const form = TestBed.runInInjectionContext(()=>new AgendaLocal());
  form.local=2; form.servicio=3;
  return {form,respuestas,siguiente,get};
}

describe('Disponibilidad de citas',()=>{
  it('indica carga y descarta la respuesta de una fecha anterior',()=>{
    const {form,respuestas}=agenda();
    form.consultar();
    expect(form.buscando()).toBe(true);
    form.cambiarDia(form.limite);
    respuestas[0].next(['09:00']);
    expect(form.buscando()).toBe(true);
    respuestas[1].next(['11:00']);
    expect(form.buscando()).toBe(false);
    expect(form.horas()).toEqual(['11:00']);
  });
  it('acepta el día 90 y rechaza el 91 y las fechas pasadas sin consultar la API',()=>{
    const {form,get}=agenda();
    expect(Date.parse(form.limite)-Date.parse(form.hoy)).toBe(90*86400000);
    form.cambiarDia(form.limite);
    form.cambiarDia(new Date(Date.parse(form.limite)+86400000).toISOString().slice(0,10));
    form.cambiarDia('2000-01-01');
    expect(get).toHaveBeenCalledTimes(1);
    expect(form.avisoFecha()).toBeTruthy();
    expect(form.horas()).toEqual([]);
  });
  it('salta al primer día con cupos sin elegir hora por el cliente',()=>{
    const {form,respuestas,siguiente}=agenda();
    form.consultar(); respuestas[0].next([]);
    expect(form.sinHoras()).toBe(true);
    form.siguienteDia(); expect(form.buscando()).toBe(true);
    siguiente.next({dia:form.limite,horas:['10:15']});
    expect(form.dia).toBe(form.limite);
    expect(form.horas()).toEqual(['10:15']);
    expect(form.hora).toBe('');
  });
  it('distingue el periodo agotado de un error de red',()=>{
    const {form,respuestas,siguiente}=agenda();
    form.consultar(); respuestas[0].next([]);
    form.siguienteDia(); siguiente.next({dia:null,horas:[]});
    expect(form.agotado()).toBe(true);
    form.consultar(); respuestas[1].error(new Error('red'));
    expect(form.agotado()).toBe(false);
    expect(form.sinHoras()).toBe(false);
    expect(form.errorHoras()).toBeTruthy();
  });
});

describe('Canal de la ficha pública',()=>{
  it('distingue el error del canal vacío y permite reintentar como visitante',()=>{
    const get=vi.fn().mockReturnValueOnce(throwError(()=>new Error())).mockReturnValueOnce(of({contenido:[]}));
    TestBed.configureTestingModule({imports:[Canal],providers:[
      provideRouter([]), {provide:AuthService,useValue:{usuario:()=>null}},
      {provide:PlusService,useValue:{get}}
    ]});
    const f=TestBed.createComponent(Canal);
    f.componentRef.setInput('negocioId',2); f.detectChanges();
    expect(f.nativeElement.textContent).toContain('No pudimos cargar las novedades');
    expect(f.nativeElement.textContent).not.toContain('Todavía no hay publicaciones');
    f.nativeElement.querySelector('button').click(); f.detectChanges();
    expect(f.nativeElement.textContent).toContain('Todavía no hay publicaciones');
    expect(f.nativeElement.querySelector('button')).toBeNull();
  });
});

it('cierra la cola a las 19:00 en Perú aunque la ficha siga abierta', () => {
  vi.useFakeTimers();
  try {
    vi.setSystemTime(new Date('2026-12-01T23:59:59Z'));
    TestBed.configureTestingModule({providers:[
      {provide:HttpClient,useValue:{}}, {provide:AuthService,useValue:{usuario:()=>null}}
    ]});
    const agenda = TestBed.runInInjectionContext(() => new AgendaLocal());
    agenda.horario.set({apertura:'09:00:00', cierre:'19:00:00', promoHasta:''});
    agenda.ngOnInit();
    expect(agenda.enHorarioCola()).toBe(true);
    vi.advanceTimersByTime(1000);
    expect(agenda.enHorarioCola()).toBe(false);
    agenda.ngOnDestroy();
  } finally {
    vi.useRealTimers();
  }
});
