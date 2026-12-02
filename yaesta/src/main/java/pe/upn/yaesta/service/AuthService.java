package pe.upn.yaesta.service;

import java.nio.charset.StandardCharsets;
import java.util.Locale;

import org.springframework.http.HttpStatus;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import pe.upn.yaesta.dto.LoginRequest;
import pe.upn.yaesta.dto.LoginResponse;
import pe.upn.yaesta.dto.RegistroRequest;
import pe.upn.yaesta.dto.UsuarioResumen;
import pe.upn.yaesta.model.Rol;
import pe.upn.yaesta.model.Usuario;
import pe.upn.yaesta.repository.UsuarioRepository;
import pe.upn.yaesta.security.JwtService;

@Service
public class AuthService {

    private final UsuarioRepository usuarios;
    private final PasswordEncoder passwordEncoder;
    private final JwtService jwtService;
    private final VerificacionCorreo verificacion;

    public AuthService(
            UsuarioRepository usuarios,
            PasswordEncoder passwordEncoder,
            JwtService jwtService, VerificacionCorreo verificacion) {
        this.verificacion = verificacion;

        this.usuarios = usuarios;
        this.passwordEncoder = passwordEncoder;
        this.jwtService = jwtService;
    }

    @Transactional
    public UsuarioResumen registrar(RegistroRequest request) {
        validarLongitudClave(request.clave());

        String correo = normalizarCorreo(request.correo());

        if (usuarios.existsByCorreo(correo)) {
            throw new ResponseStatusException(
                HttpStatus.CONFLICT,
                "El correo ya está registrado"
            );
        }

        if (!verificacion.comprobar(correo, request.codigo()))
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,"Código incorrecto o vencido. Solicita otro si es necesario.");
        Usuario usuario = new Usuario(
            request.nombre().trim(),
            correo,
            passwordEncoder.encode(request.clave()),
            request.rol() == null ? Rol.CLIENTE : request.rol()
        );

        usuario.cambiarRecordatorios(
            request.aceptaRecordatorios()
        );

        var guardado=usuarios.saveAndFlush(usuario);
        verificacion.marcarVerificado(guardado.getId());
        return UsuarioResumen.de(guardado);
    }

    @Transactional(readOnly = true)
    public LoginResponse ingresar(LoginRequest request, Rol portal) {
        validarLongitudClave(request.clave());

        String correo = normalizarCorreo(request.correo());

        Usuario usuario = usuarios.findByCorreo(correo)
            .orElseThrow(() -> credencialesInvalidas());

        boolean claveCorrecta = passwordEncoder.matches(
            request.clave(),
            usuario.getClaveHash()
        );

        if (!usuario.isActivo() || !claveCorrecta) {
            throw credencialesInvalidas();
        }

        if (usuario.getRol() != portal) {
            String destino = usuario.getRol() == Rol.NEGOCIO ? "Portal de negocios" : "Clientes";
            throw new ResponseStatusException(HttpStatus.FORBIDDEN,"Esta cuenta debe ingresar desde "+destino+".");
        }
        return new LoginResponse(
            jwtService.generar(usuario),
            UsuarioResumen.de(usuario)
        );
    }

    private String normalizarCorreo(String correo) {
        return correo.trim().toLowerCase(Locale.ROOT);
    }

    private void validarLongitudClave(String clave) {
        int cantidadBytes = clave
            .getBytes(StandardCharsets.UTF_8)
            .length;

        if (cantidadBytes > 72) {
            throw new ResponseStatusException(
                HttpStatus.BAD_REQUEST,
                "La contraseña admite hasta 72 bytes"
            );
        }
    }

    private ResponseStatusException credencialesInvalidas() {
        return new ResponseStatusException(
            HttpStatus.UNAUTHORIZED,
            "Correo o contraseña incorrectos"
        );
    }
}
