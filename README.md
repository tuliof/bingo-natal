# Christmas Bingo 🎄

Multiplayer bingo for playing with family and friends: the host opens a room on a big
screen (TV/laptop), players join from their phones by scanning a QR code (or typing a
4-letter code), get their card on their own phone, and the host starts the game.

UI in **English and Portuguese**, switchable at the top of the page (defaults to the
browser language, remembered per device).

## How to play

1. The host opens the site, picks a winning pattern (any row/column/diagonal, four
   corners, full card…) and manual or automatic drawing, and creates a room.
2. The host screen shows a QR code and the room code.
3. Each player scans it, enters a name, and gets a 5×5 card (free center).
4. The host starts the game when everyone is in.
5. Balls are drawn on the host screen, called out loud if voice is enabled.
   Players tap numbers on their cards to mark them.
6. Whoever matches the pattern presses **BINGO!** — the server validates it against
   the drawn balls, announces the winner to everyone, and pauses. The host can resume
   (next winner) or start a new round with fresh cards.
7. If a phone reloads or drops, the player reconnects to the same card (token in localStorage).

## Test room

Room `XYZW` always exists: everyone who joins is one ball away from winning, and the next ball
is always that one. Open `/r/XYZW?host=1` for the host screen, or join alone and the ball is
drawn after 5 seconds.

## Run with Docker

```bash
docker compose up -d --build
```

Listens on port `3000`. To expose it on a public domain, point your reverse proxy
(Caddy/Nginx/Traefik/Cloudflare Tunnel) at `http://<host>:3000` and make sure:

- `PUBLIC_URL=https://your-domain` is set (see `docker-compose.yml`) — it is what goes into the QR code.
- The proxy does **not buffer** `text/event-stream` (SSE is how screens update in real time).
  Nginx: `proxy_buffering off;` and a long `proxy_read_timeout`. Caddy and Cloudflare Tunnel work as-is.

Without Docker, on Node 20+:

```bash
npm install
PUBLIC_URL=https://your-domain npm start
```

## Voice (optional local TTS)

By default the host browser calls the balls (`speechSynthesis`, in the selected UI language).
To use a local TTS with a better voice, configure it via environment variables — no settings screen:

| Variable | Example | Default |
|---|---|---|
| `TTS_BASE_URL` | `http://192.168.1.10:8880` | empty = off |
| `TTS_API_KEY` | `sk-...` | empty |
| `TTS_MODEL` | `tts-1` / `kokoro` | `tts-1` |
| `TTS_API_KEY_FILE` | `/run/secrets/tts_key` | empty; used instead of `TTS_API_KEY` |
| `TTS_VOICES_EN`, `TTS_VOICES_PT` | `alloy:Alloy,nova:Nova` (`id:Label`) | `alloy` |
| `TTS_CACHE_DIR` | `/cache` | empty = keep clips in memory only |
| `TTS_FORMAT` | `mp3`, `wav`, `opus` | `mp3` |
| `TTS_SPEED` | `0.95` | `1` |

The server calls `POST {TTS_BASE_URL}/v1/audio/speech` in the OpenAI API format
(LiteLLM, Kokoro-FastAPI, openedai-speech, LocalAI and similar speak it).
The API key stays on the server and never reaches any browser. Browsers can only request
`GET /api/tts/{en|pt}/{1-75}?voice=id`, never free text.

The calls live in `calls.js`: one joke per ball plus cheers that fit any ball, always ending
with the plain "Letter G, number fifty-two". The server picks one at random; when drawing
every 3 or 4 seconds most balls get only letter and number. A joke longer than the drawing
interval delays the next ball instead of being cut. Each voice needs 225 clips,
generated once in the background and cached, so a slow TTS server is fine. A voice shows up
in the host's list once its jokes are recorded. `/healthz` shows progress in `ttsClips`.
If TTS is unconfigured, down, or errors, the host screen automatically falls back
to the browser voice — the game never goes silent because of it.

## Architecture notes

- One Node process, one dependency (`qrcode`). Room state lives in memory:
  restarting the container ends open rooms (fine for a game night; stale rooms expire after 12h).
- Real time via Server-Sent Events + POSTs. No WebSocket, no database.
- The host holds a `hostToken` (kept in their browser); each player has their own token.
  Anyone with the room code can join — built for temporary public use, no sensitive data.
- `GET /healthz` for healthchecks.

- `public/victory.mp3` is synthesized for this project (a fanfare plus the traditional "Jingle Bells").
- The display font is [Lilita One](https://fonts.google.com/specimen/Lilita+One) (SIL OFL, `public/lilita-one-LICENSE.txt`).

## Tests

```bash
npm test
```

Boots the server on a random port and simulates a host plus two players: create room,
join, start, draw until someone matches the pattern, reject a false bingo,
accept a real one, and start a new round.

---

## Em português

Bingo multiplayer pra jogar em família: o host abre a sala numa tela grande, os jogadores
entram pelo celular escaneando o QR code (ou digitando o código de 4 letras), recebem a
cartela no próprio celular e o host começa o jogo. Interface em inglês e
português, com seletor no topo da página. Pra rodar: `docker compose up -d --build`,
porta 3000, com `PUBLIC_URL` apontando pro domínio público (é o que vai no QR code).
Voz local opcional via variáveis `TTS_*`, sempre com fallback pra voz do navegador.
