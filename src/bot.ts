import { Client, Events, GatewayIntentBits } from 'discord.js';

import { createRegistry } from './commands/registry.js';
import type { Config } from './config.js';
import { openDatabase } from './db.js';
import { EventRunner } from './eventRunner.js';
import { Events as GameEvents } from './events.js';
import { Games } from './games.js';
import { createInteractionRouter } from './interactions.js';
import { SettingsStore } from './serverSettings.js';
import { SteamAccounts } from './steamAccounts.js';
import { logger } from './utils/logging.js';
import { SteamClient } from './utils/steam.js';
import { SteamStore } from './utils/steamStore.js';

const EXIT_FAILURE = 1;

export interface Bot {
  /** Logs in. Resolves once Discord accepts the token. */
  start(): Promise<void>;
  /** Logs out and closes the database. */
  stop(): Promise<void>;
}

/** Opens the database and wires up the client and commands, without connecting to Discord. */
export function createBot(config: Config): Bot {
  const db = openDatabase(config.databasePath);
  const games = new Games(db);
  const events = new GameEvents(db);
  const settings = new SettingsStore(db);
  const registry = createRegistry({
    steam: new SteamClient(config.steamApiKey),
    store: new SteamStore(),
    accounts: new SteamAccounts(db),
    games,
    events,
    settings,
  });

  // Scheduled events and voice states tell when an event is changed or cancelled, and when its voice channel is empty.
  const client = new Client({
    intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildScheduledEvents, GatewayIntentBits.GuildVoiceStates],
  });
  const runner = new EventRunner(client, events, games, settings);
  client.on(Events.Error, (error) => logger.error('Discord client error:', error));
  client.on(Events.Warn, (message) => logger.warn(`Discord client warning: ${message}`));
  client.on(Events.ShardDisconnect, (event, id) => logger.warn(`Shard ${id} disconnected (code ${event.code}).`));
  client.on(Events.ShardReconnecting, (id) => logger.info(`Shard ${id} is reconnecting.`));
  client.on(Events.ShardResume, (id, replayed) => logger.info(`Shard ${id} resumed, replaying ${replayed} events.`));
  client.on(Events.ShardError, (error, id) => logger.error(`Shard ${id} error:`, error));
  client.on(Events.Invalidated, () => {
    logger.error('Discord invalidated the session, exiting.');
    process.exit(EXIT_FAILURE);
  });
  client.on(Events.InteractionCreate, createInteractionRouter(registry, config));

  client.on(Events.GuildScheduledEventUpdate, (_, event) => void runner.onUpdate(event));
  client.on(Events.GuildScheduledEventDelete, (event) => void runner.onDelete(event.id));

  client.once(Events.ClientReady, async (ready) => {
    logger.info(`Logged in as ${ready.user.tag}.`);
    runner.start();

    const payload = registry.commands.map((command) => command.data);
    try {
      if (config.guildId) {
        const guild = await ready.guilds.fetch(config.guildId);
        await guild.commands.set(payload);
        logger.info(`Registered ${payload.length} commands to ${guild.name}.`);
      }
      else {
        await ready.application.commands.set(payload);
        logger.info(`Registered ${payload.length} commands globally.`);
      }
    }
    catch (error) {
      logger.error(`Failed to register commands ${config.guildId ? `to server ${config.guildId}` : 'globally'}:`, error);
    }
  });

  return {
    async start() {
      await client.login(config.token);
    },
    async stop() {
      runner.stop();
      await client.destroy();
      db.close();
    },
  };
}
