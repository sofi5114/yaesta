-- YAESTA - SQL Server 2019 o posterior.
-- Ejecutar todo en SQL Server Management Studio con una cuenta que pueda crear bases.
-- No borra tablas ni datos. En una base existente no sustituye una migracion de esquema.
-- Cuentas y negocios de demostracion. No usar estas claves en produccion.

USE [master];
GO

IF DB_ID(N'yaesta_catalogo') IS NULL
BEGIN
    EXEC(N'CREATE DATABASE [yaesta_catalogo]');
END;
GO

USE [yaesta_catalogo];
GO

SET ANSI_NULLS ON;
SET QUOTED_IDENTIFIER ON;
SET ANSI_PADDING ON;
SET ANSI_WARNINGS ON;
SET ARITHABORT ON;
SET CONCAT_NULL_YIELDS_NULL ON;
SET NUMERIC_ROUNDABORT OFF;
SET XACT_ABORT ON;
GO

BEGIN TRY
    IF DB_NAME() <> N'yaesta_catalogo'
        THROW 50000, 'Selecciona la base yaesta_catalogo antes de continuar.', 1;
    BEGIN TRANSACTION;

    IF OBJECT_ID(N'dbo.usuario', N'U') IS NULL
    BEGIN
        CREATE TABLE dbo.usuario (
            id BIGINT IDENTITY(1,1) NOT NULL CONSTRAINT pk_usuario PRIMARY KEY,
            nombre NVARCHAR(100) NOT NULL,
            correo VARCHAR(120) NOT NULL CONSTRAINT uq_usuario_correo UNIQUE,
            clave_hash VARCHAR(100) NOT NULL,
            rol VARCHAR(15) NOT NULL,
            activo BIT NOT NULL CONSTRAINT df_usuario_activo DEFAULT (1),
            acepta_recordatorios BIT NOT NULL CONSTRAINT df_usuario_recordatorios DEFAULT (0),
            CONSTRAINT ck_usuario_rol CHECK (rol IN ('CLIENTE','NEGOCIO'))
        );
    END;

    IF OBJECT_ID(N'dbo.negocio', N'U') IS NULL
    BEGIN
        CREATE TABLE dbo.negocio (
            id BIGINT IDENTITY(1,1) NOT NULL CONSTRAINT pk_negocio PRIMARY KEY,
            nombre NVARCHAR(100) NOT NULL,
            categoria NVARCHAR(60) NOT NULL,
            distrito NVARCHAR(60) NOT NULL,
            propietario_id BIGINT NULL,
            acepta_turnos BIT NOT NULL CONSTRAINT df_negocio_turnos DEFAULT (0),
            tolerancia_minutos INT NOT NULL CONSTRAINT df_negocio_tolerancia DEFAULT (5),
            CONSTRAINT fk_negocio_propietario FOREIGN KEY (propietario_id) REFERENCES dbo.usuario(id),
            CONSTRAINT ck_negocio_tolerancia CHECK (tolerancia_minutos BETWEEN 1 AND 30)
        );
    END;

    IF OBJECT_ID(N'dbo.servicio', N'U') IS NULL
    BEGIN
        CREATE TABLE dbo.servicio (
            id BIGINT IDENTITY(1,1) NOT NULL CONSTRAINT pk_servicio PRIMARY KEY,
            negocio_id BIGINT NOT NULL,
            nombre NVARCHAR(100) NOT NULL,
            precio DECIMAL(10,2) NOT NULL,
            duracion_minutos INT NOT NULL,
            dias_recordatorio INT NULL,
            activo BIT NOT NULL CONSTRAINT df_servicio_activo DEFAULT (1),
            CONSTRAINT fk_servicio_negocio FOREIGN KEY (negocio_id) REFERENCES dbo.negocio(id),
            CONSTRAINT uq_servicio_negocio UNIQUE (id, negocio_id),
            CONSTRAINT ck_servicio_precio CHECK (precio >= 0),
            CONSTRAINT ck_servicio_duracion CHECK (duracion_minutos > 0),
            CONSTRAINT ck_servicio_dias CHECK (dias_recordatorio IS NULL OR dias_recordatorio > 0)
        );
    END;

    IF OBJECT_ID(N'dbo.turno', N'U') IS NULL
    BEGIN
        CREATE TABLE dbo.turno (
            id BIGINT IDENTITY(1,1) NOT NULL CONSTRAINT pk_turno PRIMARY KEY,
            negocio_id BIGINT NOT NULL,
            servicio_id BIGINT NOT NULL,
            cliente_id BIGINT NULL,
            nombre_presencial NVARCHAR(100) NULL,
            estado VARCHAR(15) NOT NULL,
            origen VARCHAR(20) NOT NULL,
            solicitado_en DATETIME2(6) NOT NULL,
            llegada_en DATETIME2(6) NULL,
            llamado_en DATETIME2(6) NULL,
            inicio_en DATETIME2(6) NULL,
            fin_en DATETIME2(6) NULL,
            tolerancia_minutos INT NOT NULL,
            precio_servicio DECIMAL(10,2) NOT NULL,
            CONSTRAINT fk_turno_negocio FOREIGN KEY (negocio_id) REFERENCES dbo.negocio(id),
            CONSTRAINT fk_turno_servicio FOREIGN KEY (servicio_id, negocio_id)
                REFERENCES dbo.servicio(id, negocio_id),
            CONSTRAINT fk_turno_cliente FOREIGN KEY (cliente_id) REFERENCES dbo.usuario(id),
            CONSTRAINT ck_turno_estado CHECK (
                estado IN ('EN_ESPERA','LLAMADO','ATENDIENDO','ATENDIDO','CANCELADO','AUSENTE')
            ),
            CONSTRAINT ck_turno_origen CHECK (
                origen IN ('BUSQUEDA','RECORDATORIO','PROMOCION','PRESENCIAL')
            ),
            CONSTRAINT ck_turno_identidad CHECK (
                (origen = 'PRESENCIAL' AND cliente_id IS NULL
                    AND nombre_presencial IS NOT NULL AND LEN(LTRIM(RTRIM(nombre_presencial))) > 0)
                OR
                (origen <> 'PRESENCIAL' AND cliente_id IS NOT NULL AND nombre_presencial IS NULL)
            ),
            CONSTRAINT ck_turno_tolerancia CHECK (tolerancia_minutos BETWEEN 1 AND 30),
            CONSTRAINT ck_turno_precio CHECK (precio_servicio >= 0)
        );
    END;

    IF OBJECT_ID(N'dbo.recordatorio', N'U') IS NULL
    BEGIN
        CREATE TABLE dbo.recordatorio (
            id BIGINT IDENTITY(1,1) NOT NULL CONSTRAINT pk_recordatorio PRIMARY KEY,
            turno_id BIGINT NOT NULL CONSTRAINT uq_recordatorio_turno UNIQUE,
            fecha_programada DATE NOT NULL,
            estado VARCHAR(15) NOT NULL CONSTRAINT df_recordatorio_estado DEFAULT ('PENDIENTE'),
            enviado_en DATETIME2(6) NULL,
            CONSTRAINT fk_recordatorio_turno FOREIGN KEY (turno_id) REFERENCES dbo.turno(id),
            CONSTRAINT ck_recordatorio_estado CHECK (
                estado IN ('PENDIENTE','PROCESANDO','ENVIADO','CANCELADO','ERROR')
            )
        );
    END;

    IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID(N'dbo.negocio') AND name=N'ix_negocio_propietario')
        CREATE INDEX ix_negocio_propietario ON dbo.negocio(propietario_id);

    IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID(N'dbo.turno') AND name=N'ix_turno_cola')
        CREATE INDEX ix_turno_cola ON dbo.turno(negocio_id, estado, id);

    -- Una cuenta no puede tener dos turnos activos en el mismo negocio.
    IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID(N'dbo.turno') AND name=N'uq_turno_activo_cliente')
        CREATE UNIQUE INDEX uq_turno_activo_cliente ON dbo.turno(negocio_id, cliente_id)
        WHERE cliente_id IS NOT NULL AND estado IN ('EN_ESPERA','LLAMADO','ATENDIENDO');

    -- Esta version permite un solo turno llamado o en atencion por negocio.
    IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID(N'dbo.turno') AND name=N'uq_turno_en_atencion')
        CREATE UNIQUE INDEX uq_turno_en_atencion ON dbo.turno(negocio_id)
        WHERE estado IN ('LLAMADO','ATENDIENDO');

    IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID(N'dbo.recordatorio') AND name=N'ix_recordatorio_pendiente')
        CREATE INDEX ix_recordatorio_pendiente ON dbo.recordatorio(estado, fecha_programada);

    -- Los hashes BCrypt se generaron para las claves de prueba del README.
    -- Si la cuenta ya existe, no se modifica su nombre, rol, clave ni preferencias.
    IF NOT EXISTS (SELECT 1 FROM dbo.usuario WHERE correo='fatima@yaesta.test')
        INSERT dbo.usuario(nombre, correo, clave_hash, rol, activo, acepta_recordatorios)
        VALUES (N'Fatima de prueba', 'fatima@yaesta.test',
            '$2a$10$cv8/FZE.WyIZ.ekjSfsQ1el3QrGGOtaMKQz18uztuCWmwW/IJb3Yi', 'CLIENTE', 1, 1);

    IF NOT EXISTS (SELECT 1 FROM dbo.usuario WHERE correo='brillo@yaesta.test')
        INSERT dbo.usuario(nombre, correo, clave_hash, rol, activo, acepta_recordatorios)
        VALUES (N'Dueña de Brillo Studio', 'brillo@yaesta.test',
            '$2a$10$dVDZW9MEERYU43MXIhM9w.gvIcTxeJDPmIt0F7oGJ.fkgzNuJlSeu', 'NEGOCIO', 1, 0);

    COMMIT TRANSACTION;
END TRY
BEGIN CATCH
    IF XACT_STATE() <> 0 ROLLBACK TRANSACTION;
    THROW;
END CATCH;
GO

-- YAESTÁ: ampliación de cola y Plus. Ejecutar en la base existente de YAESTÁ.
-- No crea usuarios ni membresías, no modifica precios ni elimina datos.
SET NOCOUNT ON;
SET XACT_ABORT ON;
IF OBJECT_ID('dbo.turno','U') IS NULL OR OBJECT_ID('dbo.negocio','U') IS NULL
    THROW 50000, 'Selecciona la base existente de YAESTA antes de ejecutar.', 1;
BEGIN TRY
BEGIN TRANSACTION;
IF COL_LENGTH('dbo.negocio','latitud') IS NULL ALTER TABLE dbo.negocio ADD latitud float NULL;
IF COL_LENGTH('dbo.negocio','longitud') IS NULL ALTER TABLE dbo.negocio ADD longitud float NULL;
IF COL_LENGTH('dbo.negocio','disponibilidad_actualizada') IS NULL ALTER TABLE dbo.negocio ADD disponibilidad_actualizada datetime2(6) NULL;
IF COL_LENGTH('dbo.negocio','descuento_derivacion') IS NULL ALTER TABLE dbo.negocio ADD descuento_derivacion int NULL;
IF COL_LENGTH('dbo.negocio','cupos_derivacion') IS NULL ALTER TABLE dbo.negocio ADD cupos_derivacion int NULL;
IF COL_LENGTH('dbo.turno','no_llamar_antes_de') IS NULL ALTER TABLE dbo.turno ADD no_llamar_antes_de datetime2(6) NULL;
IF COL_LENGTH('dbo.turno','fin_estimado') IS NULL ALTER TABLE dbo.turno ADD fin_estimado datetime2(6) NULL;
IF COL_LENGTH('dbo.turno','orden_cola') IS NULL ALTER TABLE dbo.turno ADD orden_cola bigint NULL;
IF COL_LENGTH('dbo.turno','intercambios') IS NULL ALTER TABLE dbo.turno ADD intercambios int NULL;
IF COL_LENGTH('dbo.turno','duracion_reservada') IS NULL ALTER TABLE dbo.turno ADD duracion_reservada int NULL;
IF COL_LENGTH('dbo.turno','derivado_desde') IS NULL ALTER TABLE dbo.turno ADD derivado_desde bigint NULL;
IF COL_LENGTH('dbo.turno','descuento_aplicado') IS NULL ALTER TABLE dbo.turno ADD descuento_aplicado int NULL;
IF COL_LENGTH('dbo.turno','espera_inicial_minutos') IS NULL ALTER TABLE dbo.turno ADD espera_inicial_minutos bigint NULL;
IF OBJECT_ID('dbo.membresia','U') IS NULL
BEGIN
CREATE TABLE dbo.membresia(
id bigint IDENTITY(1,1) PRIMARY KEY, clave varchar(80) NOT NULL UNIQUE,
usuario_id bigint NOT NULL REFERENCES dbo.usuario(id), negocio_id bigint NULL REFERENCES dbo.negocio(id),
inicio datetime2(6) NOT NULL, fin datetime2(6) NOT NULL, demostracion bit NOT NULL,
CONSTRAINT CK_membresia_fechas CHECK (fin >= inicio)
);
END;
IF OBJECT_ID('dbo.seguimiento','U') IS NULL
BEGIN
CREATE TABLE dbo.seguimiento(
id bigint IDENTITY(1,1) PRIMARY KEY, cliente_id bigint NOT NULL REFERENCES dbo.usuario(id),
negocio_id bigint NOT NULL REFERENCES dbo.negocio(id), alertas bit NOT NULL,
CONSTRAINT UQ_seguimiento UNIQUE(cliente_id,negocio_id)
);
END;
IF OBJECT_ID('dbo.publicacion','U') IS NULL
BEGIN
CREATE TABLE dbo.publicacion(
id bigint IDENTITY(1,1) PRIMARY KEY, negocio_id bigint NOT NULL REFERENCES dbo.negocio(id),
titulo nvarchar(100) NOT NULL, mensaje nvarchar(1000) NOT NULL,
creada_en datetime2(6) NOT NULL, vence_en datetime2(6) NOT NULL
);
END;
IF OBJECT_ID('dbo.intercambio','U') IS NULL
BEGIN
CREATE TABLE dbo.intercambio(
id bigint IDENTITY(1,1) PRIMARY KEY, negocio_id bigint NOT NULL REFERENCES dbo.negocio(id),
origen_id bigint NOT NULL REFERENCES dbo.turno(id), destino_id bigint NOT NULL REFERENCES dbo.turno(id),
solicitante_id bigint NOT NULL REFERENCES dbo.usuario(id), receptor_id bigint NOT NULL REFERENCES dbo.usuario(id),
orden_origen bigint NOT NULL, orden_destino bigint NOT NULL, vence_en datetime2(6) NOT NULL,
estado varchar(15) NOT NULL, CONSTRAINT CK_intercambio_distinto CHECK (origen_id <> destino_id)
);
END;
IF OBJECT_ID('dbo.evento_turno','U') IS NULL
BEGIN
CREATE TABLE dbo.evento_turno(
id bigint IDENTITY(1,1) PRIMARY KEY, turno_id bigint NOT NULL REFERENCES dbo.turno(id),
actor_id bigint NULL REFERENCES dbo.usuario(id), accion varchar(40) NOT NULL,
detalle nvarchar(240) NOT NULL, fecha datetime2(6) NOT NULL
);
END;
IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID('dbo.evento_turno') AND name='IX_evento_turno_historial') CREATE INDEX IX_evento_turno_historial ON dbo.evento_turno(turno_id,id);
IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID('dbo.publicacion') AND name='IX_publicacion_negocio') CREATE INDEX IX_publicacion_negocio ON dbo.publicacion(negocio_id,vence_en);
IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID('dbo.intercambio') AND name='IX_intercambio_receptor') CREATE INDEX IX_intercambio_receptor ON dbo.intercambio(receptor_id,id);
IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID('dbo.seguimiento') AND name='IX_seguimiento_negocio') CREATE INDEX IX_seguimiento_negocio ON dbo.seguimiento(negocio_id);
COMMIT TRANSACTION;
END TRY
BEGIN CATCH
IF @@TRANCOUNT > 0 ROLLBACK TRANSACTION;
THROW;
END CATCH;

GO
SET XACT_ABORT ON;
BEGIN TRANSACTION;
IF OBJECT_ID('dbo.agenda_local') IS NULL CREATE TABLE dbo.agenda_local(
 negocio_id bigint PRIMARY KEY REFERENCES dbo.negocio(id), apertura time(0) NOT NULL, cierre time(0) NOT NULL,
 promo_hasta date NOT NULL, CHECK(apertura<cierre));
IF OBJECT_ID('dbo.producto') IS NULL CREATE TABLE dbo.producto(
 id bigint IDENTITY PRIMARY KEY, negocio_id bigint NOT NULL REFERENCES dbo.negocio(id),
 nombre nvarchar(100) NOT NULL, precio decimal(10,2) NOT NULL CHECK(precio>=0), UNIQUE(negocio_id,nombre));
IF OBJECT_ID('dbo.favorito') IS NULL CREATE TABLE dbo.favorito(
 cliente_id bigint NOT NULL REFERENCES dbo.usuario(id), negocio_id bigint NOT NULL REFERENCES dbo.negocio(id), PRIMARY KEY(cliente_id,negocio_id));
IF OBJECT_ID('dbo.cita') IS NULL BEGIN
 CREATE TABLE dbo.cita(id bigint IDENTITY PRIMARY KEY, negocio_id bigint NOT NULL REFERENCES dbo.negocio(id),
 servicio_id bigint NOT NULL, cliente_id bigint NOT NULL REFERENCES dbo.usuario(id),
 inicio datetime2(0) NOT NULL, fin datetime2(0) NOT NULL, precio decimal(10,2) NOT NULL,
 descuento int NOT NULL, cancelada bit NOT NULL DEFAULT 0, CHECK(inicio<fin),
 FOREIGN KEY(servicio_id,negocio_id) REFERENCES dbo.servicio(id,negocio_id));
 CREATE INDEX ix_cita_agenda ON dbo.cita(negocio_id,inicio,fin);
 CREATE INDEX ix_cita_cliente ON dbo.cita(cliente_id,inicio,fin);
END;
COMMIT;
GO
IF COL_LENGTH('dbo.negocio','clave_catalogo') IS NULL ALTER TABLE dbo.negocio ADD clave_catalogo varchar(32) NULL;
IF COL_LENGTH('dbo.negocio','matriz_id') IS NULL ALTER TABLE dbo.negocio ADD matriz_id bigint REFERENCES dbo.negocio(id);
IF COL_LENGTH('dbo.negocio','direccion') IS NULL ALTER TABLE dbo.negocio ADD direccion nvarchar(200) NULL;
IF COL_LENGTH('dbo.negocio','contacto') IS NULL ALTER TABLE dbo.negocio ADD contacto nvarchar(100) NULL;
IF COL_LENGTH('dbo.negocio','foto') IS NULL ALTER TABLE dbo.negocio ADD foto nvarchar(1000) NULL;
IF COL_LENGTH('dbo.negocio','publicado') IS NULL ALTER TABLE dbo.negocio ADD publicado bit NOT NULL DEFAULT 1;
GO
SET XACT_ABORT ON;
BEGIN TRANSACTION;
UPDATE n SET publicado=0 FROM dbo.negocio n JOIN (VALUES
(N'Mesa Centro',N'Trujillo'),
(N'Mesa Primavera',N'Víctor Larco Herrera'),
(N'Mesa California',N'La Esperanza'),
(N'Mesa Palmeras',N'Trujillo'),
(N'Mesa Alameda',N'Víctor Larco Herrera'),
(N'Mesa Jardines',N'La Esperanza'),
(N'Mesa Aurora',N'Trujillo'),
(N'Mesa Horizonte',N'Víctor Larco Herrera'),
(N'Mesa Cedros',N'La Esperanza'),
(N'Mesa Mirador',N'Trujillo'),
(N'Mesa Sol',N'Víctor Larco Herrera'),
(N'Mesa Luna',N'La Esperanza'),
(N'Café Centro',N'Trujillo'),
(N'Café Primavera',N'Víctor Larco Herrera'),
(N'Café California',N'La Esperanza'),
(N'Café Palmeras',N'Trujillo'),
(N'Café Alameda',N'Víctor Larco Herrera'),
(N'Café Jardines',N'La Esperanza'),
(N'Café Aurora',N'Trujillo'),
(N'Café Horizonte',N'Víctor Larco Herrera'),
(N'Café Cedros',N'La Esperanza'),
(N'Café Mirador',N'Trujillo'),
(N'Café Sol',N'Víctor Larco Herrera'),
(N'Café Luna',N'La Esperanza'),
(N'Estudio 28',N'Víctor Larco Herrera'),
(N'Barbería Primavera',N'Víctor Larco Herrera'),
(N'Barbería California',N'La Esperanza'),
(N'Barbería Palmeras',N'Trujillo'),
(N'Barbería Alameda',N'Víctor Larco Herrera'),
(N'Barbería Jardines',N'La Esperanza'),
(N'Barbería Aurora',N'Trujillo'),
(N'Barbería Horizonte',N'Víctor Larco Herrera'),
(N'Barbería Cedros',N'La Esperanza'),
(N'Barbería Mirador',N'Trujillo'),
(N'Barbería Sol',N'Víctor Larco Herrera'),
(N'Barbería Luna',N'La Esperanza'),
(N'Brillo Studio',N'Trujillo'),
(N'Studio Primavera',N'Víctor Larco Herrera'),
(N'Studio California',N'La Esperanza'),
(N'Studio Palmeras',N'Trujillo'),
(N'Studio Alameda',N'Víctor Larco Herrera'),
(N'Studio Jardines',N'La Esperanza'),
(N'Studio Aurora',N'Trujillo'),
(N'Studio Horizonte',N'Víctor Larco Herrera'),
(N'Studio Cedros',N'La Esperanza'),
(N'Studio Mirador',N'Trujillo'),
(N'Studio Sol',N'Víctor Larco Herrera'),
(N'Studio Luna',N'La Esperanza'),
(N'Huella Sana',N'Trujillo'),
(N'Vet Primavera',N'Víctor Larco Herrera'),
(N'Vet California',N'La Esperanza'),
(N'Vet Palmeras',N'Trujillo'),
(N'Vet Alameda',N'Víctor Larco Herrera'),
(N'Vet Jardines',N'La Esperanza'),
(N'Vet Aurora',N'Trujillo'),
(N'Vet Horizonte',N'Víctor Larco Herrera'),
(N'Vet Cedros',N'La Esperanza'),
(N'Vet Mirador',N'Trujillo'),
(N'Vet Sol',N'Víctor Larco Herrera'),
(N'Vet Luna',N'La Esperanza'),
(N'Taller Centro',N'Trujillo'),
(N'Taller Primavera',N'Víctor Larco Herrera'),
(N'Taller California',N'La Esperanza'),
(N'Taller Palmeras',N'Trujillo'),
(N'Taller Alameda',N'Víctor Larco Herrera'),
(N'Taller Jardines',N'La Esperanza'),
(N'Taller Aurora',N'Trujillo'),
(N'Taller Horizonte',N'Víctor Larco Herrera'),
(N'Taller Cedros',N'La Esperanza'),
(N'Taller Mirador',N'Trujillo'),
(N'Taller Sol',N'Víctor Larco Herrera'),
(N'Taller Luna',N'La Esperanza'),
(N'Lavandería Centro',N'Trujillo'),
(N'Lavandería Primavera',N'Víctor Larco Herrera'),
(N'Lavandería California',N'La Esperanza'),
(N'Lavandería Palmeras',N'Trujillo'),
(N'Lavandería Alameda',N'Víctor Larco Herrera'),
(N'Lavandería Jardines',N'La Esperanza'),
(N'Lavandería Aurora',N'Trujillo'),
(N'Lavandería Horizonte',N'Víctor Larco Herrera'),
(N'Lavandería Cedros',N'La Esperanza'),
(N'Lavandería Mirador',N'Trujillo'),
(N'Lavandería Sol',N'Víctor Larco Herrera'),
(N'Lavandería Luna',N'La Esperanza'),
(N'Atelier Centro',N'Trujillo'),
(N'Atelier Primavera',N'Víctor Larco Herrera'),
(N'Atelier California',N'La Esperanza'),
(N'Atelier Palmeras',N'Trujillo'),
(N'Atelier Alameda',N'Víctor Larco Herrera'),
(N'Atelier Jardines',N'La Esperanza'),
(N'Atelier Aurora',N'Trujillo'),
(N'Atelier Horizonte',N'Víctor Larco Herrera'),
(N'Atelier Cedros',N'La Esperanza'),
(N'Atelier Mirador',N'Trujillo'),
(N'Atelier Sol',N'Víctor Larco Herrera'),
(N'Atelier Luna',N'La Esperanza'),
(N'Brillo Studio',N'Trujillo'),
(N'Huella Sana',N'Trujillo'),
(N'Estudio 28',N'Víctor Larco Herrera')) d(nombre,distrito) ON n.nombre=d.nombre AND n.distrito=d.distrito WHERE n.foto IS NULL;
DECLARE @id bigint;
IF NOT EXISTS(SELECT 1 FROM dbo.usuario WHERE correo='local501@yaesta.test') INSERT dbo.usuario(nombre,correo,clave_hash,rol,activo,acepta_recordatorios) VALUES(N'Clini Pets · Jardines del Golf','local501@yaesta.test','$2a$10$L8qWzV9C0Dofp3jdYCwSfO1NMooyTVGRV0RI1kf0zYMAcxtgKD7Ba','NEGOCIO',1,0);
IF NOT EXISTS (SELECT 1 FROM dbo.negocio WHERE clave_catalogo=N'golf')
BEGIN
 INSERT dbo.negocio(clave_catalogo,nombre,categoria,distrito,direccion,contacto,foto,propietario_id,matriz_id,publicado,acepta_turnos,tolerancia_minutos,latitud,longitud)
 VALUES (N'golf',N'Clini Pets · Jardines del Golf',N'Veterinaria',N'Víctor Larco Herrera',N'Urb. Jardines del Golf Mz. 04 Lote 17',N'996 658 011',N'/images/locales/golf.webp',(SELECT id FROM dbo.usuario WHERE correo=N'local501@yaesta.test'),NULL,1,1,5,NULL,NULL);
 SET @id=SCOPE_IDENTITY();
 INSERT dbo.agenda_local VALUES (@id,'09:00','18:00','20000101');
 INSERT dbo.servicio(negocio_id,nombre,precio,duracion_minutos,activo) VALUES(@id,N'Consulta (demo)',20,30,1);
 INSERT dbo.producto(negocio_id,nombre,precio) VALUES(@id,N'Correa (demo)',10);
END;
IF NOT EXISTS (SELECT 1 FROM dbo.negocio WHERE clave_catalogo=N'california')
BEGIN
 INSERT dbo.negocio(clave_catalogo,nombre,categoria,distrito,direccion,contacto,foto,propietario_id,matriz_id,publicado,acepta_turnos,tolerancia_minutos,latitud,longitud)
 VALUES (N'california',N'Clini Pets · California',N'Veterinaria',N'Víctor Larco Herrera',N'Av. Fátima 596',N'969 404 147',N'/images/locales/california.webp',(SELECT id FROM dbo.usuario WHERE correo=N'local501@yaesta.test'),(SELECT id FROM dbo.negocio WHERE clave_catalogo=N'golf'),1,1,5,NULL,NULL);
 SET @id=SCOPE_IDENTITY();
 INSERT dbo.agenda_local VALUES (@id,'09:00','18:00','20000101');
 INSERT dbo.servicio(negocio_id,nombre,precio,duracion_minutos,activo) VALUES(@id,N'Consulta (demo)',20,30,1);
 INSERT dbo.producto(negocio_id,nombre,precio) VALUES(@id,N'Correa (demo)',10);
END;
IF NOT EXISTS(SELECT 1 FROM dbo.usuario WHERE correo='local301@yaesta.test') INSERT dbo.usuario(nombre,correo,clave_hash,rol,activo,acepta_recordatorios) VALUES(N'Barbería Norte · Centro','local301@yaesta.test','$2a$10$JWgo8tIpP93s5b4TyVPSy.9WaGUr5q2YVrCjfF3n5n.P6lYpoNGQu','NEGOCIO',1,0);
IF NOT EXISTS (SELECT 1 FROM dbo.negocio WHERE clave_catalogo=N'melo')
BEGIN
 INSERT dbo.negocio(clave_catalogo,nombre,categoria,distrito,direccion,contacto,foto,propietario_id,matriz_id,publicado,acepta_turnos,tolerancia_minutos,latitud,longitud)
 VALUES (N'melo',N'Barbería Norte · Centro',N'Barbería',N'Trujillo',N'Sede de demostración · Trujillo',N'',N'/images/locales/melo.jpg',(SELECT id FROM dbo.usuario WHERE correo=N'local301@yaesta.test'),NULL,1,1,5,NULL,NULL);
 SET @id=SCOPE_IDENTITY();
 INSERT dbo.agenda_local VALUES (@id,'09:00','18:00','20000101');
 INSERT dbo.servicio(negocio_id,nombre,precio,duracion_minutos,activo) VALUES(@id,N'Corte (demo)',20,30,1);
 INSERT dbo.producto(negocio_id,nombre,precio) VALUES(@id,N'Cera para cabello (demo)',10);
END;
IF NOT EXISTS(SELECT 1 FROM dbo.usuario WHERE correo='local302@yaesta.test') INSERT dbo.usuario(nombre,correo,clave_hash,rol,activo,acepta_recordatorios) VALUES(N'Barbería Horizonte · Esperanza','local302@yaesta.test','$2a$10$kRRK1EgyPhNkpKqWKOT.w.JU7CBcJigxdWY8rLUA.DEbpoTpFQsoy','NEGOCIO',1,0);
IF NOT EXISTS (SELECT 1 FROM dbo.negocio WHERE clave_catalogo=N'montreal')
BEGIN
 INSERT dbo.negocio(clave_catalogo,nombre,categoria,distrito,direccion,contacto,foto,propietario_id,matriz_id,publicado,acepta_turnos,tolerancia_minutos,latitud,longitud)
 VALUES (N'montreal',N'Barbería Horizonte · Esperanza',N'Barbería',N'La Esperanza',N'Sede de demostración · La Esperanza',N'',N'/images/locales/montreal.jpg',(SELECT id FROM dbo.usuario WHERE correo=N'local302@yaesta.test'),NULL,1,1,5,NULL,NULL);
 SET @id=SCOPE_IDENTITY();
 INSERT dbo.agenda_local VALUES (@id,'09:00','18:00','20000101');
 INSERT dbo.servicio(negocio_id,nombre,precio,duracion_minutos,activo) VALUES(@id,N'Corte (demo)',20,30,1);
 INSERT dbo.producto(negocio_id,nombre,precio) VALUES(@id,N'Cera para cabello (demo)',10);
END;
IF NOT EXISTS (SELECT 1 FROM dbo.negocio WHERE clave_catalogo=N'salon')
BEGIN
 INSERT dbo.negocio(clave_catalogo,nombre,categoria,distrito,direccion,contacto,foto,propietario_id,matriz_id,publicado,acepta_turnos,tolerancia_minutos,latitud,longitud)
 VALUES (N'salon',N'Coloretto Salon y Spa',N'Salón de uñas',N'Trujillo',N'Isabel de Bobadilla 330, dpto. 101',N'',N'/images/locales/salon.jpg',(SELECT id FROM dbo.usuario WHERE correo=N'brillo@yaesta.test'),NULL,1,1,5,-8.120328903198242,-79.03181457519531);
 SET @id=SCOPE_IDENTITY();
 INSERT dbo.agenda_local VALUES (@id,'09:00','18:00','20000101');
 INSERT dbo.servicio(negocio_id,nombre,precio,duracion_minutos,activo) VALUES(@id,N'Manicure (demo)',20,30,1);
 INSERT dbo.producto(negocio_id,nombre,precio) VALUES(@id,N'Esmalte (demo)',10);
END;
IF NOT EXISTS(SELECT 1 FROM dbo.usuario WHERE correo='local402@yaesta.test') INSERT dbo.usuario(nombre,correo,clave_hash,rol,activo,acepta_recordatorios) VALUES(N'Uñas Coral · Primavera','local402@yaesta.test','$2a$10$kqZJCWs6XH8Jc8nP.gptgur.Za0.4NP0Vp4ZHXD0sqCPTRzosznya','NEGOCIO',1,0);
IF NOT EXISTS (SELECT 1 FROM dbo.negocio WHERE clave_catalogo=N'perfect')
BEGIN
 INSERT dbo.negocio(clave_catalogo,nombre,categoria,distrito,direccion,contacto,foto,propietario_id,matriz_id,publicado,acepta_turnos,tolerancia_minutos,latitud,longitud)
 VALUES (N'perfect',N'Uñas Coral · Primavera',N'Salón de uñas',N'Trujillo',N'Sede de demostración · Trujillo',N'',N'/images/locales/perfect.jpg',(SELECT id FROM dbo.usuario WHERE correo=N'local402@yaesta.test'),NULL,1,1,5,NULL,NULL);
 SET @id=SCOPE_IDENTITY();
 INSERT dbo.agenda_local VALUES (@id,'09:00','18:00','20000101');
 INSERT dbo.servicio(negocio_id,nombre,precio,duracion_minutos,activo) VALUES(@id,N'Manicure (demo)',20,30,1);
 INSERT dbo.producto(negocio_id,nombre,precio) VALUES(@id,N'Esmalte (demo)',10);
END;
IF NOT EXISTS(SELECT 1 FROM dbo.usuario WHERE correo='local101@yaesta.test') INSERT dbo.usuario(nombre,correo,clave_hash,rol,activo,acepta_recordatorios) VALUES(N'El Rincón de Vallejo · Puerto Rico 312','local101@yaesta.test','$2a$10$DQ2B3Ht5PzRoVmMHcovwCe4I5YvRuE5fhjB3ZxXl9hxGb8J7j0gxa','NEGOCIO',1,0);
IF NOT EXISTS (SELECT 1 FROM dbo.negocio WHERE clave_catalogo=N'puerto')
BEGIN
 INSERT dbo.negocio(clave_catalogo,nombre,categoria,distrito,direccion,contacto,foto,propietario_id,matriz_id,publicado,acepta_turnos,tolerancia_minutos,latitud,longitud)
 VALUES (N'puerto',N'El Rincón de Vallejo · Puerto Rico 312',N'Restaurante',N'Trujillo',N'Puerto Rico 312',N'',N'/images/locales/puerto.jpg',(SELECT id FROM dbo.usuario WHERE correo=N'local101@yaesta.test'),NULL,1,1,5,NULL,NULL);
 SET @id=SCOPE_IDENTITY();
 INSERT dbo.agenda_local VALUES (@id,'09:00','18:00','20000101');
 INSERT dbo.servicio(negocio_id,nombre,precio,duracion_minutos,activo) VALUES(@id,N'Reserva de mesa (demo)',20,30,1);
 INSERT dbo.producto(negocio_id,nombre,precio) VALUES(@id,N'Bebida (demo)',10);
END;
IF NOT EXISTS (SELECT 1 FROM dbo.negocio WHERE clave_catalogo=N'gamarra')
BEGIN
 INSERT dbo.negocio(clave_catalogo,nombre,categoria,distrito,direccion,contacto,foto,propietario_id,matriz_id,publicado,acepta_turnos,tolerancia_minutos,latitud,longitud)
 VALUES (N'gamarra',N'El Rincón de Vallejo · Jr. Gamarra 795',N'Restaurante',N'Trujillo',N'Jr. Gamarra 795',N'',N'/images/locales/gamarra.jpg',(SELECT id FROM dbo.usuario WHERE correo=N'local101@yaesta.test'),(SELECT id FROM dbo.negocio WHERE clave_catalogo=N'puerto'),1,1,5,NULL,NULL);
 SET @id=SCOPE_IDENTITY();
 INSERT dbo.agenda_local VALUES (@id,'09:00','18:00','20000101');
 INSERT dbo.servicio(negocio_id,nombre,precio,duracion_minutos,activo) VALUES(@id,N'Reserva de mesa (demo)',20,30,1);
 INSERT dbo.producto(negocio_id,nombre,precio) VALUES(@id,N'Bebida (demo)',10);
END;
IF NOT EXISTS (SELECT 1 FROM dbo.negocio WHERE clave_catalogo=N'espana')
BEGIN
 INSERT dbo.negocio(clave_catalogo,nombre,categoria,distrito,direccion,contacto,foto,propietario_id,matriz_id,publicado,acepta_turnos,tolerancia_minutos,latitud,longitud)
 VALUES (N'espana',N'El Rincón de Vallejo · Av. España 736',N'Restaurante',N'Trujillo',N'Av. España 736',N'',N'/images/locales/espana.jpg',(SELECT id FROM dbo.usuario WHERE correo=N'local101@yaesta.test'),(SELECT id FROM dbo.negocio WHERE clave_catalogo=N'puerto'),1,1,5,NULL,NULL);
 SET @id=SCOPE_IDENTITY();
 INSERT dbo.agenda_local VALUES (@id,'09:00','18:00','20000101');
 INSERT dbo.servicio(negocio_id,nombre,precio,duracion_minutos,activo) VALUES(@id,N'Reserva de mesa (demo)',20,30,1);
 INSERT dbo.producto(negocio_id,nombre,precio) VALUES(@id,N'Bebida (demo)',10);
END;
IF NOT EXISTS(SELECT 1 FROM dbo.usuario WHERE correo='local201@yaesta.test') INSERT dbo.usuario(nombre,correo,clave_hash,rol,activo,acepta_recordatorios) VALUES(N'Café Moche · Centro','local201@yaesta.test','$2a$10$g0WQjg.oqvoBT39chU28xOGcCRcPLlLgM3BsCeht56rlX7Zcllo.G','NEGOCIO',1,0);
IF NOT EXISTS (SELECT 1 FROM dbo.negocio WHERE clave_catalogo=N'polo')
BEGIN
 INSERT dbo.negocio(clave_catalogo,nombre,categoria,distrito,direccion,contacto,foto,propietario_id,matriz_id,publicado,acepta_turnos,tolerancia_minutos,latitud,longitud)
 VALUES (N'polo',N'Café Moche · Centro',N'Cafetería',N'Moche',N'Sede de demostración · Moche',N'',N'/images/locales/polo.jpg',(SELECT id FROM dbo.usuario WHERE correo=N'local201@yaesta.test'),NULL,1,1,5,NULL,NULL);
 SET @id=SCOPE_IDENTITY();
 INSERT dbo.agenda_local VALUES (@id,'09:00','18:00','20000101');
 INSERT dbo.servicio(negocio_id,nombre,precio,duracion_minutos,activo) VALUES(@id,N'Reserva de mesa (demo)',20,30,1);
 INSERT dbo.producto(negocio_id,nombre,precio) VALUES(@id,N'Café (demo)',10);
END;
IF NOT EXISTS (SELECT 1 FROM dbo.negocio WHERE clave_catalogo=N'magdalena')
BEGIN
 INSERT dbo.negocio(clave_catalogo,nombre,categoria,distrito,direccion,contacto,foto,propietario_id,matriz_id,publicado,acepta_turnos,tolerancia_minutos,latitud,longitud)
 VALUES (N'magdalena',N'Café Moche · Huanchaco',N'Cafetería',N'Huanchaco',N'Sede de demostración · Huanchaco',N'',N'/images/locales/magdalena.jpg',(SELECT id FROM dbo.usuario WHERE correo=N'local201@yaesta.test'),(SELECT id FROM dbo.negocio WHERE clave_catalogo=N'polo'),1,1,5,NULL,NULL);
 SET @id=SCOPE_IDENTITY();
 INSERT dbo.agenda_local VALUES (@id,'09:00','18:00','20000101');
 INSERT dbo.servicio(negocio_id,nombre,precio,duracion_minutos,activo) VALUES(@id,N'Reserva de mesa (demo)',20,30,1);
 INSERT dbo.producto(negocio_id,nombre,precio) VALUES(@id,N'Café (demo)',10);
END;
IF NOT EXISTS (SELECT 1 FROM dbo.negocio WHERE clave_catalogo=N'abtao')
BEGIN
 INSERT dbo.negocio(clave_catalogo,nombre,categoria,distrito,direccion,contacto,foto,propietario_id,matriz_id,publicado,acepta_turnos,tolerancia_minutos,latitud,longitud)
 VALUES (N'abtao',N'Café Moche · Trujillo',N'Cafetería',N'Trujillo',N'Sede de demostración · Trujillo',N'',N'/images/locales/abtao.jpg',(SELECT id FROM dbo.usuario WHERE correo=N'local201@yaesta.test'),(SELECT id FROM dbo.negocio WHERE clave_catalogo=N'polo'),1,1,5,NULL,NULL);
 SET @id=SCOPE_IDENTITY();
 INSERT dbo.agenda_local VALUES (@id,'09:00','18:00','20000101');
 INSERT dbo.servicio(negocio_id,nombre,precio,duracion_minutos,activo) VALUES(@id,N'Reserva de mesa (demo)',20,30,1);
 INSERT dbo.producto(negocio_id,nombre,precio) VALUES(@id,N'Café (demo)',10);
END;
IF NOT EXISTS(SELECT 1 FROM dbo.usuario WHERE correo='local701@yaesta.test') INSERT dbo.usuario(nombre,correo,clave_hash,rol,activo,acepta_recordatorios) VALUES(N'Lavandería Brisa · Centro','local701@yaesta.test','$2a$10$7qvBYKFmEOtpISaSBU/NUOX6QV75E4X5bUtgZvT.UEB9tEZ1mEype','NEGOCIO',1,0);
IF NOT EXISTS (SELECT 1 FROM dbo.negocio WHERE clave_catalogo=N'marina')
BEGIN
 INSERT dbo.negocio(clave_catalogo,nombre,categoria,distrito,direccion,contacto,foto,propietario_id,matriz_id,publicado,acepta_turnos,tolerancia_minutos,latitud,longitud)
 VALUES (N'marina',N'Lavandería Brisa · Centro',N'Lavandería',N'Trujillo',N'Sede de demostración · Trujillo',N'',N'/images/locales/marina.jpg',(SELECT id FROM dbo.usuario WHERE correo=N'local701@yaesta.test'),NULL,1,1,5,NULL,NULL);
 SET @id=SCOPE_IDENTITY();
 INSERT dbo.agenda_local VALUES (@id,'09:00','18:00','20000101');
 INSERT dbo.servicio(negocio_id,nombre,precio,duracion_minutos,activo) VALUES(@id,N'Recepción de prendas (demo)',20,30,1);
 INSERT dbo.producto(negocio_id,nombre,precio) VALUES(@id,N'Bolsa para prendas (demo)',10);
END;
IF NOT EXISTS (SELECT 1 FROM dbo.negocio WHERE clave_catalogo=N'dosmayo')
BEGIN
 INSERT dbo.negocio(clave_catalogo,nombre,categoria,distrito,direccion,contacto,foto,propietario_id,matriz_id,publicado,acepta_turnos,tolerancia_minutos,latitud,longitud)
 VALUES (N'dosmayo',N'Lavandería Brisa · Buenos Aires',N'Lavandería',N'Víctor Larco Herrera',N'Sede de demostración · Víctor Larco Herrera',N'',N'/images/locales/dosmayo.jpg',(SELECT id FROM dbo.usuario WHERE correo=N'local701@yaesta.test'),(SELECT id FROM dbo.negocio WHERE clave_catalogo=N'marina'),1,1,5,NULL,NULL);
 SET @id=SCOPE_IDENTITY();
 INSERT dbo.agenda_local VALUES (@id,'09:00','18:00','20000101');
 INSERT dbo.servicio(negocio_id,nombre,precio,duracion_minutos,activo) VALUES(@id,N'Recepción de prendas (demo)',20,30,1);
 INSERT dbo.producto(negocio_id,nombre,precio) VALUES(@id,N'Bolsa para prendas (demo)',10);
END;
IF NOT EXISTS (SELECT 1 FROM dbo.negocio WHERE clave_catalogo=N'balta')
BEGIN
 INSERT dbo.negocio(clave_catalogo,nombre,categoria,distrito,direccion,contacto,foto,propietario_id,matriz_id,publicado,acepta_turnos,tolerancia_minutos,latitud,longitud)
 VALUES (N'balta',N'Lavandería Brisa · Esperanza',N'Lavandería',N'La Esperanza',N'Sede de demostración · La Esperanza',N'',N'/images/locales/balta.jpg',(SELECT id FROM dbo.usuario WHERE correo=N'local701@yaesta.test'),(SELECT id FROM dbo.negocio WHERE clave_catalogo=N'marina'),1,1,5,NULL,NULL);
 SET @id=SCOPE_IDENTITY();
 INSERT dbo.agenda_local VALUES (@id,'09:00','18:00','20000101');
 INSERT dbo.servicio(negocio_id,nombre,precio,duracion_minutos,activo) VALUES(@id,N'Recepción de prendas (demo)',20,30,1);
 INSERT dbo.producto(negocio_id,nombre,precio) VALUES(@id,N'Bolsa para prendas (demo)',10);
END;
IF NOT EXISTS(SELECT 1 FROM dbo.usuario WHERE correo='local601@yaesta.test') INSERT dbo.usuario(nombre,correo,clave_hash,rol,activo,acepta_recordatorios) VALUES(N'Bici Norte · Centro','local601@yaesta.test','$2a$10$2J/IJeUcBtRoXXilxAPeLuDT1TqKpdRws4yaWF/sdCGGYuTNXCopi','NEGOCIO',1,0);
IF NOT EXISTS (SELECT 1 FROM dbo.negocio WHERE clave_catalogo=N'prescott')
BEGIN
 INSERT dbo.negocio(clave_catalogo,nombre,categoria,distrito,direccion,contacto,foto,propietario_id,matriz_id,publicado,acepta_turnos,tolerancia_minutos,latitud,longitud)
 VALUES (N'prescott',N'Bici Norte · Centro',N'Taller de bicicletas',N'Trujillo',N'Sede de demostración · Trujillo',N'',N'/images/locales/prescott.jpg',(SELECT id FROM dbo.usuario WHERE correo=N'local601@yaesta.test'),NULL,1,1,5,NULL,NULL);
 SET @id=SCOPE_IDENTITY();
 INSERT dbo.agenda_local VALUES (@id,'09:00','18:00','20000101');
 INSERT dbo.servicio(negocio_id,nombre,precio,duracion_minutos,activo) VALUES(@id,N'Revisión de bicicleta (demo)',20,30,1);
 INSERT dbo.producto(negocio_id,nombre,precio) VALUES(@id,N'Luz para bicicleta (demo)',10);
END;
IF NOT EXISTS (SELECT 1 FROM dbo.negocio WHERE clave_catalogo=N'inca')
BEGIN
 INSERT dbo.negocio(clave_catalogo,nombre,categoria,distrito,direccion,contacto,foto,propietario_id,matriz_id,publicado,acepta_turnos,tolerancia_minutos,latitud,longitud)
 VALUES (N'inca',N'Bici Norte · Huanchaco',N'Taller de bicicletas',N'Huanchaco',N'Sede de demostración · Huanchaco',N'',N'/images/locales/inca.jpg',(SELECT id FROM dbo.usuario WHERE correo=N'local601@yaesta.test'),(SELECT id FROM dbo.negocio WHERE clave_catalogo=N'prescott'),1,1,5,NULL,NULL);
 SET @id=SCOPE_IDENTITY();
 INSERT dbo.agenda_local VALUES (@id,'09:00','18:00','20000101');
 INSERT dbo.servicio(negocio_id,nombre,precio,duracion_minutos,activo) VALUES(@id,N'Revisión de bicicleta (demo)',20,30,1);
 INSERT dbo.producto(negocio_id,nombre,precio) VALUES(@id,N'Luz para bicicleta (demo)',10);
END;
IF NOT EXISTS(SELECT 1 FROM dbo.usuario WHERE correo='local801@yaesta.test') INSERT dbo.usuario(nombre,correo,clave_hash,rol,activo,acepta_recordatorios) VALUES(N'Atelier Moche','local801@yaesta.test','$2a$10$ellgZRTVILDC4kbua2HdCOzd1LzKkH8pX1j0wiN6.dWPjcsLoYQ9G','NEGOCIO',1,0);
IF NOT EXISTS (SELECT 1 FROM dbo.negocio WHERE clave_catalogo=N'firenze')
BEGIN
 INSERT dbo.negocio(clave_catalogo,nombre,categoria,distrito,direccion,contacto,foto,propietario_id,matriz_id,publicado,acepta_turnos,tolerancia_minutos,latitud,longitud)
 VALUES (N'firenze',N'Atelier Moche',N'Sastrería',N'Moche',N'Sede de demostración · Moche',N'',N'/images/locales/firenze.jpg',(SELECT id FROM dbo.usuario WHERE correo=N'local801@yaesta.test'),NULL,1,1,5,NULL,NULL);
 SET @id=SCOPE_IDENTITY();
 INSERT dbo.agenda_local VALUES (@id,'09:00','18:00','20000101');
 INSERT dbo.servicio(negocio_id,nombre,precio,duracion_minutos,activo) VALUES(@id,N'Toma de medidas (demo)',20,30,1);
 INSERT dbo.producto(negocio_id,nombre,precio) VALUES(@id,N'Corbata (demo)',10);
END;
COMMIT;
GO

USE [yaesta_catalogo];
GO
SET ANSI_NULLS ON;
SET ANSI_PADDING ON;
SET ANSI_WARNINGS ON;
SET ARITHABORT ON;
SET CONCAT_NULL_YIELDS_NULL ON;
SET QUOTED_IDENTIFIER ON;
SET NUMERIC_ROUNDABORT OFF;
SET XACT_ABORT ON;
BEGIN TRANSACTION;
IF OBJECT_ID('dbo.provincia') IS NULL CREATE TABLE dbo.provincia(
 id int PRIMARY KEY,nombre nvarchar(60) NOT NULL UNIQUE,habilitada bit NOT NULL);
IF OBJECT_ID('dbo.distrito') IS NULL CREATE TABLE dbo.distrito(
 provincia_id int NOT NULL REFERENCES dbo.provincia(id),nombre nvarchar(60) NOT NULL,PRIMARY KEY(provincia_id,nombre));
IF NOT EXISTS(SELECT 1 FROM provincia WHERE id=1) INSERT provincia VALUES(1,N'Trujillo',1);
INSERT distrito SELECT 1,v.nombre FROM (VALUES (N'Trujillo'),(N'Víctor Larco Herrera'),(N'La Esperanza'),(N'Huanchaco'),(N'Moche'),(N'Salaverry'),(N'Laredo'),(N'El Porvenir'),(N'Florencia de Mora'),(N'Poroto'),(N'Simbal'),(N'Alto Trujillo')) v(nombre)
WHERE NOT EXISTS(SELECT 1 FROM distrito d WHERE d.provincia_id=1 AND d.nombre=v.nombre);
IF COL_LENGTH('negocio','provincia_id') IS NULL ALTER TABLE negocio ADD provincia_id int NULL;
IF OBJECT_ID('dbo.verificacion_correo') IS NULL CREATE TABLE dbo.verificacion_correo(
 correo varchar(120) PRIMARY KEY,hash_codigo varchar(100) NOT NULL,emitido datetime2 NOT NULL,intentos int NOT NULL);
IF COL_LENGTH('usuario','correo_verificado_en') IS NULL ALTER TABLE usuario ADD correo_verificado_en datetime2 NULL;
IF COL_LENGTH('turno','clave_demo') IS NULL ALTER TABLE turno ADD clave_demo varchar(60) NULL;
IF COL_LENGTH('cita','clave_demo') IS NULL ALTER TABLE cita ADD clave_demo varchar(60) NULL;
COMMIT;
GO
BEGIN TRANSACTION;
UPDATE negocio SET nombre=N'Barbería Norte · Centro',distrito=N'Trujillo',direccion=N'Sede de demostración · Trujillo',latitud=NULL,longitud=NULL,contacto=N'' WHERE clave_catalogo='melo' AND distrito=N'Miraflores' AND nombre=N'Melo Barber Studio Miraflores';
UPDATE negocio SET nombre=N'Barbería Horizonte · Esperanza',distrito=N'La Esperanza',direccion=N'Sede de demostración · La Esperanza',latitud=NULL,longitud=NULL,contacto=N'' WHERE clave_catalogo='montreal' AND distrito=N'Miraflores' AND nombre=N'Montreal Spa & Barbería';
UPDATE negocio SET nombre=N'Uñas Coral · Primavera',distrito=N'Trujillo',direccion=N'Sede de demostración · Trujillo',latitud=NULL,longitud=NULL,contacto=N'' WHERE clave_catalogo='perfect' AND distrito=N'Miraflores' AND nombre=N'Perfect Nails Salón';
UPDATE negocio SET nombre=N'Café Moche · Centro',distrito=N'Moche',direccion=N'Sede de demostración · Moche',latitud=NULL,longitud=NULL,contacto=N'' WHERE clave_catalogo='polo' AND distrito=N'Santiago de Surco' AND nombre=N'Pastelería San Antonio · El Polo';
UPDATE negocio SET nombre=N'Café Moche · Huanchaco',distrito=N'Huanchaco',direccion=N'Sede de demostración · Huanchaco',latitud=NULL,longitud=NULL,contacto=N'' WHERE clave_catalogo='magdalena' AND distrito=N'Magdalena del Mar' AND nombre=N'Pastelería San Antonio · Magdalena';
UPDATE negocio SET nombre=N'Café Moche · Trujillo',distrito=N'Trujillo',direccion=N'Sede de demostración · Trujillo',latitud=NULL,longitud=NULL,contacto=N'' WHERE clave_catalogo='abtao' AND distrito=N'San Isidro' AND nombre=N'Pastelería San Antonio · Abtao';
UPDATE negocio SET nombre=N'Lavandería Brisa · Centro',distrito=N'Trujillo',direccion=N'Sede de demostración · Trujillo',latitud=NULL,longitud=NULL,contacto=N'' WHERE clave_catalogo='marina' AND distrito=N'San Miguel' AND nombre=N'Pressto · San Miguel';
UPDATE negocio SET nombre=N'Lavandería Brisa · Buenos Aires',distrito=N'Víctor Larco Herrera',direccion=N'Sede de demostración · Víctor Larco Herrera',latitud=NULL,longitud=NULL,contacto=N'' WHERE clave_catalogo='dosmayo' AND distrito=N'San Isidro' AND nombre=N'Pressto · San Isidro';
UPDATE negocio SET nombre=N'Lavandería Brisa · Esperanza',distrito=N'La Esperanza',direccion=N'Sede de demostración · La Esperanza',latitud=NULL,longitud=NULL,contacto=N'' WHERE clave_catalogo='balta' AND distrito=N'Chiclayo' AND nombre=N'Pressto · Chiclayo';
UPDATE negocio SET nombre=N'Bici Norte · Centro',distrito=N'Trujillo',direccion=N'Sede de demostración · Trujillo',latitud=NULL,longitud=NULL,contacto=N'' WHERE clave_catalogo='prescott' AND distrito=N'San Isidro' AND nombre=N'Tatoo · San Isidro';
UPDATE negocio SET nombre=N'Bici Norte · Huanchaco',distrito=N'Huanchaco',direccion=N'Sede de demostración · Huanchaco',latitud=NULL,longitud=NULL,contacto=N'' WHERE clave_catalogo='inca' AND distrito=N'Santiago de Surco' AND nombre=N'Tatoo · Santiago de Surco';
UPDATE negocio SET nombre=N'Atelier Moche',distrito=N'Moche',direccion=N'Sede de demostración · Moche',latitud=NULL,longitud=NULL,contacto=N'' WHERE clave_catalogo='firenze' AND distrito=N'Miraflores' AND nombre=N'Atelier Firenze · La Mar';

-- Puntos aproximados para las sedes ficticias, identificadas en la ficha y el mapa.
UPDATE n SET latitud=v.lat,longitud=v.lon FROM negocio n JOIN (VALUES
 ('melo',-8.1112,-79.0298),('montreal',-8.0732,-79.0458),('perfect',-8.1038,-79.0294),
 ('polo',-8.1712,-79.0092),('magdalena',-8.0793,-79.1190),('abtao',-8.1116,-79.0260),
 ('marina',-8.1107,-79.0316),('dosmayo',-8.1356,-79.0510),('balta',-8.0750,-79.0439),
 ('prescott',-8.1108,-79.0282),('inca',-8.0797,-79.1182),('firenze',-8.1718,-79.0095)) v(clave,lat,lon)
 ON n.clave_catalogo=v.clave WHERE n.direccion=CONCAT(N'Sede de demostración · ',n.distrito) AND n.latitud IS NULL AND n.longitud IS NULL;
UPDATE n SET provincia_id=d.provincia_id FROM negocio n JOIN distrito d ON d.nombre=n.distrito AND d.provincia_id=1 WHERE n.provincia_id IS NULL;
UPDATE negocio SET publicado=0 WHERE provincia_id IS NULL;
IF OBJECT_ID('fk_negocio_distrito') IS NULL ALTER TABLE negocio ADD CONSTRAINT fk_negocio_distrito
 FOREIGN KEY(provincia_id,distrito) REFERENCES distrito(provincia_id,nombre);
IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID('turno') AND name='uq_turno_demo')
 CREATE UNIQUE INDEX uq_turno_demo ON turno(clave_demo) WHERE clave_demo IS NOT NULL;
IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID('cita') AND name='uq_cita_demo')
 CREATE UNIQUE INDEX uq_cita_demo ON cita(clave_demo) WHERE clave_demo IS NOT NULL;

-- Las sedes ficticias son ejemplos académicos. Cada una tiene un cliente demo independiente.
DECLARE @ahora datetime2=CONVERT(datetime2,SYSUTCDATETIME() AT TIME ZONE 'UTC' AT TIME ZONE 'SA Pacific Standard Time');
DECLARE @hoy datetime2=CAST(CAST(@ahora AS date) AS datetime2);
DECLARE @sedes TABLE(id bigint,clave varchar(32),servicio bigint,precio decimal(10,2),duracion int,correo varchar(120));
INSERT @sedes SELECT n.id,n.clave_catalogo,s.id,s.precio,s.duracion_minutos,CONCAT('demo.',n.clave_catalogo,'@yaesta.test')
 FROM negocio n CROSS APPLY(SELECT TOP 1 id,precio,duracion_minutos FROM servicio WHERE negocio_id=n.id AND activo=1 ORDER BY id)s
 WHERE n.publicado=1 AND n.provincia_id=1 AND n.clave_catalogo IS NOT NULL;
INSERT usuario(nombre,correo,clave_hash,rol,activo,acepta_recordatorios)
 SELECT CONCAT('Visitante demo · ',s.clave),s.correo,u.clave_hash,'CLIENTE',1,0 FROM @sedes s
 JOIN usuario u ON u.correo='fatima@yaesta.test' WHERE NOT EXISTS(SELECT 1 FROM usuario WHERE correo=s.correo);
INSERT turno(negocio_id,servicio_id,nombre_presencial,estado,origen,solicitado_en,llegada_en,llamado_en,inicio_en,fin_en,tolerancia_minutos,precio_servicio,clave_demo)
 SELECT s.id,s.servicio,v.nombre,v.estado,'PRESENCIAL',DATEADD(minute,-50,@ahora),
 CASE WHEN v.estado<>'AUSENTE' THEN DATEADD(minute,-50,@ahora) END,
 CASE WHEN v.estado IN ('ATENDIDO','AUSENTE') THEN DATEADD(minute,-40,@ahora) END,
 CASE WHEN v.estado='ATENDIDO' THEN DATEADD(minute,-35,@ahora) END,
 CASE WHEN v.estado<>'EN_ESPERA' THEN @ahora END,5,s.precio,CONCAT(s.clave,'-',v.estado,CASE WHEN v.estado<>'EN_ESPERA' THEN CONVERT(char(8),@hoy,112) END)
 FROM @sedes s CROSS JOIN(VALUES('EN_ESPERA',N'Lucía · demo'),('ATENDIDO',N'Mateo · demo'),
 ('CANCELADO',N'Rosa · demo')) v(estado,nombre)
 WHERE NOT EXISTS(SELECT 1 FROM turno WHERE clave_demo=CONCAT(s.clave,'-',v.estado,CASE WHEN v.estado<>'EN_ESPERA' THEN CONVERT(char(8),@hoy,112) END));
INSERT turno(negocio_id,servicio_id,cliente_id,estado,origen,solicitado_en,llamado_en,fin_en,tolerancia_minutos,precio_servicio,clave_demo)
 SELECT s.id,s.servicio,u.id,'AUSENTE','BUSQUEDA',DATEADD(minute,-40,@ahora),DATEADD(minute,-10,@ahora),@ahora,5,s.precio,CONCAT(s.clave,'-AUSENTE-',CONVERT(char(8),@hoy,112))
 FROM @sedes s JOIN usuario u ON u.correo=s.correo WHERE NOT EXISTS(SELECT 1 FROM turno WHERE clave_demo=CONCAT(s.clave,'-AUSENTE-',CONVERT(char(8),@hoy,112)));
-- Seleccionar un intervalo libre dentro de la agenda para hoy y mañana.
;WITH numeros AS (SELECT 0 i UNION ALL SELECT i+1 FROM numeros WHERE i<95)
INSERT cita(negocio_id,servicio_id,cliente_id,inicio,fin,precio,descuento,clave_demo)
 SELECT s.id,s.servicio,u.id,h.inicio,DATEADD(minute,s.duracion,h.inicio),s.precio,0,CONCAT(s.clave,'-cita-',CONVERT(char(8),DATEADD(day,dias.n,@hoy),112))
 FROM @sedes s JOIN usuario u ON u.correo=s.correo JOIN agenda_local a ON a.negocio_id=s.id
 CROSS JOIN (VALUES(0),(1))dias(n)
 CROSS APPLY(SELECT TOP 1 t.inicio FROM numeros
 CROSS APPLY(SELECT DATEADD(minute,DATEDIFF(minute,CAST('00:00' AS time),a.apertura)+15*i,DATEADD(day,dias.n,@hoy)) inicio)t
 WHERE DATEADD(minute,s.duracion,t.inicio)<=DATEADD(minute,DATEDIFF(minute,CAST('00:00' AS time),a.cierre),DATEADD(day,dias.n,@hoy))
 AND NOT EXISTS(SELECT 1 FROM cita c WHERE c.cancelada=0 AND (c.negocio_id=s.id OR c.cliente_id=u.id)
 AND c.inicio<DATEADD(minute,s.duracion,t.inicio) AND c.fin>t.inicio)
 ORDER BY CASE WHEN t.inicio>@ahora THEN 0 ELSE 1 END,t.inicio)h
 WHERE NOT EXISTS(SELECT 1 FROM cita WHERE clave_demo=CONCAT(s.clave,'-cita-',CONVERT(char(8),DATEADD(day,dias.n,@hoy),112)));
COMMIT;
GO
USE [yaesta_catalogo];
GO
SET XACT_ABORT ON;
SET QUOTED_IDENTIFIER ON;
SET ANSI_NULLS ON;
BEGIN TRANSACTION;
IF COL_LENGTH('dbo.cita','atendida_en') IS NULL
 ALTER TABLE dbo.cita ADD atendida_en datetime2(0) NULL;
IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID('dbo.cita') AND name='uq_cita_sede')
 CREATE UNIQUE INDEX uq_cita_sede ON dbo.cita(id,negocio_id);
IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID('dbo.producto') AND name='uq_producto_sede')
 CREATE UNIQUE INDEX uq_producto_sede ON dbo.producto(id,negocio_id);
IF OBJECT_ID('dbo.compra_cita') IS NULL
 CREATE TABLE dbo.compra_cita(
  cita_id bigint NOT NULL, negocio_id bigint NOT NULL, producto_id bigint NOT NULL,
  cantidad int NOT NULL CHECK(cantidad>0), precio_unitario decimal(10,2) NOT NULL CHECK(precio_unitario>=0),
  PRIMARY KEY(cita_id,producto_id), FOREIGN KEY(cita_id,negocio_id) REFERENCES dbo.cita(id,negocio_id),
  FOREIGN KEY(producto_id,negocio_id) REFERENCES dbo.producto(id,negocio_id));
IF OBJECT_ID('dbo.resena_cita') IS NULL
 CREATE TABLE dbo.resena_cita(cita_id bigint PRIMARY KEY REFERENCES dbo.cita(id),
 estrellas tinyint NOT NULL CHECK(estrellas BETWEEN 1 AND 5), comentario nvarchar(350) NOT NULL);
COMMIT;
GO
SET XACT_ABORT ON;
BEGIN TRANSACTION;
DECLARE @hoy datetime2=CAST(CAST(SYSUTCDATETIME() AT TIME ZONE 'UTC' AT TIME ZONE 'SA Pacific Standard Time' AS date) AS datetime2);
DECLARE @clientes TABLE(n int,nombre nvarchar(100));
INSERT @clientes VALUES(0,N'Valeria Ríos'),(1,N'Diego Acuña'),(2,N'Mariana Vera'),(3,N'Andrés Silva'),(4,N'Camila Soto'),(5,N'Lucía Ramos');
-- Cuentas académicas por sede para que las visitas sean independientes.
INSERT usuario(nombre,correo,clave_hash,rol,activo,acepta_recordatorios,correo_verificado_en)
SELECT x.nombre,CONCAT('visita.',n.clave_catalogo,'.',x.n,'@yaesta.test'),u.clave_hash,'CLIENTE',1,0,@hoy
FROM negocio n CROSS JOIN @clientes x JOIN usuario u ON u.correo='fatima@yaesta.test'
WHERE n.publicado=1 AND n.provincia_id=1 AND n.clave_catalogo IS NOT NULL AND NOT EXISTS
(SELECT 1 FROM usuario WHERE correo=CONCAT('visita.',n.clave_catalogo,'.',x.n,'@yaesta.test'));
;WITH numeros AS (SELECT 1 i UNION ALL SELECT i+1 FROM numeros WHERE i<24),
sedes AS (SELECT n.*,ROW_NUMBER() OVER(ORDER BY n.id) orden FROM negocio n
 WHERE publicado=1 AND provincia_id=1 AND clave_catalogo IS NOT NULL),
servicios AS (SELECT s.*,ROW_NUMBER() OVER(PARTITION BY negocio_id ORDER BY id)-1 posicion,
 COUNT(*) OVER(PARTITION BY negocio_id) total FROM servicio s WHERE activo=1)
INSERT cita(negocio_id,servicio_id,cliente_id,inicio,fin,precio,descuento,cancelada,atendida_en,clave_demo)
SELECT n.id,s.id,u.id,t.inicio,DATEADD(minute,s.duracion_minutos,t.inicio),s.precio,0,
 CASE WHEN i%7=0 THEN 1 ELSE 0 END,
 CASE WHEN i%7<>0 THEN DATEADD(minute,s.duracion_minutos,t.inicio) END,t.clave
FROM sedes n JOIN servicios s ON s.negocio_id=n.id CROSS JOIN numeros
JOIN usuario u ON u.correo=CONCAT('visita.',n.clave_catalogo,'.',(i+n.orden)%6,'@yaesta.test')
CROSS APPLY(SELECT DATEADD(hour,9+2*(i%3)+CAST(n.orden%2 AS int),DATEADD(day,-(1+(i-1)/3+(i-1)/5),@hoy)) inicio,
 CONCAT('hist-',n.clave_catalogo,'-',i) clave)t
WHERE s.posicion=i%s.total AND i<=12+n.orden%13
AND NOT EXISTS(SELECT 1 FROM cita WHERE clave_demo=t.clave OR
 ((negocio_id=n.id OR cliente_id=u.id) AND cancelada=0 AND inicio<DATEADD(minute,s.duracion_minutos,t.inicio) AND fin>t.inicio));
INSERT compra_cita(cita_id,negocio_id,producto_id,cantidad,precio_unitario)
SELECT c.id,c.negocio_id,p.id,1+c.id%2,p.precio FROM cita c
CROSS APPLY(SELECT TOP 1 id,precio FROM producto WHERE negocio_id=c.negocio_id ORDER BY id)p
WHERE c.clave_demo LIKE 'hist-%' AND c.atendida_en IS NOT NULL AND c.id%3<>0
AND NOT EXISTS(SELECT 1 FROM compra_cita WHERE cita_id=c.id);
INSERT resena_cita(cita_id,estrellas,comentario)
SELECT c.id,CASE c.id%4 WHEN 0 THEN 3 WHEN 1 THEN 4 ELSE 5 END,
 CASE c.id%4 WHEN 0 THEN N'El servicio fue bueno, aunque esperé más de lo previsto.'
 WHEN 1 THEN N'Me atendieron bien y resolvieron mis dudas.'
 WHEN 2 THEN N'Respetaron mi horario y la atención fue excelente.'
 ELSE N'Todo estuvo listo a la hora de mi cita.' END
FROM cita c WHERE c.clave_demo LIKE 'hist-%' AND atendida_en IS NOT NULL AND c.id%3<>1
AND NOT EXISTS(SELECT 1 FROM resena_cita WHERE cita_id=c.id);
-- Dos días de agenda de muestra. Se elige un intervalo libre para cada sede.
;WITH minutos AS (SELECT 0 k UNION ALL SELECT k+1 FROM minutos WHERE k<95)
INSERT cita(negocio_id,servicio_id,cliente_id,inicio,fin,precio,descuento,clave_demo)
SELECT n.id,s.id,u.id,h.inicio,DATEADD(minute,s.duracion_minutos,h.inicio),s.precio,0,
 CONCAT('proxima-',n.clave_catalogo,'-',d.dia)
FROM negocio n JOIN agenda_local a ON a.negocio_id=n.id CROSS JOIN (VALUES(1),(2))d(dia)
JOIN usuario u ON u.correo=CONCAT('visita.',n.clave_catalogo,'.',(n.id+d.dia)%6,'@yaesta.test')
CROSS APPLY(SELECT TOP 1 id,precio,duracion_minutos FROM servicio WHERE negocio_id=n.id AND activo=1 ORDER BY id)s
CROSS APPLY(SELECT TOP 1 t.inicio FROM minutos
 CROSS APPLY(SELECT DATEADD(minute,DATEDIFF(minute,CAST('00:00' AS time),a.apertura)+15*k,DATEADD(day,d.dia,@hoy)) inicio)t
 WHERE DATEADD(minute,s.duracion_minutos,t.inicio)<=DATEADD(minute,DATEDIFF(minute,CAST('00:00' AS time),a.cierre),DATEADD(day,d.dia,@hoy))
 AND NOT EXISTS(SELECT 1 FROM cita c WHERE c.cancelada=0 AND (c.negocio_id=n.id OR c.cliente_id=u.id)
 AND c.inicio<DATEADD(minute,s.duracion_minutos,t.inicio) AND c.fin>t.inicio)
 ORDER BY t.inicio)h
WHERE n.publicado=1 AND n.provincia_id=1 AND n.clave_catalogo IS NOT NULL
AND NOT EXISTS(SELECT 1 FROM cita WHERE clave_demo=CONCAT('proxima-',n.clave_catalogo,'-',d.dia));
-- Diferenciar los turnos presenciales ficticios que antes usaban el mismo nombre en ambas sucursales.
UPDATE t SET nombre_presencial=CASE n.clave_catalogo WHEN 'golf' THEN N'Mariana Vera · demo' ELSE N'Diego Acuña · demo' END
FROM turno t JOIN negocio n ON n.id=t.negocio_id
WHERE n.clave_catalogo IN ('golf','california') AND t.clave_demo=CONCAT(n.clave_catalogo,'-EN_ESPERA')
 AND t.nombre_presencial=N'Lucía · demo';
COMMIT;
GO

USE [yaesta_catalogo];
GO
SET XACT_ABORT ON;
BEGIN TRANSACTION;

UPDATE dbo.servicio SET nombre=LEFT(nombre,LEN(nombre)-7)
 WHERE nombre LIKE N'% (demo)' AND LEN(nombre)>7;

-- Conservar el producto y sus compras incluso si el propietario ya creó otro con el nombre limpio.
DECLARE @id bigint, @local bigint, @base nvarchar(100), @nombre nvarchar(100), @numero int;
DECLARE productos CURSOR LOCAL FAST_FORWARD FOR
 SELECT id,negocio_id,LEFT(nombre,LEN(nombre)-7) FROM dbo.producto
 WHERE nombre LIKE N'% (demo)' AND LEN(nombre)>7 ORDER BY id;
OPEN productos;
FETCH NEXT FROM productos INTO @id,@local,@base;
WHILE @@FETCH_STATUS=0
BEGIN
 SET @nombre=@base;
 SET @numero=1;
 WHILE EXISTS (SELECT 1 FROM dbo.producto WHERE negocio_id=@local AND nombre=@nombre AND id<>@id)
 BEGIN
  SET @numero=@numero+1;
  SET @nombre=CONCAT(LEFT(@base,86),N' (',@numero,N')');
 END;
 UPDATE dbo.producto SET nombre=@nombre WHERE id=@id;
 FETCH NEXT FROM productos INTO @id,@local,@base;
END;
CLOSE productos;
DEALLOCATE productos;

UPDATE dbo.turno SET nombre_presencial=LEFT(nombre_presencial,LEN(nombre_presencial)-7)
 WHERE nombre_presencial LIKE N'% · demo' AND clave_demo IS NOT NULL;
UPDATE dbo.usuario SET nombre=REPLACE(nombre,N'Visitante demo · ',N'Visitante · ')
 WHERE nombre LIKE N'Visitante demo · %' AND correo LIKE 'demo.%@yaesta.test';
UPDATE dbo.negocio SET direccion=CONCAT(N'Sede · ',distrito)
 WHERE direccion=CONCAT(N'Sede de demostración · ',distrito);
COMMIT;
GO
USE [yaesta_catalogo];
GO
SET XACT_ABORT ON;
SET ANSI_NULLS ON;
SET QUOTED_IDENTIFIER ON;
SET ANSI_PADDING ON;
SET ANSI_WARNINGS ON;
SET ARITHABORT ON;
SET CONCAT_NULL_YIELDS_NULL ON;
SET NUMERIC_ROUNDABORT OFF;
GO
IF COL_LENGTH('dbo.negocio','slug') IS NULL
    ALTER TABLE dbo.negocio ADD slug varchar(450) NULL;
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID('dbo.negocio') AND name='uq_negocio_slug')
    CREATE UNIQUE INDEX uq_negocio_slug ON dbo.negocio(slug) WHERE slug IS NOT NULL;
GO

CREATE OR ALTER FUNCTION dbo.texto_url(@texto nvarchar(300))
RETURNS varchar(450)
AS
BEGIN
    DECLARE @s nvarchar(300)=TRANSLATE(LOWER(ISNULL(@texto,'')),N'áéíóúüñ',N'aeiouun');
    DECLARE @i int=1, @c nchar(1), @r varchar(900)='';
    WHILE @i<=LEN(@s)
    BEGIN
        SET @c=SUBSTRING(@s,@i,1);
        IF @c COLLATE Latin1_General_100_BIN2 LIKE '[a-z]' SET @r+=CONVERT(char(1),@c);
        ELSE IF @c COLLATE Latin1_General_100_BIN2 LIKE '[0-9]'
        BEGIN
            IF RIGHT(@r,1) NOT IN ('','-') SET @r+='-';
            DECLARE @inicio int=@i, @valor int, @palabra varchar(40);
            WHILE @i<LEN(@s) AND SUBSTRING(@s,@i+1,1) COLLATE Latin1_General_100_BIN2 LIKE '[0-9]'
                SET @i+=1;
            -- Los números cortos del nombre comercial se escriben como se pronuncian.
            IF @i-@inicio<2 AND (@i=@inicio OR @c<>'0')
            BEGIN
                SET @valor=CONVERT(int,SUBSTRING(@s,@inicio,@i-@inicio+1));
                IF @valor<30
                    SET @palabra=CHOOSE(@valor+1,'cero','uno','dos','tres','cuatro','cinco','seis','siete','ocho','nueve',
                        'diez','once','doce','trece','catorce','quince','dieciseis','diecisiete','dieciocho','diecinueve',
                        'veinte','veintiuno','veintidos','veintitres','veinticuatro','veinticinco','veintiseis','veintisiete','veintiocho','veintinueve');
                ELSE
                    SET @palabra=CHOOSE(@valor/10-2,'treinta','cuarenta','cincuenta','sesenta','setenta','ochenta','noventa')
                        + CASE WHEN @valor%10=0 THEN '' ELSE '-y-'+CHOOSE(@valor%10,'uno','dos','tres','cuatro','cinco','seis','siete','ocho','nueve') END;
                SET @r+=@palabra+'-';
            END
            ELSE
                WHILE @inicio<=@i
                BEGIN
                    SET @r+=CHOOSE(1+CONVERT(int,SUBSTRING(@s,@inicio,1)),'cero','uno','dos','tres','cuatro','cinco','seis','siete','ocho','nueve')+'-';
                    SET @inicio+=1;
                END;
        END
        ELSE IF RIGHT(@r,1) NOT IN ('','-') SET @r+='-';
        SET @i+=1;
    END;
    SET @r=LEFT(@r,450);
    IF RIGHT(@r,1)='-' SET @r=LEFT(@r,LEN(@r)-1);
    RETURN LEFT(@r,450);
END;
GO

CREATE OR ALTER PROCEDURE dbo.asignar_url_local @id bigint
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @nombre varchar(450), @zona varchar(450), @calle varchar(450), @ruta varchar(450), @base varchar(450);
    SELECT @nombre=COALESCE(NULLIF(dbo.texto_url(nombre),''),'local'),
           @zona=NULLIF(dbo.texto_url(distrito),''), @calle=NULLIF(dbo.texto_url(direccion),'')
      FROM dbo.negocio WHERE id=@id AND slug IS NULL;
    IF @nombre IS NULL RETURN;
    SET @ruta=@nombre;
    IF EXISTS(SELECT 1 FROM dbo.negocio WITH (UPDLOCK,HOLDLOCK) WHERE slug=@ruta)
        SET @ruta=CONCAT_WS('-',@nombre,@zona);
    IF EXISTS(SELECT 1 FROM dbo.negocio WITH (UPDLOCK,HOLDLOCK) WHERE slug=@ruta)
        SET @ruta=LEFT(CONCAT_WS('-',@nombre,@zona,@calle),440);
    IF RIGHT(@ruta,1)='-' SET @ruta=LEFT(@ruta,LEN(@ruta)-1);
    SET @base=LEFT(@ruta,435);
    IF RIGHT(@base,1)='-' SET @base=LEFT(@base,LEN(@base)-1);
    DECLARE @letra int=0, @n int, @sufijo varchar(12);
    WHILE EXISTS(SELECT 1 FROM dbo.negocio WITH (UPDLOCK,HOLDLOCK) WHERE slug=@ruta)
    BEGIN
        SET @letra+=1;
        SET @n=@letra;
        SET @sufijo='';
        WHILE @n>0
        BEGIN
            SET @sufijo=CHAR(97+(@n-1)%26)+@sufijo;
            SET @n=(@n-1)/26;
        END;
        SET @ruta=@base+'-'+@sufijo;
    END;
    UPDATE dbo.negocio SET slug=@ruta WHERE id=@id AND slug IS NULL;
END;
GO

CREATE OR ALTER TRIGGER dbo.negocio_url_al_crear ON dbo.negocio AFTER INSERT AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @id bigint;
    DECLARE nuevos CURSOR LOCAL FAST_FORWARD FOR SELECT id FROM inserted WHERE slug IS NULL ORDER BY id;
    OPEN nuevos;
    FETCH NEXT FROM nuevos INTO @id;
    WHILE @@FETCH_STATUS=0
    BEGIN
        EXEC dbo.asignar_url_local @id;
        FETCH NEXT FROM nuevos INTO @id;
    END;
    CLOSE nuevos;
    DEALLOCATE nuevos;
END;
GO

BEGIN TRANSACTION;
DECLARE @id bigint;
DECLARE pendientes CURSOR LOCAL STATIC FOR SELECT id FROM dbo.negocio WHERE slug IS NULL ORDER BY publicado DESC,id;
OPEN pendientes;
FETCH NEXT FROM pendientes INTO @id;
WHILE @@FETCH_STATUS=0
BEGIN
    EXEC dbo.asignar_url_local @id;
    FETCH NEXT FROM pendientes INTO @id;
END;
CLOSE pendientes;
DEALLOCATE pendientes;
COMMIT;
GO

USE [yaesta_catalogo];
GO
IF COL_LENGTH('dbo.negocio', 'capacidad_simultanea') IS NULL
    ALTER TABLE dbo.negocio ADD capacidad_simultanea int NOT NULL
        CONSTRAINT df_negocio_capacidad DEFAULT (1) WITH VALUES;
GO
IF OBJECT_ID('dbo.ck_negocio_capacidad','C') IS NULL
    ALTER TABLE dbo.negocio ADD CONSTRAINT ck_negocio_capacidad CHECK (capacidad_simultanea >= 1);
GO
CREATE OR ALTER PROCEDURE dbo.asignar_url_local @id bigint=NULL, @nombrePrev nvarchar(100)=NULL, @zonaPrev nvarchar(60)=NULL, @callePrev nvarchar(200)=NULL
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @nombre varchar(450), @zona varchar(450), @calle varchar(450), @ruta varchar(450), @base varchar(450);
    IF @id IS NULL
        SELECT @nombre=COALESCE(NULLIF(dbo.texto_url(@nombrePrev),''),'local'),
               @zona=NULLIF(dbo.texto_url(@zonaPrev),''), @calle=NULLIF(dbo.texto_url(@callePrev),'');
    ELSE
        SELECT @nombre=COALESCE(NULLIF(dbo.texto_url(nombre),''),'local'),
           @zona=NULLIF(dbo.texto_url(distrito),''), @calle=NULLIF(dbo.texto_url(direccion),'')
      FROM dbo.negocio WHERE id=@id AND slug IS NULL;
    IF @nombre IS NULL RETURN;
    SET @ruta=@nombre;
    IF EXISTS(SELECT 1 FROM dbo.negocio WITH (UPDLOCK,HOLDLOCK) WHERE slug=@ruta)
        SET @ruta=CONCAT_WS('-',@nombre,@zona);
    IF EXISTS(SELECT 1 FROM dbo.negocio WITH (UPDLOCK,HOLDLOCK) WHERE slug=@ruta)
        SET @ruta=LEFT(CONCAT_WS('-',@nombre,@zona,@calle),440);
    IF RIGHT(@ruta,1)='-' SET @ruta=LEFT(@ruta,LEN(@ruta)-1);
    SET @base=LEFT(@ruta,435);
    IF RIGHT(@base,1)='-' SET @base=LEFT(@base,LEN(@base)-1);
    DECLARE @letra int=0, @n int, @sufijo varchar(12);
    WHILE EXISTS(SELECT 1 FROM dbo.negocio WITH (UPDLOCK,HOLDLOCK) WHERE slug=@ruta)
    BEGIN
        SET @letra+=1;
        SET @n=@letra;
        SET @sufijo='';
        WHILE @n>0
        BEGIN
            SET @sufijo=CHAR(97+(@n-1)%26)+@sufijo;
            SET @n=(@n-1)/26;
        END;
        SET @ruta=@base+'-'+@sufijo;
    END;
    IF @id IS NULL SELECT @ruta AS slug;
    ELSE UPDATE dbo.negocio SET slug=@ruta WHERE id=@id AND slug IS NULL;
END;
GO
