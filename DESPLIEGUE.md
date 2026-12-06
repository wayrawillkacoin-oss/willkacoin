# Lanzar un nodo público de WillkaCoin

Resultado final:
- `https://willkacoin.com` → página principal (Vercel, carpeta `site/`)
- `https://node.willkacoin.com` → nodo público + explorador (tu VPS, con HTTPS)

> Tus wallets **nunca** van al servidor. El nodo solo guarda la cadena pública. Las transacciones se firman siempre en tu PC.

## 0. Lo que necesitas

- Un **VPS con Ubuntu 24.04** (DigitalOcean, Vultr, Hetzner o Contabo; 1 GB de RAM basta, desde unos 5 USD al mes). Anota su **IP pública**.
- El dominio **willkacoin.com** (ya comprado en Vercel).

## 1. Apuntar el dominio al VPS (DNS)

En Vercel: **Domains → willkacoin.com → DNS Records → Add**. Solo hace falta un registro (la raíz `@` la maneja Vercel para la web):

| Tipo | Nombre | Valor |
|---|---|---|
| `A` | `node` | IP de tu VPS |

El cambio tarda de minutos a un par de horas. Para comprobarlo:

```powershell
Resolve-DnsName node.willkacoin.com
```

## 2. Preparar el servidor (como root, por SSH)

```bash
apt update && apt upgrade -y
curl -fsSL https://deb.nodesource.com/setup_24.x | bash -
apt install -y nodejs ufw caddy
useradd --system --home /opt/willkacoin --shell /usr/sbin/nologin willkacoin
mkdir -p /opt/willkacoin /var/lib/willkacoin
chown willkacoin:willkacoin /var/lib/willkacoin
```

## 3. Subir el código

Desde tu PC (PowerShell, dentro de la carpeta del proyecto). **No subas la carpeta `wallets`.**

```powershell
scp -r willka.js package.json src assets deploy site root@TU_IP:/opt/willkacoin/
```

## 4. Configurar y arrancar el nodo

```bash
cp /opt/willkacoin/deploy/willkacoin.env.example /etc/willkacoin.env
nano /etc/willkacoin.env
```

Deja estos valores (el nodo escucha solo dentro del servidor; Caddy lo publica con HTTPS):

```
WKA_HOST=127.0.0.1
WKA_PORT=3001
WKA_URL=https://node.willkacoin.com
# Opcional: el servidor mina sin parar y las recompensas van a esta dirección
# WKA_AUTOMINE=WKA...
WKA_DATA_DIR=/var/lib/willkacoin
```

```bash
chmod 600 /etc/willkacoin.env
cp /opt/willkacoin/deploy/willkacoin.service /etc/systemd/system/
systemctl daemon-reload
systemctl enable --now willkacoin
journalctl -u willkacoin -f        # ver los logs (Ctrl+C para salir)
```

## 5. HTTPS automático con Caddy

```bash
cp /opt/willkacoin/deploy/Caddyfile /etc/caddy/Caddyfile
systemctl reload caddy
```

Caddy obtiene y renueva solo el certificado de Let's Encrypt.

## 6. Firewall

```bash
ufw allow OpenSSH
ufw allow 80/tcp
ufw allow 443/tcp
ufw enable
```

Abre **https://node.willkacoin.com** y verás el explorador. La página de willkacoin.com mostrará la red en vivo automáticamente. 🎉

## 7. Usar la red desde tu PC

```powershell
node willka.js info --nodo https://node.willkacoin.com
```
```powershell
node willka.js enviar yo DIRECCION_WKA 1 --nodo https://node.willkacoin.com
```

Para minar contra el servidor, genera una clave con `openssl rand -hex 32`, ponla en `WKA_MINE_TOKEN` en `/etc/willkacoin.env`, reinicia con `systemctl restart willkacoin`, y en tu PC:

```powershell
$env:WKA_MINE_TOKEN = "la-misma-clave"
```
```powershell
node willka.js minar yo --nodo https://node.willkacoin.com
```

## Lanzamiento oficial de la red principal

La **era de lanzamiento** son los bloques 1 a 11.000: cada uno paga 100 WKA (1.100.000 WKA en total). La dificultad se ajusta para producir un bloque cada ~10 s, así que dura unas **30 horas de minado continuo**. Quien mine durante ese tiempo se reparte esos bloques según su potencia.

### Opción recomendada: minar primero en tu PC, sin VPS

Mientras no exista un nodo público, **nadie más puede conectarse a la red**. Si minas la era de lanzamiento en tu PC, aseguras los 11.000 bloques (1.100.000 WKA, el Tocapu #0 y las 110 piezas de Oro) y no pagas servidor esas horas.

1. Crea y respalda la wallet minera (pasos 1 a 4 del apartado A).
2. Arranca el nodo con minado, **sin `--peers`**:
   ```powershell
   node willka.js nodo --minar minera
   ```
3. Mira el avance en `http://127.0.0.1:3001` y espera a que la altura pase de **11.000** (~30 horas). Si cierras la ventana, no se pierde nada: al volver a ejecutar el comando, sigue desde donde quedó.
4. Cuando tengas el VPS (pasos 1 a 6 de esta guía), detén el nodo de tu PC con Ctrl+C y sube tu cadena:
   ```powershell
   scp data/main/node-3001.blocks.jsonl root@TU_IP:/var/lib/willkacoin/node-3001.blocks.jsonl
   ```
   ```bash
   chown willkacoin:willkacoin /var/lib/willkacoin/node-3001.blocks.jsonl
   systemctl restart willkacoin
   curl -s https://node.willkacoin.com/info    # debe mostrar tu altura
   ```
   El servidor revalida cada bloque desde el génesis antes de aceptarlo.
5. Continúa con el apartado E (abrir la red al público).

### A. Antes de empezar (en tu PC)

1. Crea una **wallet exclusiva para minar**, distinta de la que muestres en público:
   ```powershell
   node willka.js wallet crear minera
   ```
2. Respáldala en dos lugares (USB y una nube cifrada) y anota la contraseña aparte:
   ```powershell
   Copy-Item wallets\minera.json $HOME\Documents\willka-minera-respaldo.json
   ```
3. Copia su dirección (empieza con `WKA`):
   ```powershell
   node willka.js wallet ver minera
   ```
4. Configura Windows para que **no se suspenda** durante las 30 horas: Configuración → Sistema → Energía → "Suspender: Nunca".

### B. El servidor mina hacia tu dirección

En el VPS, edita `/etc/willkacoin.env` y agrega **solo la dirección** (nunca la clave privada: tus llaves no salen de tu PC):

```
WKA_AUTOMINE=WKA...tu_direccion_minera...
```

```bash
systemctl restart willkacoin
journalctl -u willkacoin -f      # verás "Bloque #1 minado", "#2"…
```

### C. Tu PC se suma y mina en paralelo

```powershell
node willka.js nodo --peers https://node.willkacoin.com --minar minera
```

Deja esa ventana abierta. Tu PC y el servidor se sincronizan y minan juntos, usando todos los núcleos.

### D. Seguimiento

- Explorador: `https://node.willkacoin.com` (altura y últimos bloques).
- Tu saldo: `node willka.js saldo minera --nodo https://node.willkacoin.com`.
- Cuando la altura pase de **11.000**, la era de lanzamiento terminó. Desde el bloque 11.044 rige la Era Andina: un bloque por minuto y 5 WKA por bloque.

### E. Abrir la red al público

Desde el bloque **11.001** cualquiera puede reclamar su **Tocapu Guardián** en `willkacoin.com/wallet` (quema 1 WKA; hay 1.000). Anúncialo: es el gancho del lanzamiento.


1. Comparte `willkacoin.com`: cualquiera puede crear su wallet y minar con
   `node willka.js nodo --peers https://node.willkacoin.com --minar <su-wallet>`.
2. Deja el servidor minando (opcional): protege la red mientras crece la comunidad.
3. Después de minar, **puedes quitar `WKA_AUTOMINE`** del servidor y reiniciarlo para que solo valide y sirva el explorador.

## 8. Más nodos

Cada persona que quiera sumar un nodo hace los pasos 2–6 en su propio servidor y añade en su `/etc/willkacoin.env`:

```
WKA_PEERS=https://node.willkacoin.com
```

Cuantos más nodos independientes, más difícil es manipular la red.

## Mantenimiento

- **Copias de seguridad** diarias de `/var/lib/willkacoin`.
- **Actualizar el código**: vuelve a subir los archivos y ejecuta `systemctl restart willkacoin`.
- Los datos de la red principal se guardan en `/var/lib/willkacoin/node-3001.blocks.jsonl`.

## Antes de manejar dinero real

- **Auditoría de seguridad** del código por un tercero.
- **Registro de marca** en INDECOPI (clases 9, 36 y 42).
- **Asesoría legal** sobre la regulación de criptoactivos en Perú (SBS y UIF).
