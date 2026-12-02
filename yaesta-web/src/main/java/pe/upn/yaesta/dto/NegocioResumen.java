package pe.upn.yaesta.dto;

import pe.upn.yaesta.model.Negocio;

public record NegocioResumen(
    Long id,
    String nombre,
    String categoria,
    String distrito, Double latitud, Double longitud, String direccion, String contacto, String foto, Long matrizId, String slug, int capacidadSimultanea, boolean aceptaTurnos
) {

    public static NegocioResumen de(Negocio negocio) {
        return new NegocioResumen(
            negocio.getId(),
            negocio.getNombre(),
            negocio.getCategoria(),
            negocio.getDistrito(), negocio.getLatitud(), negocio.getLongitud(), negocio.getDireccion(), negocio.getContacto(), negocio.getFoto(), negocio.getMatrizId(), negocio.getSlug(), negocio.getCapacidadSimultanea(), negocio.isAceptaTurnos()
        );
    }
}