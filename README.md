# Voto UCM — Votación estudiantil sobre Hyperledger Fabric

Proyecto del ramo Blockchain (INF-528, UCM). Integrantes: Angelo Gazzo y Alex Vilches.

Sistema de votación estudiantil cuyos votos quedan en un ledger que **ninguna organización controla
sola**. El Comité Electoral, la Universidad y los Observadores operan cada uno su propio peer; cada
transacción necesita el endoso de **2 de las 3 organizaciones**, se ordena con **Raft** (3 orderers) y se
valida en todos los peers. Una aplicación web (React + Express) registra cada operación y su resultado
en PostgreSQL.

```
Navegador (React+TS) ──HTTP──▶ Backend Express ──gRPC+TLS (Fabric Gateway)──▶ peer0.comite
                                     │                                          │ endoso 2 de 3
                                     ▼                                          ▼
                               PostgreSQL                         Raft: orderer1/2/3 → bloque
                     (padrón, metadatos, operaciones)             validación en 4 peers
```

| Componente | Tecnología | Carpeta |
|---|---|---|
| Red blockchain | Hyperledger Fabric 2.5.16, Fabric CA 1.5.22, Raft ×3 | `network/` |
| Smart contract | Chaincode JavaScript (`fabric-contract-api` 2.5.8) | `chaincode/votacion/` |
| Backend | Node.js 22 + Express 5 + `@hyperledger/fabric-gateway` | `backend/` |
| Base de datos | PostgreSQL 16 (contenedor) | `backend/db/` |
| Frontend | React 19 + TypeScript + Vite | `frontend/` |

---

## Requisitos

- **Docker** con Compose v2: Docker Desktop en Windows/macOS (backend WSL2 en Windows) o Docker Engine en Linux.
- **Node.js 22** o superior, con npm.
- **Git** y una terminal **bash**: Git Bash en Windows; la terminal normal en Linux/macOS.

No hace falta instalar los binarios de Fabric: `peer`, `configtxgen`, `osnadmin` y `fabric-ca-client` se
ejecutan dentro de las imágenes oficiales. La primera vez se descargan unos 2,3 GB de imágenes.

Puertos que deben estar libres:

| Servicio | Puertos |
|---|---|
| Fabric CA (4) | 7054, 8054, 9054, 10054 |
| Orderers (3) | 7050/7053, 8050/8053, 9050/9053 |
| Peers (4) | 7051, 8051, 9051, 10051 |
| PostgreSQL | 5434 |
| Mailpit (correo local) | 1025, 8025 |
| Backend / Frontend | 4000 / 5173 |

## Puesta en marcha desde cero

Todos los comandos se ejecutan en bash (Git Bash en Windows) desde la raíz del repositorio, salvo que el
paso indique otra carpeta. Docker debe estar corriendo antes de empezar.

### 1. Clonar el repositorio

```bash
git clone https://github.com/AlexXV1/voto-ucm-fabric.git
cd voto-ucm-fabric
```

### 2. Crear los archivos de configuración

```bash
cp network/.env.example network/.env
cp backend/.env.example backend/.env
```

Edite ambos archivos y cambie los valores `cambiar-...`:

| Archivo | Variable | Qué es |
|---|---|---|
| `network/.env` | `CA_ADMIN_PASSWORD` | Clave del administrador de cada Fabric CA |
| `backend/.env` | `PGPASSWORD` | Clave de PostgreSQL |
| `backend/.env` | `JWT_SECRETO` | Firma de las sesiones (mínimo 32 caracteres) |
| `backend/.env` | `CLAVE_CREDENCIALES` | Clave HMAC de la credencial anónima del votante (mínimo 32 caracteres) |
| `backend/.env` | `CLAVE_OPERADOR_COMITE` | Clave del usuario `comite` |
| `backend/.env` | `CLAVE_OPERADOR_OBSERVADOR` | Clave del usuario `observador` |
| `backend/.env` | `CLAVE_ESTUDIANTES` | Clave de los estudiantes de prueba que ya tienen cuenta |

Para generar un valor aleatorio de 64 caracteres:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

Los `.env` no se suben al repositorio (están en `.gitignore`).

### 3. Levantar la red Fabric

```bash
./network/red.sh up
```

Hace, en orden: inicia las 4 Fabric CA → registra y enrola las identidades (admins, peers, orderers y
usuarios) → levanta los 3 orderers Raft, los 4 peers y el contenedor `cli` → crea el canal
`canal-electoral` y une a los peers. Los certificados quedan en `network/organizations/`.

Para revisar el resultado:

```bash
./network/red.sh estado
```

### 4. Desplegar el chaincode

```bash
./network/red.sh chaincode
```

Ejecuta el ciclo de vida completo del chaincode `votacion`: empaquetar → instalar en el peer0 de cada
organización → aprobar por las 3 organizaciones → confirmar (commit) en el canal con la política de
endoso `OutOf(2, ComiteMSP, UniversidadMSP, ObservadoresMSP)`. No hace falta `npm install` en
`chaincode/`: los peers construyen el chaincode en sus propios contenedores.

### 5. Base de datos y correo local

```bash
cd backend
npm install
docker compose up -d      # PostgreSQL (puerto 5434) y Mailpit (http://localhost:8025)
npm run db:migrar         # crea las tablas
npm run db:semilla        # operadores y registro académico de prueba (datos ficticios)
```

### 6. Iniciar el backend

En la misma terminal (carpeta `backend/`):

```bash
npm start                 # http://localhost:4000/api
```

En otra terminal, compruebe que conecta con la base de datos y con la red:

```bash
curl http://localhost:4000/api/salud
# {"estado":"ok","baseDatos":{"ok":true},"fabric":{"ok":true,...}}
```

### 7. Iniciar el frontend

En otra terminal, desde la raíz del repositorio:

```bash
cd frontend
npm install
npm run dev               # http://localhost:5173
```

### 8. Ingresar a la aplicación

Abra http://localhost:5173. Las claves son las que definió en `backend/.env`.

| Perfil | Dónde | Usuario | Clave |
|---|---|---|---|
| Comité Electoral (crea elecciones y padrón) | `/comite` | `comite` | `CLAVE_OPERADOR_COMITE` |
| Observador (no puede crear elecciones; sirve para probar un acceso denegado) | `/comite` | `observador` | `CLAVE_OPERADOR_OBSERVADOR` |
| Estudiante con cuenta | `/` | RUT, p. ej. `20111222-2` | `CLAVE_ESTUDIANTES` |
| Estudiante no habilitado | `/` | `18999000-6` | `CLAVE_ESTUDIANTES` |
| Estudiante sin cuenta | `/cuenta` | `21111222-0` | La crea al registrarse |

Otros RUT con cuenta: `20222333-8`, `20333444-3`, `20444555-9`, `20555666-4`, `20666777-K`,
`20777888-5`, `20888999-0`, `19123456-1`, `19234567-7`, `19345678-2`, `19456789-8`.
Sin cuenta: `21222333-6`, `21333444-1`.

Para crear una cuenta (`/cuenta`) se usa el correo de prueba del estudiante
(`martina.soto.demo@alumnos.ucm.cl` para `21111222-0`); el código de verificación llega a Mailpit
(http://localhost:8025), no sale del equipo.

Recorrido básico: como `comite`, crear una elección y registrar el padrón → como estudiante, votar cuando
la elección esté abierta → ver la operación en **Transacciones** y el bloque en **Red**.

## Comprobar que todo funciona

Con la red, la base de datos y el backend arriba:

```bash
node scripts/demo-e2e.mjs            # 13 pasos de punta a punta (votos, rechazos, permisos)
node scripts/prueba-cuentas.mjs      # creación de cuenta con verificación por correo
./scripts/consultar-bd.sh            # estado de la base de datos externa
./network/red.sh prueba-raft         # detiene al líder Raft y verifica que la red sigue operando
```

Pruebas unitarias (no necesitan la red):

```bash
(cd chaincode/votacion && npm install && npm test)
(cd backend && npm test)
```

Los scripts guardan sus salidas en `evidencias/` (ignorada por Git).

## Detener, reanudar y empezar de cero

**Reanudar después de reiniciar Docker o el equipo.** PostgreSQL y Mailpit vuelven solos; los nodos de la
red hay que iniciarlos:

```bash
docker start ca.comite.example.com ca.universidad.example.com ca.observadores.example.com ca.orderer.example.com \
  orderer1.example.com orderer2.example.com orderer3.example.com \
  peer0.comite.example.com peer1.comite.example.com peer0.universidad.example.com peer0.observadores.example.com cli
```

Luego `npm start` en `backend/` y `npm run dev` en `frontend/`.

**Borrar todo y empezar de cero:**

```bash
./network/red.sh down                       # contenedores, volúmenes, certificados y ledger de la red
(cd backend && docker compose down -v)      # PostgreSQL y Mailpit, con sus datos
```

Luego se repite desde el paso 3. Conviene borrar siempre las dos cosas juntas: si solo se borra la red,
la base de datos queda con elecciones que ya no existen en el ledger.

## Problemas comunes

| Síntoma | Solución |
|---|---|
| `Ya existe material criptográfico` al ejecutar `red.sh up` | La red ya se creó antes: `./network/red.sh down` y volver a `up`. |
| `Configuración inválida en backend/.env` | Falta una variable o un secreto tiene menos de 32 caracteres; el mensaje indica cuál. |
| El backend no conecta a PostgreSQL tras cambiar `PGPASSWORD` | La clave se fija la primera vez que se crea el volumen: `docker compose down -v` en `backend/` y repetir el paso 5. |
| `port is already allocated` | Otro programa usa uno de los puertos de la tabla de requisitos; deténgalo o cambie el puerto del lado del host. |
| `/api/salud` responde `fabric: { ok: false }` | La red o el chaincode no están arriba: `./network/red.sh estado`. |
