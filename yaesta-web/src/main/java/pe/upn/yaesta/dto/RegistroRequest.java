package pe.upn.yaesta.dto;

import jakarta.validation.constraints.*;

public record RegistroRequest(

    @NotBlank(message = "El nombre es obligatorio")
    @Size(max = 100, message = "El nombre admite hasta 100 caracteres")
    String nombre,

    @NotBlank(message = "El correo es obligatorio")
    @Pattern(regexp="[^@\\s]+@[^@\\s]+[.][^@\\s.]+",message="Escribe un correo con dominio completo")
    @Email(message = "El correo no es válido")
    @Size(max = 120, message = "El correo admite hasta 120 caracteres")
    String correo,

    @NotBlank(message = "La contraseña es obligatoria")
    @Size(min = 8, max = 72,
          message = "La contraseña debe tener entre 8 y 72 caracteres")
    @Pattern(regexp = "(?s)(?=.*\\p{L})(?=.*[0-9])(?=.*[^\\p{L}\\p{N}\\s]).*", message = "Incluye una letra, un número y un símbolo")
    String clave,
    @NotBlank @Pattern(regexp="[0-9]{6}") String codigo,
    pe.upn.yaesta.model.Rol rol,

    boolean aceptaRecordatorios

) {
}