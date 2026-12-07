<p align="center"><img src="assets/willkacoin-logo-256.png" alt="Logo de WillkaCoin" width="200"></p>

<h1 align="center">WillkaCoin (WKA)</h1>

<p align="center"><b>El oro digital de los Andes.</b> Blockchain propia · Prueba de trabajo SHA-256 · 21.000.000 WKA · Cero dependencias</p>

<p align="center">
  <a href="https://willkacoin.com"><img alt="Web" src="https://img.shields.io/badge/web-willkacoin.com-E9B23B?style=for-the-badge"></a>
  <a href="https://willkacoin.com/wallet"><img alt="Wallet" src="https://img.shields.io/badge/wallet-abrir-1E1609?style=for-the-badge"></a>
  <a href="https://node.willkacoin.com"><img alt="Explorador" src="https://img.shields.io/badge/red-en%20vivo-2ea44f?style=for-the-badge"></a>
  <a href="https://t.me/willkacoin_oficial"><img alt="Telegram" src="https://img.shields.io/badge/Telegram-willkacoin__oficial-26A5E4?style=for-the-badge"></a>
  <a href="https://x.com/WayraWillkaCoin"><img alt="X" src="https://img.shields.io/badge/X-@WayraWillkaCoin-000000?style=for-the-badge"></a>
</p>
<p align="center">
  <img alt="Licencia MIT" src="https://img.shields.io/badge/licencia-MIT-blue">
  <img alt="Node 20+" src="https://img.shields.io/badge/node-%E2%89%A520-339933">
  <img alt="Pruebas" src="https://img.shields.io/badge/pruebas-52%20pasan-brightgreen">
  <img alt="Dependencias" src="https://img.shields.io/badge/dependencias-0-success">
</p>

> ⛏️ **Empieza a minar en 3 pasos**
> 1. Instala [Node.js](https://nodejs.org) 20 o superior y descarga este repositorio (botón **Code → Download ZIP**).
> 2. Crea tu wallet: `node willka.js wallet crear mi-wallet`
> 3. Mina en la red pública: `node willka.js nodo --peers https://node.willkacoin.com --minar mi-wallet`
>
> La dificultad sube con cada minero que se une: quien llega primero, mina más fácil.

**Willka** significa "sagrado" en quechua. WillkaCoin es una criptomoneda con **su propia blockchain**, escrita desde cero en Node.js, sin dependencias externas.

| Parámetro | Valor |
|---|---|
| Símbolo | `WKA` |
| Suministro máximo | 21.000.000 WKA (nunca habrá más) |
| Decimales | 8 (1 WKA = 100.000.000 unidades) |
| Era de lanzamiento | Bloques 1–11.000 (~30 h): 100 WKA por bloque = 1.100.000 WKA |
| Bloques 11.001–11.043 | 1 WKA por bloque (reglas originales) |
| Era Andina (desde el bloque 11.044) | 5 WKA por bloque, se reduce a la mitad cada 1.990.000 bloques (≈ 3,8 años) |
| Preminado | Ninguno: el génesis no contiene monedas |
| Consenso | Prueba de trabajo SHA-256 con objetivo de 256 bits |
| Tiempo objetivo por bloque | 60 s desde la Era Andina (10 s en la era de lanzamiento; Bitcoin: 10 min) |
| Ajuste de dificultad | En **cada bloque** con LWMA sobre los últimos 60 (Bitcoin: cada 2.016) |
| Finalidad | Un pago es final tras 100 bloques (~1 h 40 min); nadie puede reescribir más historia |
| Redes | `main`, `test` y `regtest`, cada una con su génesis y anti-replay por CHAIN_ID |
| Notas en pagos | Hasta 80 caracteres, firmadas |
| Firmas | ECDSA secp256k1 (la misma curva que Bitcoin) |
| Wallets | Cifradas con contraseña (scrypt + AES-256-GCM) |
| Direcciones | `WKA` + 40 hex + 8 hex de checksum (detecta errores al copiar) |
| Comisión mínima | 0.00001 WKA (antispam) |

Todos los parámetros están en [src/config.js](src/config.js).

## Requisitos

Node.js 20 o superior. No hay que instalar nada más (`npm install` no es necesario).

## Uso rápido

```powershell
node willka.js wallet crear yo
```
```powershell
node willka.js minar yo --bloques 3
```
```powershell
node willka.js wallet crear amigo
```
```powershell
node willka.js enviar yo amigo 12.5
```
```powershell
node willka.js minar yo
```
```powershell
node willka.js wallet lista
```

### WillkaWallet (celular y navegador)

La wallet web está en **https://willkacoin.com/wallet**: envía y recibe con código QR, sin instalar nada. Para usar en ella una wallet de la computadora (o al revés):

```powershell
node willka.js wallet exportar yo
```
```powershell
node willka.js wallet importar yo-celular CLAVE_DE_64_CARACTERES
```

### Tocapus Génesis (coleccionables de edición limitada)

Solo existirán 1.111: #0 para quien minó el bloque 1, #1–#110 para los mineros de la era de lanzamiento y 1.000 Guardianes reclamables desde el bloque 11.001 (uno por dirección, máx. 3 por bloque, quema de 1 a 4 WKA por tramos). El arte de cada Guardián se revela 10 bloques después de reclamarlo, con el hash de ese bloque futuro.

```powershell
node willka.js tocapu lista yo
```
```powershell
node willka.js tocapu reclamar yo --nodo https://node.willkacoin.com
```
```powershell
node willka.js tocapu enviar yo 0 WKA_DESTINO --nodo https://node.willkacoin.com
```

Más comandos: `node willka.js ayuda` (`saldo`, `tx <id>`, `cadena`, `bloque <n>`, `pendientes`, `validar`, `info`).

Pagar con nota y ver cuándo queda final:

```powershell
node willka.js enviar yo amigo 5 --nota "Factura 123"
```
```powershell
node willka.js tx ID_DE_LA_TRANSACCION
```

Para pruebas instantáneas sin tocar la red real, agrega `--red regtest` a cualquier comando.

## Red de nodos y explorador

```powershell
node willka.js nodo --puerto 3001
```

Abre **http://127.0.0.1:3001/** en el navegador para ver el explorador, con bloques, saldos y transacciones.

Un nodo que mina sin parar, usando todos los núcleos, y se conecta a la red pública:

```powershell
node willka.js nodo --peers https://node.willkacoin.com --minar yo
```

Un segundo nodo que se sincroniza con el primero:

```powershell
node willka.js nodo --puerto 3002 --peers http://127.0.0.1:3001
```

Para usar la CLI contra un nodo, añade `--nodo`:

```powershell
node willka.js minar yo --nodo http://127.0.0.1:3001
```

Para lanzar un nodo público con dominio y HTTPS, sigue [DESPLIEGUE.md](DESPLIEGUE.md).

Exchanges, pools y agregadores de precios: guía de integración en [EXCHANGES.md](EXCHANGES.md) (depósitos, retiros y endpoints de suministro).

### API HTTP

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/` | Explorador web |
| GET | `/info` | Estado de la red |
| GET | `/chain` | Cadena completa |
| GET | `/blocks/latest` | Últimos 20 bloques |
| GET | `/block/:n` | Un bloque |
| GET | `/tx/:id` | Transacción con confirmaciones y si ya es final |
| GET | `/address/:dir` | Saldo e historial de una dirección |
| GET | `/address/:dir/txs?desde=N` | Movimientos de una dirección desde el bloque N, en orden (para exchanges) |
| GET | `/supply` | Suministro circulante, total y máximo (también `/supply/circulating`, `/supply/total` y `/supply/max` en texto plano) |
| GET | `/headers?desde=N` | Encabezados de bloque (para wallets ligeras) |
| GET | `/proof/:id` | Prueba Merkle de que una transacción está en un bloque |
| GET | `/balance/:dir` | Saldo y siguiente nonce |
| GET | `/tocapus` | Colección de Tocapus Génesis |
| GET | `/tocapu/:n` | Una pieza: dueño, origen y semilla del arte |
| GET | `/mempool` | Transacciones pendientes |
| GET | `/validate` | Revalida la cadena |
| POST | `/transactions` | Enviar una transacción firmada |
| POST | `/mine` | `{ "miner": "WKA..." }` (requiere token en nodos públicos) |
| POST | `/blocks` | Un peer anuncia un bloque nuevo |
| POST | `/peers` | `{ "url": "https://..." }` conecta otro nodo |

## Seguridad incluida

- **Firmas** verificadas en cada transacción. La clave pública debe corresponder a la dirección.
- **Nonce por cuenta**: impide repetir una transacción (replay) y el doble gasto.
- **Saldo** comprobado contando también las transacciones pendientes.
- **El minero no puede pagarse de más** ni superar el suministro máximo.
- **Dificultad LWMA en cada bloque**: la red se adapta en minutos si cambia la potencia de minado.
- **Finalidad a 100 bloques**: un ataque del 51 % no puede deshacer pagos ya asentados.
- **Anti-replay entre redes**: cada firma incluye el CHAIN_ID; una transacción de testnet no vale en mainnet.
- **Pruebas Merkle** por API para verificar pagos sin descargar la cadena.
- **Tiempo mediano** de los últimos 11 bloques: un minero no puede adelantar ni atrasar el reloj para manipular la dificultad.
- **Cadena con más trabajo acumulado gana**, como en Bitcoin.
- **Antispam**: comisión mínima y límite de transacciones pendientes.
- **Los mineros priorizan las comisiones más altas**, respetando el orden de cada remitente.
- **Al arrancar se revalida toda la cadena** desde el génesis: un archivo manipulado se rechaza.
- **Wallets cifradas** con contraseña. Las claves privadas nunca salen de tu PC.
- **Nodo público protegido**: minar por API requiere token, hay límite de peticiones por IP y de peers.
- **Minado en paralelo** en todos los núcleos, sin bloquear el nodo.

Para correr las pruebas: `npm test`.

## ⚠️ Importante

- `wallets/*.json` contiene tus claves privadas **cifradas**. Haz copia de seguridad del archivo y recuerda la contraseña: sin ella no se pueden recuperar. Las wallets están excluidas de git.
- Antes de manejar dinero real hacen falta una auditoría de seguridad independiente, el registro de la marca en INDECOPI y asesoría legal.

## Estructura

```
willka.js            CLI
src/config.js        Parámetros de la moneda
src/crypto.js        SHA-256, claves, firmas, direcciones
src/pow.js           Prueba de trabajo y dificultad LWMA
src/miner.js         Minado en paralelo (worker_threads)
src/transaction.js   Transacciones
src/block.js         Bloques y raíz de Merkle
src/blockchain.js    Consenso, saldos, mempool y minería
src/wallet.js        Wallets cifradas
src/node.js          Nodo de red y API HTTP
src/explorer.html    Explorador web
deploy/              systemd, Caddy (HTTPS) y variables de entorno
site/                Página web willkacoin.com (Vercel)
site/wallet/         WillkaWallet: wallet web con QR (noble-secp256k1 y qrcode-generator, MIT)
test/                Pruebas
```
