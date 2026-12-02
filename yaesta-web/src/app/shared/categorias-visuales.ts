export const CATEGORIAS = [
  {
    nombre: 'Restaurantes',
    ruta: 'restaurante', opcion: 'Restaurante', foto: 0,
    claves: ['restaurante', 'restobar', 'cevicher', 'pizzeria', 'comida'],
  },
  { nombre: 'Cafeterías', ruta: 'cafeteria', opcion: 'Cafetería', foto: 1, claves: ['cafe', 'cafeter', 'pasteler'] },
  { nombre: 'Barberías', ruta: 'barberia', opcion: 'Barbería', foto: 2, claves: ['barber', 'peluquer', 'corte'] },
  {
    nombre: 'Salones de uñas',
    ruta: 'salon-de-unas', opcion: 'Salón de uñas', foto: 3,
    claves: ['belleza', 'una', 'manicure', 'estetica', 'salon', 'maquillaje', 'spa'],
  },
  { nombre: 'Veterinarias', ruta: 'veterinaria', opcion: 'Veterinaria', foto: 4, claves: ['veterin', 'mascota', 'grooming', 'pet'] },
  { nombre: 'Talleres', ruta: 'taller', opcion: 'Taller', foto: 5, claves: ['taller', 'reparacion', 'biciclet', 'mecanica'] },
  { nombre: 'Lavanderías', ruta: 'lavanderia', opcion: 'Lavandería', foto: 6, claves: ['lavander', 'tintorer'] },
  { nombre: 'Servicios locales', ruta: 'servicios-locales', opcion: 'Servicios locales', foto: 7, claves: [] },
];
export function categoriaDeLocal(categoria: string) {
  const texto = categoria
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
  return CATEGORIAS.find((c) => c.claves.some((k) => texto.includes(k))) ?? CATEGORIAS[7];
}

export function fotoCategoria(categoria: string): number {
  return categoriaDeLocal(categoria).foto;
}

export const OPCIONES_CATEGORIA = CATEGORIAS.map(c => c.opcion);
