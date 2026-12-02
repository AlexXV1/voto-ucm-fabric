-- =============================================================================
-- 002_cuentas_estudiantes.sql — Cuentas de votantes con verificación de correo.
--
-- La tabla estudiantes representa el REGISTRO ACADÉMICO (lo mantiene la universidad):
-- RUT, nombre, carrera, correo institucional y si está habilitado para votar.
-- La CUENTA es aparte: el estudiante la crea él mismo (RUT + correo + clave) y la
-- activa demostrando que controla su correo institucional (código de 6 dígitos).
-- Una cuenta sirve para todas las elecciones; quién puede votar en cada una lo
-- sigue decidiendo el padrón (estudiantes habilitados), no la cuenta.
-- =============================================================================

-- Correo institucional registrado por la universidad para cada RUT
ALTER TABLE estudiantes ADD COLUMN IF NOT EXISTS correo VARCHAR(120);
ALTER TABLE estudiantes ADD CONSTRAINT estudiantes_correo_formato
  CHECK (correo IS NULL OR correo ~ '^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$');
CREATE UNIQUE INDEX IF NOT EXISTS estudiantes_correo_unico ON estudiantes (correo);

-- La cuenta existe solo cuando el estudiante la activa: hasta entonces no hay clave.
ALTER TABLE estudiantes ALTER COLUMN clave_hash DROP NOT NULL;
ALTER TABLE estudiantes ADD COLUMN IF NOT EXISTS cuenta_activada_en TIMESTAMPTZ;
UPDATE estudiantes SET cuenta_activada_en = creado_en WHERE clave_hash IS NOT NULL AND cuenta_activada_en IS NULL;
ALTER TABLE estudiantes ADD CONSTRAINT estudiantes_cuenta_consistente
  CHECK ((clave_hash IS NULL) = (cuenta_activada_en IS NULL));

COMMENT ON COLUMN estudiantes.correo IS 'Correo institucional según el registro académico; debe coincidir con el que declara el estudiante al crear su cuenta.';
COMMENT ON COLUMN estudiantes.cuenta_activada_en IS 'NULL mientras el estudiante no verifique su correo.';

-- Códigos de verificación enviados por correo
CREATE TABLE IF NOT EXISTS verificaciones_correo (
  id                   BIGSERIAL    PRIMARY KEY,
  estudiante_id        INTEGER      NOT NULL REFERENCES estudiantes (id) ON DELETE CASCADE,
  codigo_hash          CHAR(64)     NOT NULL,         -- SHA-256 del código: el código en claro no se guarda
  clave_pendiente_hash VARCHAR(100) NOT NULL,         -- clave elegida (bcrypt); se aplica solo al verificar el correo
  expira_en            TIMESTAMPTZ  NOT NULL,
  intentos             SMALLINT     NOT NULL DEFAULT 0,
  usado_en             TIMESTAMPTZ,
  anulado_en           TIMESTAMPTZ,                   -- al pedir un código nuevo, los anteriores se anulan
  creado_en            TIMESTAMPTZ  NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS verificaciones_correo_estudiante_idx ON verificaciones_correo (estudiante_id, creado_en DESC);
COMMENT ON TABLE verificaciones_correo IS 'Códigos de un solo uso para activar la cuenta o cambiar la clave; vencen en minutos y admiten pocos intentos.';
