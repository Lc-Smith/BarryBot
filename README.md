# Barry Bot

General Discord bot by LcSmith: dice, moderation, Animal Simulator maths, confessions, and the same
server-management tools as the SmithCraft and Cascadian Cloud bots. Barry is in several servers, so every
server-management feature is configured **per server** with `/settings` and is off until you set it up.

Node 18.17+, discord.js v14, CommonJS. All data (settings, warnings, tickets, giveaways…) lives in
`data/db.json` (gitignored, atomic writes). No database to install; MongoDB was dropped in v2 (its Atlas cluster was gone).

## Features

| Area | Commands | Notes |
|---|---|---|
| General | `/help` `/ping` `/serverinfo` `/userinfo` `/request` | `/help` lists only commands you can use |
| Dice | `/roll` `/dmroll` `/abilityroll` | `2d6+3`, `d20`, `2d6+1d4-1`; max 100 dice, 1000 sides |
| Animal Sim | `/ascalc` `/ascoins` `/asdamage` `/ashealth` `/ashits` `/aslevel` | |
| Confessions | `/confess` `/setconfessions` | anonymous posts to a per-server channel |
| Moderation | `/ban` `/kick` `/mute` `/unmute` `/warn` `/warnings list\|remove\|clear` | role-hierarchy checks, DMs the member, logged to the log channel |
| Settings | `/settings show\|channel\|role\|todo-emoji` | per-server channels and roles |
| Welcome | `/welcome set\|reset\|show\|test` | embed + ping for new members; `{user}` `{username}` `{server}` `{count}` |
| Role panels | `/reactroles new\|edit\|manage\|list\|remove` | reactions or dropdown; `manage` = hidden live editor |
| Tickets | `/tickets panel\|close\|add\|remove\|list` | private threads, Claim/Close buttons, transcript to log + DM |
| Giveaways | `/giveaway start\|end\|reroll\|cancel\|list` | button entry, optional required role |
| Requests | `/requests panel\|open`, `/request` | button → form → review channel with Approve/Deny/Complete, DMs the member. Forms in `requests.config.js` |
| Posts | `/post new\|edit` | post text exactly as written from a modal, a file, or `messages/` templates; `---split---` forces a new message |
| To-do board | (any message in the to-do channel) | becomes a task card with ❌ / 🔨 / ✅ reactions; done tasks move to a "✅ Completed" thread |

## `/settings`

| Setting | What it does |
|---|---|
| channel `Log` | moderation, tickets, giveaways, role panels, new requests |
| channel `Welcome messages` | turns welcomes on for this server |
| channel `To-do board` | turns the to-do board on |
| channel `Ticket transcripts` | where closed-ticket transcripts go (default: log) |
| channel `Requests review` | where request submissions land (required for requests) |
| role `Admin roles` | can use every admin command (Manage Server holders and `OWNER_ID` always can) |
| role `Staff roles` | added to tickets, can claim/close tickets and review requests |
| role `Never on a role panel` | extra roles blocked from `/reactroles` (managed roles and roles with mod perms always are) |
| role `Giveaway ping` / `New request ping` | optional pings |

## Setup

1. **Developer Portal** → Bot: enable **Server Members** (welcome messages) and **Message Content** (to-do board)
   if you want those features. Barry detects them at start-up and simply skips those two features when they're off.
2. Invite permissions: View Channels, Send Messages, Send Messages in Threads, Create Private Threads, Manage Threads,
   Embed Links, Attach Files, Read Message History, Add Reactions, Manage Messages, Manage Roles, Kick/Ban/Moderate Members.
   Barry's role must be **above** any role it hands out or moderates.
3. `npm install`, copy `example.env` → `.env` and fill it in.
4. `npm run deploy` (registers slash commands; global unless `GUILD_ID` is set) → `npm start`.
5. In each server: `/settings show`, then set the channels/roles you want.

## Hosting

Runs on the Pterodactyl "Barry Bot" server (start command `node index.js`). Upload changed files with Umbra FTP
(never upload `node_modules/`, `.env` or `data/` over the live copies), run `npm install` there if
`package.json` changed, then restart from the panel. Run `npm run deploy` after adding or changing commands.
