import { Injectable, signal } from '@angular/core';
import { Negocio } from '../models/negocio';

import { categoriaDeLocal } from './categorias-visuales';

export function rutaLocal(local: Negocio): string {
  return '/' + categoriaDeLocal(local.categoria).ruta + '/' + local.slug;
}

@Injectable({ providedIn: 'root' })
export class EnlacesLocales {
  private readonly enlaces = signal(new Map<number, string>());

  actualizar(locales: Negocio[]) {
    const urls = new Map<number, string>();
    for (const local of locales) if (local.slug) urls.set(local.id, rutaLocal(local));
    this.enlaces.set(urls);
  }

  ruta(id: number) {
    return this.enlaces().get(id) ?? null;
  }
}

export function idDelLocal(segmento: string): number | null {
  const numero = /^(?:[a-z0-9]+(?:-[a-z0-9]+)*-)?([1-9]\d*)$/.exec(segmento)?.[1];
  const id = Number(numero);
  return Number.isSafeInteger(id) ? id : null;
}
