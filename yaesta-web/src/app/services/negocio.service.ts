import { inject, Injectable } from '@angular/core';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import { map } from 'rxjs';

import { Negocio, Respuesta } from '../models/negocio';
import { AuthService } from './auth.service';

@Injectable({
  providedIn: 'root',
})
export class NegocioService {
  private readonly http = inject(HttpClient);
  private readonly auth = inject(AuthService);

  private readonly url = '/api/negocios';

  guardar(ficha: Negocio) {
    return ficha.id ? this.http.put(this.url + "/" + ficha.id, ficha) : this.http.post<number>(this.url, ficha);
  }

  listar() {
    return this.http.get<Respuesta<Negocio[]>>(this.url).pipe(map((respuesta) => respuesta.data));
  }

  misNegocios() {
    const token = this.auth.token();

    const headers = token
      ? new HttpHeaders({ Authorization: `Bearer ${token}` })
      : new HttpHeaders();

    return this.http
      .get<Respuesta<Negocio[]>>(`${this.url}/propios`, { headers })
      .pipe(map((respuesta) => respuesta.data));
  }

  favoritos() {
    return this.http.get<number[]>('/api/agenda/favoritos');
  }
  favorito(id: number, guardar: boolean) {
    return this.http.put('/api/agenda/favoritos/' + id, null, { params: { guardar } });
  }
  avisos() {
    return this.http.get<
      { id: number; nombre: string; categoria: string; hasta: string; descuento: number }[]
    >('/api/agenda/avisos');
  }
  buscarPorEnlace(slug: string) {
    return this.http.get<Respuesta<Negocio>>(this.url + '/por-enlace/' + encodeURIComponent(slug))
      .pipe(map(respuesta => respuesta.data));
  }

  buscar(id: number) {
    return this.http
      .get<Respuesta<Negocio>>(`${this.url}/${id}`)
      .pipe(map((respuesta) => respuesta.data));
  }
}
