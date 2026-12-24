# Game Night Bot

A Discord bot for running a community server's game nights: suggesting games, voting on them and
scheduling events.

## Commands

| Command | Description |
| --- | --- |
| `/help [command]` | Lists commands, or explains one. |
| `/register <profile>` | Links your Steam account, so the bot knows which games you own. Takes a profile URL, custom URL name or SteamID64. |
| `/recommend <game>` | Posts a Steam game with thumbs up and down buttons. Pick from the suggestions, or paste a store URL. |
| `/games` | Lists the games that passed the vote, marking the ones you own. |
| `/vote` | Starts a 24-hour poll on which game to play next. |
| `/event <game> <time> <players> [hours]` | Schedules a game night and announces it. Needs Create Events. |
| `/remove <game>` | Removes a game and its votes. Admins only. |
| `/settings [...]` | Shows or changes the server's settings. Admins only. |

Replies are only visible to whoever ran the command, except for recommended games, polls and
announcements. `/register` doesn't prove that someone owns the account they link. Running it again
replaces the link.

### Voting on games

A game makes the list with at least 75% thumbs up from at least 4 votes, unless `/settings` says
otherwise. Once it's on the list it stays, whatever happens to its votes or the settings, until an
admin uses `/remove`. Loosening the settings adds any games that now pass.

Everyone gets one vote per game. Clicking the other button switches it, and clicking the same one
again takes it back. Posts show the totals, not who voted.

A game can only be recommended once, even while it's still being voted on. An admin can `/remove` it so
it can be recommended again.

Ownership in `/games` needs a linked account whose *Game details* are public.

### Game nights

`/vote` polls the games on the list. A Discord poll holds 10, so a longer list gets 10 picked at random.

For the start time, type `@time` in Discord on desktop and pick one, or paste a timestamp such as
`<t:1798403400>`. Everyone sees it in their own time zone.

`/event` takes any recommended game. It creates a Discord event and announces it with an **RSVP**
button and the roster of who's going, up to the player limit. The host is on it from the start. Clicking RSVP again takes you off. It's
separate from Discord's own *Interested* button, which bots can't press for anyone. To move or cancel an event, edit it in Discord, and the announcement follows.

The bot messages everyone who RSVP'd 15 minutes before the start, unless `/settings` says
otherwise. Anyone who blocks direct messages
from the server won't get it.

When the event starts, a voice channel opens with the same player limit. It's deleted once the event
has ended and everyone has left. If the bot was offline at the start, it opens the channel when it's
back, unless the event is already over.

### Settings

Admins set these per server with `/settings`, which changes only the options that are filled in.

| Option | Default | |
| --- | --- | --- |
| `reminders` | on | Whether to message everyone who RSVP'd before an event. |
| `reminder-minutes` | 15 | How long before the event. |
| `recommendation-channel` | where `/recommend` was run | Where recommended games are posted. |
| `event-channel` | where `/event` was run | Where events are announced. |
| `approval` | 75 | The percentage of thumbs up a game needs to make the list. |
| `min-votes` | 4 | How many votes it needs. |

To let others use `/settings` or `/remove`, change the command's permissions in *Server Settings →
Integrations*.

## Setup

Needs Node 24 or later.

1. Create an application at <https://discord.com/developers/applications>, then copy its token from
   *Bot → Reset Token*. No privileged intents are needed.
2. Invite it, using the *Application ID* from *General Information*:
   ```
   https://discord.com/oauth2/authorize?client_id=YOUR_APPLICATION_ID&permissions=17592187112464&scope=bot%20applications.commands
   ```
   This asks for View Channels, Send Messages, Embed Links, Manage Channels, Connect and Create Events,
   which `/event` needs.
3. Get a Steam Web API key from <https://steamcommunity.com/dev/apikey>.
4. Copy `.env.example` to `.env` and fill in `DISCORD_TOKEN` and `STEAM_API_KEY`. Set `GUILD_ID` too
   while developing, so commands register to that one server.
5. Run it:
   ```sh
   npm install
   npm run dev                  # restarts on changes
   npm run build && npm start   # production
   ```

Commands register themselves on startup.

## Database

SQLite, through Node's built-in `node:sqlite`, in the file at `DATABASE_PATH` (default
`data/gamenight.db`). It's created on first run. To change the tables, add an entry to the end of
`MIGRATIONS` in [src/db.ts](src/db.ts); it runs on the next start.

The file has to outlive a deploy. On Railway, attach a volume, set `DATABASE_PATH` to a file inside
it, and set `RAILWAY_RUN_UID=0`, as volumes there are only writable by root. Run one instance only, with its restart policy set to *Always*.

## Adding a command

1. Create `src/commands/yourCommand.ts` returning a `Command` (see [src/types.ts](src/types.ts)).
2. Add it to the list in [src/commands/registry.ts](src/commands/registry.ts). `/help` picks it up from there.
3. If it has buttons, add a `ButtonHandler` to the list there too. Keep what the button needs in its
   custom ID, so it still works after a restart.

## Checks

```sh
npm run typecheck
npm run lint
npm test
```

The tests use an in-memory database and a stubbed Steam, so they need no keys. CI runs all three, and
builds the Docker image.

## Layout

```
src/
  index.ts          Entry point and shutdown
  bot.ts            Discord client setup and command registration
  interactions.ts   Sends each interaction to its command, behind the rate limits
  config.ts         Environment variables
  db.ts             Opens the database and migrates it
  steamAccounts.ts  Who has linked which Steam account
  games.ts          The games recommended in each server, and their votes
  serverSettings.ts What admins have set in each server
  votes.ts          The post for a recommended game, and its vote buttons
  events.ts         The scheduled game nights, and who has RSVP'd
  eventPosts.ts     An event's announcement, and its RSVP button
  eventRunner.ts    Sends reminders, and opens and deletes voice channels as events start and end
  rateLimit.ts      Sliding-window limits per person and per server
  commands/         One file per command, plus registry.ts
  embeds/           One file per concept, with shared builders in general.ts
  utils/            Helpers, including Steam's API in steam.ts and its store in steamStore.ts
tests/
```
