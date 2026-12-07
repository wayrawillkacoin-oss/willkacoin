# WillkaCoin (WKA): integration guide for exchanges and pools

This guide covers what an exchange, pool or price aggregator needs to list WillkaCoin.

## Key facts

| | |
|---|---|
| Name / ticker | WillkaCoin / `WKA` |
| Type | Own Layer-1 blockchain (not a token) |
| Consensus | Proof of Work, SHA-256, per-block LWMA difficulty |
| Block time | 60 s |
| Block reward | 5 WKA, halving every 1,990,000 blocks (≈ 3.8 years) |
| Max supply | 21,000,000 WKA (hard cap enforced by consensus) |
| Decimals | 8 (1 WKA = 100,000,000 units) |
| Premine / ICO | None. The genesis block holds no coins. A public launch era (blocks 1–11,000) paid 100 WKA per block |
| Model | Account-based with per-account nonce (not UTXO) |
| Signatures | ECDSA secp256k1 |
| Address | `WKA` + 40 hex chars + 8 hex checksum (51 chars total), e.g. `WKA3e4e086788d659cc2444b130ee71b86d43d7e915a87aa234` |
| Memo | Optional signed note of up to 80 characters per transaction (usable as a deposit tag) |
| Minimum fee | 0.00001 WKA |
| Finality | Blocks deeper than 100 can never be reorganized (≈ 1 h 40 min) |
| Chain ID | `willka-main-1` (signatures are bound to it; no replay across networks) |
| Source code | https://github.com/wayrawillkacoin-oss/willkacoin (MIT, Node.js ≥ 20, zero dependencies) |
| Explorer | https://node.willkacoin.com |

## Running your own node

Never rely on a third-party node for deposits. Run your own:

```bash
git clone https://github.com/wayrawillkacoin-oss/willkacoin && cd willkacoin
WKA_HOST=127.0.0.1 WKA_PORT=3001 WKA_PEERS=https://node.willkacoin.com node willka.js nodo
```

The node revalidates the whole chain from genesis at startup and syncs from its peers. [DESPLIEGUE.md](DESPLIEGUE.md) has a production setup with systemd and HTTPS.

## Deposits

**Recommended model:** one deposit address per user (`node willka.js wallet crear <name>`). Alternatively, use one shared address plus the memo field as a deposit tag.

Scan incoming transactions per address, in ascending block order:

```
GET /address/<WKA address>/txs?desde=<block>
```

The response contains `transactions[]`, each with `block`, `blockHash`, `confirmations`, `final`, `direction` (`in` or `out`), `amount` (in units), `fee`, `memo` and `id`. It also returns `next`, the block to continue from (`null` once you have reached the tip). Each request scans up to 2,000 blocks.

Credit only entries with `direction: "in"` and `type: "transfer"`. Other types (`coinbase`, `claim`, `nft`) are mining rewards and collectible operations.

**Credit a deposit only when `final` is `true` (100 confirmations).** Before that point, a deeper chain with more work could still replace it.

You can also check a single transaction with `GET /tx/<id>`, which returns `confirmations` and `final`. `GET /proof/<id>` returns a Merkle inclusion proof.

## Withdrawals

Withdrawals are signed locally; private keys never leave your machine:

```bash
WKA_PASSWORD=*** node willka.js enviar <hot-wallet> <destination WKA address> <amount> --fee 0.0001 --nota "withdrawal 123" --nodo http://127.0.0.1:3001
```

The command prints the transaction id. Track it with `GET /tx/<id>`.

Because the chain uses account nonces, send withdrawals from one hot wallet **one at a time** or through a single queue. The node accounts for pending transactions, so consecutive sends from one process are safe.

You can also build transactions yourself and `POST /transactions` the signed JSON. `test/wallet-web.test.mjs` shows the exact signing format used by the web wallet.

## Supply endpoints (CoinGecko, CoinMarketCap, CoinPaprika)

Plain-text numbers in WKA:

- Circulating: https://willkacoin.com/api/supply/circulating
- Total: https://willkacoin.com/api/supply/total
- Max: https://willkacoin.com/api/supply/max
- JSON with all of them: https://willkacoin.com/api/supply

Coins burned to claim Tocapu collectibles are removed from circulation, so circulating = total.

## Other useful endpoints

| Route | Description |
|---|---|
| `GET /info` | Height, difficulty, reward, supply, network, chain ID |
| `GET /block/<n>` | Block with confirmations and finality |
| `GET /blocks/latest` | Last 20 blocks |
| `GET /balance/<address>` | Balance, available balance and next nonce |
| `GET /mempool` | Pending transactions |

## Contact

- X: https://x.com/WayraWillkaCoin
- Telegram: https://t.me/willkacoin_oficial
- GitHub issues: https://github.com/wayrawillkacoin-oss/willkacoin/issues

The project does not pay for listings arranged by intermediaries. Official contact happens only through the channels above.
