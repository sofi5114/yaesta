package pe.upn.yaesta.service;

import java.security.SecureRandom;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.util.Locale;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mail.MailException;
import org.springframework.mail.SimpleMailMessage;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

@Service
public class VerificacionCorreo {
    private final JdbcTemplate db;
    private final JavaMailSender mail;
    private final PasswordEncoder encoder;
    private final SecureRandom random = new SecureRandom();
    @Value("${yaesta.correo.habilitado:false}") private boolean habilitado;
    @Value("${yaesta.correo.remitente}") private String remitente;

    public VerificacionCorreo(JdbcTemplate db, JavaMailSender mail, PasswordEncoder encoder) {
        this.db=db; this.mail=mail; this.encoder=encoder;
    }
    private record Codigo(String hash, LocalDateTime emitido, int intentos) {}
    private Codigo leer(String correo) {
        return db.query("SELECT hash_codigo,emitido,intentos FROM verificacion_correo WITH (UPDLOCK,HOLDLOCK) WHERE correo=?",
            (r,i)->new Codigo(r.getString(1),r.getTimestamp(2).toLocalDateTime(),r.getInt(3)),correo)
            .stream().findFirst().orElse(null);
    }
    @Transactional
    public void enviar(String destino) {
        if (!habilitado) throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE,"El envío de correo aún requiere configuración SMTP.");
        String correo=destino.trim().toLowerCase(Locale.ROOT);
        Codigo anterior=leer(correo);
        var ahora=LocalDateTime.now(ZoneOffset.UTC);
        if (anterior!=null && anterior.emitido().plusMinutes(1).isAfter(ahora))
            throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS,"Espera un minuto antes de solicitar otro código.");
        String codigo=String.format(Locale.ROOT,"%06d",random.nextInt(1000000));
        if(anterior!=null) db.update("DELETE FROM verificacion_correo WHERE correo=?",correo);
        db.update("INSERT INTO verificacion_correo(correo,hash_codigo,emitido,intentos) VALUES(?,?,?,0)",correo,encoder.encode(codigo),ahora);
        var mensaje=new SimpleMailMessage();
        mensaje.setTo(correo); mensaje.setFrom(remitente); mensaje.setSubject("Confirma tu correo en YAESTÁ");
        mensaje.setText("Tu código es "+codigo+". Vence en 10 minutos.");
        try { mail.send(mensaje); }
        catch(MailException e) { throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE,"No se pudo enviar el código. Revisa el servicio de correo."); }
    }
    public void marcarVerificado(long id) {
        db.update("UPDATE usuario SET correo_verificado_en=? WHERE id=?",LocalDateTime.now(ZoneOffset.UTC),id);
    }
    @Transactional(propagation=Propagation.REQUIRES_NEW)
    public boolean comprobar(String correo,String valor) {
        Codigo codigo=leer(correo);
        if(codigo==null || codigo.intentos()>=5 || !codigo.emitido().plusMinutes(10).isAfter(LocalDateTime.now(ZoneOffset.UTC))) return false;
        if (!encoder.matches(valor,codigo.hash())) {
            db.update("UPDATE verificacion_correo SET intentos=intentos+1 WHERE correo=?",correo);
            return false;
        }
        db.update("DELETE FROM verificacion_correo WHERE correo=?",correo);
        return true;
    }
}
