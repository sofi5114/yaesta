package pe.upn.yaesta.service;

import static org.assertj.core.api.Assertions.*;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Primary;
import org.springframework.mail.javamail.JavaMailSenderImpl;
import java.util.regex.Pattern;
import org.junit.jupiter.api.Test;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mail.SimpleMailMessage;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.test.context.ActiveProfiles;

import pe.upn.yaesta.dto.RegistroRequest;
import pe.upn.yaesta.controller.GestionLocalController.Alta;
import pe.upn.yaesta.controller.GestionLocalController.SedeInicial;
import pe.upn.yaesta.model.Rol;

@SpringBootTest(properties="yaesta.correo.habilitado=true")
@ActiveProfiles("test")
class RegistroVerificadoTest {
    static class BuzonDePrueba extends JavaMailSenderImpl {
        SimpleMailMessage recibido;
        @Override public void send(SimpleMailMessage mensaje){ recibido=mensaje; }
    }
    @TestConfiguration
    static class Config {
        @Bean @Primary BuzonDePrueba buzon(){ return new BuzonDePrueba(); }
    }
    @Autowired BuzonDePrueba mail;
    @Autowired JdbcTemplate db;
    @Autowired VerificacionCorreo verificacion;
    @Autowired pe.upn.yaesta.controller.GestionLocalController gestion;

    @Test void codigoDeUnUsoCreaPropietarioVerificado() {
        db.execute("CREATE TABLE IF NOT EXISTS verificacion_correo(correo varchar(120) PRIMARY KEY,hash_codigo varchar(100),emitido timestamp,intentos int)");
        db.execute("ALTER TABLE usuario ADD COLUMN IF NOT EXISTS correo_verificado_en timestamp");
        var correo="sede@example.org";
        verificacion.enviar(correo);
        var matcher=Pattern.compile("[0-9]{6}").matcher(mail.recibido.getText());
        assertThat(matcher.find()).isTrue();
        String codigo=matcher.group();
        assertThat(verificacion.comprobar(correo,"999999".equals(codigo)?"000000":"999999")).isFalse();
        db.execute("CREATE TABLE IF NOT EXISTS provincia(id int primary key,habilitada bit)");
        db.execute("CREATE TABLE IF NOT EXISTS distrito(provincia_id int,nombre varchar(60))");
        db.execute("ALTER TABLE negocio ADD COLUMN IF NOT EXISTS provincia_id int");
        db.execute("MERGE INTO provincia KEY(id) VALUES(1,1)");
        db.execute("MERGE INTO distrito KEY(provincia_id,nombre) VALUES(1,'Trujillo')");
        db.execute("CREATE TABLE IF NOT EXISTS agenda_local(negocio_id bigint primary key, apertura time,cierre time,promo_hasta date)");
        var cuenta=new RegistroRequest("Titular",correo,"Clave#123",codigo,Rol.NEGOCIO,false);
        var sedes=java.util.List.of(new SedeInicial("Trujillo","Centro 120","999111111"),new SedeInicial("Trujillo","Centro 210","999111222"));
        gestion.registrarNegocio(new Alta(cuenta,"Negocio de prueba","Barbería",sedes));
        assertThat(db.queryForObject("SELECT COUNT(*) FROM negocio n JOIN usuario u ON u.id=n.propietario_id WHERE u.correo=? AND u.rol='NEGOCIO'",Integer.class,correo)).isEqualTo(2);
        assertThat(db.queryForObject("SELECT COUNT(*) FROM negocio n JOIN negocio principal ON n.matriz_id=principal.id WHERE n.direccion='Centro 210' AND principal.direccion='Centro 120'",Integer.class)).isEqualTo(1);
        assertThat(db.queryForObject("SELECT COUNT(*) FROM usuario WHERE correo=? AND correo_verificado_en IS NOT NULL",Integer.class,correo)).isEqualTo(1);
        assertThat(verificacion.comprobar(correo,codigo)).isFalse();
    }
}
