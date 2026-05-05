# D&D 5e Virtual Tabletop (VTT)

> Self-hosted real-time VTT for D&D 5e — no cloud, no subscription, runs entirely on your LAN.

A self-hosted, real-time Virtual Tabletop for D&D 5e built with Node.js, Express, and Socket.io. No cloud dependencies, no database — everything stored as flat files.

---

## Features

### Authentication & Accounts
- Register / login with bcrypt-hashed passwords
- Change display name and password in Settings
- Per-user accent color and background style preferences

### Multi-Campaign System
- Create unlimited campaigns; each has its own VTT room, state, and data
- Invite players via shareable link: `/join/<campaign-id>`
- Campaign lobby: list, join by code, or create; DM can archive
- Persistent per-campaign VTT state (tokens, fog, map, combat, roll log) survives server restarts

### Battle Map & Grid
- Upload any image as a battle map; adjustable grid size (20–200 px)
- Fog of War: DM toggles cells; persistent per-campaign
- Distance measure: Shift+drag on canvas shows feet (5 ft/cell)
- Map Library: DM saves multiple maps and switches between them instantly
- Map Ping: DM places an animated ripple ping visible to all players

### Tokens
- Add tokens with label, HP, AC, and size (Medium 1×1 / Large 2×2 / Huge 3×3)
- Optional token image upload
- Drag to move; DM right-click context menu for all actions
- HP bar rendered beneath token (green → yellow → red)
- Condition indicators rendered above HP bar with color-coded abbreviations
- Token visibility toggle (DM can hide tokens from players)
- Token linked to character: HP/MaxHP synced on "Apply to VTT"

### Conditions
- Full 15 D&D 5e conditions with canvas indicators
- DM sets via right-click context menu on token
- Players set their own via the character sheet Combat tab
- Conditions auto-emitted to table as `token_status` events

### Area of Effect (AoE) Overlays
- Shapes: Circle, Square, Cone, Line
- DM draws by clicking a shape button then dragging on canvas
- Live preview; broadcast to all players on release; clearable

### Dice Roller
- Quick buttons for d4/d6/d8/d10/d12/d20/d100
- Free-expression input: `2d6+3`, `1d20+5`, etc.
- Optional roll label; roll log shared across all players

### DM Request Roll
- DM broadcasts a roll request with type and description
- Players see a toast; dice input pre-fills with the requested expression

### Chat
- In-session chat panel with persistent log
- Whisper: select a specific player to send a private message

### Combat Tracker
- Initiative order with HP tracking
- DM starts/ends combat; advances turns; adjusts HP

### D&D 5e Character Sheet
- Full sheet: Core, Abilities, Combat, Attacks, Spells, Equipment, Features, Journal
- Auto-derived stats: proficiency bonus, initiative, passive perception, saves, skills
- Spell slot tracking (used/total pips per level)
- Equipment with weight tracking
- **Short Rest**: spend hit dice, recover HP
- **Long Rest**: restore HP, half hit dice, all spell slots
- **Conditions**: checkbox grid with live token_status emit
- **Portrait**: upload image, shown in sheet and usable as token
- **Click-to-roll**: click any ability block, saving throw, or skill row to roll to the table

### DM Notes
- Persistent textarea; auto-saves 1.5 s after typing

### Campaign Export
- DM exports full campaign as JSON: metadata, VTT state, notes, map library

---

## Architecture

```
vtt/
├── server/
│   ├── index.js               Express bootstrap; session; /join/:id redirect
│   ├── gameState.js           In-memory per-campaign VTT state factory
│   ├── campaignStateManager.js  gameState map; debounced disk persistence
│   ├── campaignStore.js       File-based storage (campaigns, state, notes, maps)
│   ├── socket.js              Socket.io event handlers (all VTT events)
│   └── routes/
│       ├── auth.js            /api/auth/*
│       ├── characters.js      /api/characters/*
│       ├── campaigns.js       /api/campaigns/* (CRUD, notes, maps, export)
│       └── upload.js          /api/upload/map  /api/upload/token
├── public/
│   ├── index.html             Single-page app shell
│   ├── css/style.css
│   └── js/
│       ├── app.js             Main frontend; socket wiring; all UI handlers
│       ├── canvas.js          HTML5 canvas renderer (tokens, fog, AoE, ping, measure)
│       ├── charbuilder.js     Full D&D 5e character sheet
│       ├── combat.js          Combat tracker UI
│       ├── campaigns.js       Campaign lobby UI
│       ├── dice.js            Dice expression parser / roller
│       └── settings.js        Settings modal
└── data/
    ├── users.json
    ├── characters/<userId>/<name>.json
    ├── settings/<userId>.json
    ├── campaigns/<uuid>.json
    ├── campaigns/<uuid>.state.json   ← persistent VTT state
    ├── campaigns/<uuid>.notes.txt    ← DM notes
    ├── campaigns/<uuid>.maps.json    ← map library
    ├── maps/                  Uploaded map images
    └── tokens/                Uploaded token images
```

---

## Socket Events

### Client → Server
| Event | Payload | Auth |
|---|---|---|
| `join` | `{ name, wantsDM, campaignId }` | session |
| `token_add` | `{ label, hp, maxHp, ac, size, imageUrl }` | DM |
| `token_move` | `{ tokenId, x, y }` | any |
| `token_remove` | `{ tokenId }` | DM |
| `token_resize` | `{ tokenId, size }` | DM |
| `token_status` | `{ conditions[] }` | any (own token) |
| `token_visibility` | `{ tokenId, visible }` | DM |
| `token_hp_sync` | `{ hp, maxHp }` | player |
| `fog_toggle` | `{ col, row }` | DM |
| `fog_clear` | — | DM |
| `map_set` | `{ url }` | DM |
| `map_ping` | `{ col, row, label }` | DM |
| `aoe_show` | `{ shape, x, y, radius, color }` | DM |
| `aoe_clear` | — | DM |
| `dice_roll` | `{ expression, label? }` | any |
| `request_roll` | `{ rollType, description }` | DM |
| `chat_message` | `{ text, toSocketId? }` | any |
| `combat_start` | `{ entries[] }` | DM |
| `combat_end` | — | DM |
| `combat_next_turn` | — | DM |
| `hp_change` | `{ tokenId, delta }` | DM |
| `initiative_set` | `{ tokenId, initiative }` | DM |

### Server → Client
| Event | Payload |
|---|---|
| `state_init` | Full VTT state snapshot |
| `players_update` | `Player[]` (includes socketId) |
| `token_update` | `{ action, token? }` (add/remove/hp/status) |
| `fog_update` | `{ type, cells?, col?, row? }` |
| `map_update` | `{ url }` |
| `dice_result` | Roll entry |
| `roll_request` | `{ rollType, description, ts }` |
| `chat_message` | `{ from, text, ts, whisper? }` |
| `map_ping` | `{ col, row, label, ts }` |
| `aoe_show` | AoE object |
| `aoe_clear` | — |
| `combat_update` | Combat state |

---

## REST API

| Method | Path | Auth | Description |
|---|---|---|---|
| POST | `/api/auth/register` | — | Register account |
| POST | `/api/auth/login` | — | Login |
| POST | `/api/auth/logout` | session | Logout |
| GET | `/api/auth/me` | session | Current user info |
| PUT | `/api/auth/profile` | session | Update display name |
| PUT | `/api/auth/password` | session | Change password |
| GET | `/api/characters` | session | List characters |
| GET | `/api/characters/:name` | session | Get character |
| PUT | `/api/characters/:name` | session | Save character |
| DELETE | `/api/characters/:name` | session | Delete character |
| GET | `/api/campaigns` | session | List campaigns |
| POST | `/api/campaigns` | session | Create campaign |
| GET | `/api/campaigns/:id` | member | Campaign details |
| POST | `/api/campaigns/:id/join` | session | Join by code |
| GET | `/api/campaigns/:id/notes` | DM | Get DM notes |
| PUT | `/api/campaigns/:id/notes` | DM | Save DM notes |
| GET | `/api/campaigns/:id/maps` | member | Map library |
| POST | `/api/campaigns/:id/maps` | DM | Add map |
| DELETE | `/api/campaigns/:id/maps` | DM | Remove map |
| GET | `/api/campaigns/:id/export` | DM | Full export JSON |
| POST | `/api/upload/map` | session | Upload map image |
| POST | `/api/upload/token` | session | Upload token image |
| GET | `/join/:id` | — | Redirect to `/?join=<id>` |

---

## Running the Server

### Option A — Docker (recommended for Unraid / NAS)

See [Running on Unraid](#running-on-unraid) below for step-by-step Unraid instructions.

**Quick start with Docker Compose:**

```bash
# 1. Clone or copy the vtt/ folder to your server
# 2. Edit SESSION_SECRET in docker-compose.yml (see environment section)
docker compose up -d
```

The app is then available at `http://<server-ip>:3000`.

All persistent data (`data/` and `logs/`) is mounted from the host directory so it survives container updates.

---

### Option B — Node.js directly

#### 1. Install dependencies

```bash
cd vtt
npm install
```

#### 2. Configure environment

Edit `.env`:

```
PORT=3000
SESSION_SECRET=<long random hex string>
# Generate one: node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
```

#### 3. Start the server

```bash
npm start
```

You should see:

```
D&D VTT listening on http://0.0.0.0:3000
Open on this machine: http://localhost:3000
```

#### 4. PM2 (optional — auto-restart on crash/reboot)

```bash
npm install -g pm2
pm2 start ecosystem.config.js
pm2 save
pm2 startup   # follow the printed command to enable on boot
```

```bash
pm2 restart dnd-vtt   # apply updates
```

---

## Running on Unraid

Unraid can run this as a Docker container using the built-in Docker manager.

### Step 1 — Build the image (on a machine with Docker)

If you have Docker installed on your desktop or another machine:

```bash
cd vtt
docker build -t dnd-vtt:latest .
docker save dnd-vtt:latest | gzip > dnd-vtt.tar.gz
```

Copy `dnd-vtt.tar.gz` to your Unraid server, then import it in Unraid's terminal:

```bash
docker load < /path/to/dnd-vtt.tar.gz
```

Alternatively, build directly in Unraid's terminal if Docker is available there.

---

### Step 2 — Create the data directory on your array

In Unraid's terminal (or via the File Manager plugin):

```bash
mkdir -p /mnt/user/appdata/dnd-vtt/data/campaigns
mkdir -p /mnt/user/appdata/dnd-vtt/data/characters
mkdir -p /mnt/user/appdata/dnd-vtt/data/maps
mkdir -p /mnt/user/appdata/dnd-vtt/data/tokens
mkdir -p /mnt/user/appdata/dnd-vtt/data/sessions
mkdir -p /mnt/user/appdata/dnd-vtt/data/settings
mkdir -p /mnt/user/appdata/dnd-vtt/logs
```

If you have existing data (users, campaigns, etc.) copy your `data/` folder here:

```bash
cp -r /path/to/existing/data/* /mnt/user/appdata/dnd-vtt/data/
```

---

### Step 3 — Add the container in Unraid's Docker UI

1. Go to **Docker** tab → **Add Container**.
2. Fill in:

| Field | Value |
|---|---|
| **Name** | `dnd-vtt` |
| **Repository** | `dnd-vtt:latest` |
| **Network type** | `bridge` |
| **Console shell** | `sh` |

3. Add a **Port Mapping**:

| Container Port | Host Port | Protocol |
|---|---|---|
| `3000` | `3000` | `TCP` |

Change the host port if 3000 is already in use (e.g. use `8080`).

4. Add **Path Mappings** (click "+ Add another Path"):

| Name | Container Path | Host Path | Access Mode |
|---|---|---|---|
| Data | `/app/data` | `/mnt/user/appdata/dnd-vtt/data` | Read/Write |
| Logs | `/app/logs` | `/mnt/user/appdata/dnd-vtt/logs` | Read/Write |

5. Add **Environment Variables** (click "+ Add another Variable"):

| Key | Value |
|---|---|
| `NODE_ENV` | `production` |
| `PORT` | `3000` |
| `SESSION_SECRET` | *(generate one — see below)* |

**Generate a SESSION_SECRET** in Unraid's terminal:
```bash
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
```
Paste the output as the `SESSION_SECRET` value.

6. Click **Apply**.

---

### Step 4 — Verify it's running

In Unraid's Docker tab the container should show **green**. Click the container icon → **Logs** to see:

```
D&D VTT listening on http://0.0.0.0:3000
```

Open a browser on any device on your network:

```
http://<unraid-ip>:3000
```

---

### Updating the container

1. Rebuild the image with the new code (repeat Step 1).
2. In Unraid's Docker tab, click the container → **Stop**.
3. Click **Force Update** (or stop and remove, then re-add — your data is safe in the volume).
4. Start the container again.

Your `data/` folder is on the host — it is never touched during updates.

---

### Docker Compose alternative (for Unraid or any Docker host)

Edit `docker-compose.yml` and set a real `SESSION_SECRET`, then:

```bash
cd /mnt/user/appdata/dnd-vtt
docker compose up -d          # start
docker compose pull && docker compose up -d   # update
docker compose logs -f        # tail logs
```

---

## Usage Guide

### 1. Create an Account

On first load you'll see a **Sign In / Register** screen.

- **Register** with a username (3–32 chars, letters/numbers/`_`/`-`) and a password.
- **Sign In** on return visits.
- Each user account stores its own characters — no one else can see or edit them.

### 2. Settings

Click the **⚙** button in the topbar (visible after signing in and joining a session) to open Settings.

**Profile tab:**
- Set a **display name** shown in the player list (defaults to your username).
- **Change password** — requires current password; min 6 characters.

**Appearance tab:**
- **Accent color** — 6 preset swatches (Gold, Crimson, Sapphire, Emerald, Amethyst, Silver) or a custom color picker. Previews live.
- **Background style** — Dark Navy (default), Midnight, Slate, or Forest.
- **Font size** — slider from 12–20px. Previews live.

All appearance changes preview immediately. Click **Save Appearance** to persist across sessions.

### 3. Join the Session

After signing in, enter your **display name** (pre-filled from Settings if set, otherwise your username) and optionally check **"I am the Dungeon Master"**.

- Only one DM is allowed per session. Once claimed the option locks.
- Players join automatically.

### 4. Character Sheet

Click **"Open Full Sheet"** in the sidebar (or **"Character"** in the topbar) to open the full D&D 5e character builder.

The sheet has **8 tabs**:

| Tab | Contents |
|-----|----------|
| **Core** | Name, class, subclass, race, background, alignment, XP, level, inspiration, proficiency bonus (auto), passive perception/investigation (auto), proficiencies & languages |
| **Abilities** | Six ability scores with live modifier display; saving throws (proficiency checkbox + auto total); skill list (none / proficient / expertise + auto total) |
| **Combat** | AC, initiative (auto from DEX), speed; max/current/temp HP; hit dice; death save checkboxes |
| **Attacks** | Attack table — name, attack bonus, damage/type, range, notes; add/remove rows |
| **Spells** | Spellcasting class/ability/DC (auto)/attack bonus (auto); spell slot grid (levels 1–9); spell list with prepared, level, school, cast time, range, concentration, ritual |
| **Equipment** | Currency (CP/SP/EP/GP/PP); equipment table with equipped checkbox, qty, weight (auto-totalled), value, notes |
| **Features** | Feature/trait blocks with name, source, and description; add/remove |
| **Journal** | Personality traits, ideals, bonds, flaws; appearance; allies & organizations; backstory; notes |

**Derived stats update live** as you type — modifiers, saving throw totals, skill totals, passive senses, initiative, hit dice total, spell save DC, and spell attack bonus are all calculated automatically.

Characters are saved per-account as JSON files. Use the **Save** button or press **"Apply to VTT"** to push the character to the canvas as a token.

### 5. Virtual Tabletop

- **DM uploads a battle map** via the sidebar → appears as the canvas background for all players.
- **Grid size** is adjustable in the DM Controls sidebar (default: 50px per cell).
- **Tokens** are placed on the grid. Applying a character adds a token automatically. The DM can add extra tokens (monsters, NPCs) via **"+ Add Token"**.
- **Drag tokens** to move them. DM can move any token; players can only move their own.
- **Right-click a token** (DM only) to remove it or toggle its visibility. Hidden tokens show a dashed outline to the DM and are invisible to players.

### 6. Fog of War

- Click **"🌫 Edit Fog"** in DM Controls to enter fog edit mode.
- **Left-click and drag** over grid cells to fill fog (hide from players).
- **Right-click and drag** to erase fog (reveal to players).
- A dashed gold/red preview rectangle shows while dragging.
- **"Clear All Fog"** removes all fog at once.
- Fogged cells appear **black** to players and semi-transparent to the DM.
- Click **"🌫 Edit Fog"** again to exit edit mode — fog cannot be changed while the button is inactive.

### 7. Dice Roller

- Click any quick-roll button (d4–d100) for a single die.
- Type an expression like `2d6+3` and click **Roll** (or press Enter).
- All results are broadcast to every connected user in the **Roll Log**.

### 8. Combat Tracker

1. **DM clicks "Start Combat"** — all tokens are added to the tracker with initiative 0.
2. DM sets each combatant's **initiative** inline.
3. **"Next Turn"** advances the order.
4. DM can **deal damage or heal** any combatant — HP bars update live for everyone.
5. **"End Combat"** clears the tracker.

---

## File Structure

```
vtt/
├── server/
│   ├── index.js             # Express + Socket.io bootstrap; session config
│   ├── gameState.js         # In-memory VTT state (tokens, fog, combat)
│   ├── auth.js              # User account logic (register, login, bcrypt, updatePassword)
│   ├── characters.js        # Per-user JSON character persistence
│   ├── pdfParser.js         # PDF character sheet parser (legacy)
│   └── routes/
│       ├── auth.js          # POST /api/auth/register|login|logout, GET /api/auth/me
│       ├── characters.js    # GET|POST|DELETE /api/characters (auth-protected)
│       ├── settings.js      # GET|PUT /api/settings (ui, profile, password)
│       └── upload.js        # Map + token image upload endpoints
├── public/
│   ├── index.html           # Single-page app (auth + settings + character builder + VTT)
│   ├── css/style.css        # All styles
│   └── js/
│       ├── app.js           # Auth flow, session join, VTT event wiring
│       ├── settings.js      # Settings modal controller (UI themes, profile, password)
│       ├── charbuilder.js   # Full D&D 5e character sheet controller
│       ├── canvas.js        # VTT canvas renderer
│       ├── dice.js          # Dice roller UI
│       └── combat.js        # Combat tracker UI
├── data/
│   ├── users.json           # User accounts (usernames + bcrypt hashes)
│   ├── characters/          # Per-user character files: {userId}/{name}.json
│   ├── settings/            # Per-user settings files: {userId}.json
│   ├── maps/                # Uploaded battle maps
│   ├── pdfs/                # Uploaded character PDFs
│   └── tokens/              # Uploaded token images
├── ecosystem.config.js      # PM2 config
├── .env                     # PORT and SESSION_SECRET
└── package.json
```

---

## API Reference

All character routes require an active session (cookie set by login/register).

| Method | Path | Description |
|--------|------|-------------|
| `POST` | `/api/auth/register` | Create account `{ username, password }` |
| `POST` | `/api/auth/login` | Sign in `{ username, password }` |
| `POST` | `/api/auth/logout` | Destroy session |
| `GET` | `/api/auth/me` | Returns current user or 401 |
| `GET` | `/api/characters` | List all characters for current user (summary) |
| `GET` | `/api/characters/:name` | Full character JSON |
| `POST` | `/api/characters` | Save/overwrite a character (up to 512 KB) |
| `DELETE` | `/api/characters/:name` | Delete a character |
| `GET` | `/api/settings` | Returns current user's settings |
| `PUT` | `/api/settings/ui` | Save appearance `{ accentColor, bgStyle, fontSize }` |
| `PUT` | `/api/settings/profile` | Save display name `{ displayName }` |
| `PUT` | `/api/settings/password` | Change password `{ currentPassword, newPassword }` |

---

## Notes

- **Game state (tokens, fog, combat) resets on server restart** — it is held in memory. Character sheets and user accounts are persisted to disk.
- **Session store is in-memory** (MemoryStore). For multi-process or production deployments, swap in a persistent store such as `connect-redis`. Fine for single-process LAN use.
- **Designed for trusted LAN play.** Do not expose to the internet without adding HTTPS and a proper session store.
- **PDF parsing** (legacy tab, if re-enabled) supports the official WotC fillable character sheet (AcroForm fields) with a text-extraction fallback. Scanned PDFs will not parse correctly.
