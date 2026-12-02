import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router, convertToParamMap } from '@angular/router';
import { of } from 'rxjs';
import { NegocioDetalle } from './negocio-detalle';
import { AuthService } from '../../services/auth.service';
import { NegocioService } from '../../services/negocio.service';
import { ServicioService } from '../../services/servicio.service';
import { TurnoService } from '../../services/turno.service';

describe('URL pública de una sede', () => {
  const sede = { categoria: "Veterinaria", id: 14, nombre: 'Clini Pets · California', slug: 'clini-pets-california' };

  function abrir(segmento: string, categoria = "negocios") {
    const negocios = { buscar: vi.fn(() => of(sede)), buscarPorEnlace: vi.fn(() => of(sede)) };
    const router = { navigate: vi.fn() };
    TestBed.configureTestingModule({
      imports: [NegocioDetalle],
      providers: [
        { provide: ActivatedRoute, useValue: {snapshot: {
          url: [{path: categoria}, {path: segmento}], paramMap: convertToParamMap({id: segmento}), queryParamMap: convertToParamMap({})
        }} },
        { provide: Router, useValue: router },
        { provide: NegocioService, useValue: negocios },
        { provide: ServicioService, useValue: { listar: () => of({contenido: []}) } },
        { provide: AuthService, useValue: {} },
        { provide: TurnoService, useValue: {} }
      ]
    }).overrideComponent(NegocioDetalle, {set: {template: '', imports: []}});
    return { ficha: TestBed.createComponent(NegocioDetalle).componentInstance, negocios, router };
  }

  it('abre la sede desde su nombre sin pasar por el catálogo', () => {
    const { ficha, negocios, router } = abrir(sede.slug, "veterinaria");
    expect(negocios.buscarPorEnlace).toHaveBeenCalledWith(sede.slug);
    expect(ficha.negocio()?.id).toBe(sede.id);
    expect(router.navigate).not.toHaveBeenCalled();
  });

  for (const categoria of ['negocios', 'barberia']) {
    it('corrige la ruta desde /' + categoria, () => {
      const { router } = abrir(sede.slug, categoria);
      expect(router.navigate).toHaveBeenCalledWith(['/veterinaria/' + sede.slug], {
        replaceUrl: true, queryParamsHandling: 'preserve', preserveFragment: true
      });
    });
  }

  for (const anterior of ['14', 'clini-pets-california-14']) {
    it('redirige el enlace anterior ' + anterior, () => {
      const { negocios, router } = abrir(anterior);
      expect(negocios.buscar).toHaveBeenCalledWith(sede.id);
      expect(router.navigate).toHaveBeenCalledWith(['/veterinaria/' + sede.slug], {
        replaceUrl: true, queryParamsHandling: 'preserve', preserveFragment: true
      });
    });
  }
});
