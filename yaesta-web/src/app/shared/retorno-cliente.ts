import { CATEGORIAS } from './categorias-visuales';

export type PasoCliente = 'reserva' | 'cola';
const categorias = new Set(['negocios', ...CATEGORIAS.map(c => c.ruta)]);

export function esFicha(ruta: string): boolean {
  const partes = /^\/([a-z-]+)\/([a-z0-9]+(?:-[a-z0-9]+)*)$/.exec(ruta);
  return !!partes && categorias.has(partes[1]);
}

// Se reconstruye la dirección con campos conocidos antes de navegar.
export function retornoCliente(valor: string | null): string {
  if (!valor) return '/';
  const [ruta, consulta = ''] = valor.split('#')[0].split('?');
  if (!esFicha(ruta)) {
    return /^\/(?:favoritos|turnos|calendario|perfil|plus|siguiendo)?$/.test(ruta) ? ruta : '/';
  }
  const entrada = new URLSearchParams(consulta);
  const salida = new URLSearchParams();
  const campos = {
    servicio: /^[1-9]\d*$/, paso: /^(reserva|cola)$/,
    fecha: /^\d{4}-\d{2}-\d{2}$/, hora: /^(?:[01]\d|2[0-3]):[0-5]\d$/
  };
  for (const [clave, patron] of Object.entries(campos)) {
    const dato = entrada.get(clave);
    if (dato && patron.test(dato)) salida.set(clave, dato);
  }
  const paso = salida.get('paso');
  return ruta + (salida.size ? '?' + salida.toString() : '') + (paso ? '#' + paso : '');
}
