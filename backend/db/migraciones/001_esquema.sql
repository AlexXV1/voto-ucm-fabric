-- =============================================================================
-- 001_esquema.sql — Modelo relacional off-chain de la aplicación de votación.
--
-- Qué se guarda aquí y NO en el ledger:
--   * estudiantes : padrón bruto con datos personales (RUT, nombre, clave)
--   * usuarios    : operadores de la aplicación (comité, observador)
--   * elecciones  : metadatos descriptivos (texto, propuestas); en la cadena va su hash SHA-256
--   * operaciones / operacion_eventos : registro de cada transacción enviada a Fabric y sus etapas
--
-- Regla de privacidad: las operaciones de voto NO guardan quién votó (usuario_id
-- queda NULL y no se registra el RUT), para no asociar persona con txId.
-- =============================================================================

CREATE TABLE IF NOT EXISTS estudiantes (
  id          SERIAL PRIMARY KEY,
  rut         VARCHAR(10)  NOT NULL UNIQUE,
  nombre      VARCHAR(120) NOT NULL,
  carrera     VARCHAR(120) NOT NULL,
  clave_hash  VARCHAR(100) NOT NULL,                -- bcrypt (autenticación institucional simulada)
  habilitado  BOOLEAN      NOT NULL DEFAULT TRUE,   -- alumno regular con derecho a voto
  creado_en   TIMESTAMPTZ  NOT NULL DEFAULT now(),
  CONSTRAINT estudiantes_rut_formato CHECK (rut ~ '^[0-9]{7,8}-[0-9K]$')
);
COMMENT ON TABLE estudiantes IS 'Padrón bruto (off-chain). Datos personales: nunca se envían al ledger.';

CREATE TABLE IF NOT EXISTS usuarios (
  id               SERIAL PRIMARY KEY,
  usuario          VARCHAR(40)  NOT NULL UNIQUE,
  nombre           VARCHAR(120) NOT NULL,
  clave_hash       VARCHAR(100) NOT NULL,
  rol_app          VARCHAR(20)  NOT NULL,
  identidad_fabric VARCHAR(60)  NOT NULL,           -- identidad X.509 con la que el backend firma por este usuario
  activo           BOOLEAN      NOT NULL DEFAULT TRUE,
  creado_en        TIMESTAMPTZ  NOT NULL DEFAULT now(),
  CONSTRAINT usuarios_rol_app CHECK (rol_app IN ('comite', 'observador'))
);
COMMENT ON COLUMN usuarios.identidad_fabric IS 'Etiqueta de la identidad Fabric (p. ej. operador-comite, observador1). La autorización la decide el chaincode.';

CREATE TABLE IF NOT EXISTS elecciones (
  id                VARCHAR(40)  PRIMARY KEY,
  titulo            VARCHAR(120) NOT NULL,
  descripcion       TEXT         NOT NULL DEFAULT '',
  fecha_inicio      TIMESTAMPTZ  NOT NULL,
  fecha_termino     TIMESTAMPTZ  NOT NULL,
  metadatos         JSONB        NOT NULL,          -- título, descripción y candidatos con propuestas
  metadatos_hash    CHAR(64)     NOT NULL,          -- SHA-256 del JSON canónico; el mismo valor queda on-chain
  tx_creacion       CHAR(64)     NOT NULL,
  bloque_creacion   BIGINT       NOT NULL,
  padron_registrado INTEGER      NOT NULL DEFAULT 0,
  creada_por        INTEGER      REFERENCES usuarios (id),
  creado_en         TIMESTAMPTZ  NOT NULL DEFAULT now(),
  CONSTRAINT elecciones_fechas CHECK (fecha_termino > fecha_inicio),
  CONSTRAINT elecciones_hash_hex CHECK (metadatos_hash ~ '^[0-9a-f]{64}$')
);
COMMENT ON TABLE elecciones IS 'Metadatos off-chain de elecciones confirmadas en el ledger (reemplaza IPFS del Avance 2).';

CREATE TABLE IF NOT EXISTS operaciones (
  id                UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
  tipo              VARCHAR(30)  NOT NULL,
  funcion_chaincode VARCHAR(40)  NOT NULL,
  canal             VARCHAR(60)  NOT NULL,
  chaincode         VARCHAR(60)  NOT NULL,
  eleccion_id       VARCHAR(40),                    -- sin FK: también se registran intentos sobre elecciones inexistentes
  usuario_id        INTEGER      REFERENCES usuarios (id),   -- NULL en votos (secreto del sufragio)
  identidad_fabric  VARCHAR(60)  NOT NULL,          -- quién firmó la propuesta
  msp_id            VARCHAR(40)  NOT NULL,
  solicitud         JSONB        NOT NULL DEFAULT '{}'::jsonb,  -- argumentos relevantes, sin datos personales
  estado            VARCHAR(30)  NOT NULL,
  tx_id             CHAR(64)     UNIQUE,
  bloque            BIGINT,
  codigo_validacion VARCHAR(40),                    -- VALID, MVCC_READ_CONFLICT, ENDORSEMENT_POLICY_FAILURE…
  endosantes        TEXT[],                         -- MSP de los peers que firmaron el endoso
  resultado         JSONB,
  codigo_error      VARCHAR(40),
  mensaje_error     TEXT,
  duracion_ms       INTEGER,
  creado_en         TIMESTAMPTZ  NOT NULL DEFAULT now(),
  actualizado_en    TIMESTAMPTZ  NOT NULL DEFAULT now(),
  CONSTRAINT operaciones_tipo CHECK (tipo IN ('CREAR_ELECCION', 'REGISTRAR_PADRON', 'EMITIR_VOTO')),
  CONSTRAINT operaciones_estado CHECK (estado IN (
    'RECIBIDA',              -- registrada por la app antes de enviarse
    'PROPUESTA_CREADA',      -- propuesta firmada, txId asignado
    'ENDOSADA',              -- los peers ejecutaron el chaincode y firmaron
    'ENVIADA_ORDENAMIENTO',  -- entregada al servicio Raft
    'CONFIRMADA',            -- commit VALID en el ledger
    'RECHAZADA_ENDOSO',      -- el chaincode la rechazó al simular (regla de negocio o permisos)
    'INVALIDADA_EN_COMMIT',  -- entró a un bloque pero los peers la marcaron inválida
    'ERROR_COMUNICACION',    -- sin respuesta de la red
    'RECHAZADA_APLICACION'   -- rechazada por el backend antes de llegar a Fabric
  )),
  CONSTRAINT operaciones_confirmada_con_bloque CHECK (estado <> 'CONFIRMADA' OR (tx_id IS NOT NULL AND bloque IS NOT NULL))
);
COMMENT ON TABLE operaciones IS 'Registro off-chain de cada transacción que la aplicación envía a Fabric.';

CREATE INDEX IF NOT EXISTS operaciones_creado_idx   ON operaciones (creado_en DESC);
CREATE INDEX IF NOT EXISTS operaciones_estado_idx   ON operaciones (estado);
CREATE INDEX IF NOT EXISTS operaciones_eleccion_idx ON operaciones (eleccion_id);

CREATE TABLE IF NOT EXISTS operacion_eventos (
  id           BIGSERIAL   PRIMARY KEY,
  operacion_id UUID        NOT NULL REFERENCES operaciones (id) ON DELETE CASCADE,
  etapa        VARCHAR(30) NOT NULL,
  detalle      TEXT,
  ocurrido_en  TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX IF NOT EXISTS operacion_eventos_op_idx ON operacion_eventos (operacion_id, id);
COMMENT ON TABLE operacion_eventos IS 'Línea de tiempo de cada operación: una fila por etapa del flujo execute → order → validate.';

-- Control de migraciones aplicadas
CREATE TABLE IF NOT EXISTS migraciones (
  nombre      VARCHAR(120) PRIMARY KEY,
  aplicada_en TIMESTAMPTZ  NOT NULL DEFAULT now()
);
