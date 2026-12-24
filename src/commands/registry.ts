import { createEventButtons } from '../eventPosts.js';
import type { Events } from '../events.js';
import type { Games } from '../games.js';
import type { SettingsStore } from '../serverSettings.js';
import type { SteamAccounts } from '../steamAccounts.js';
import type { ButtonHandler, Command } from '../types.js';
import type { SteamClient } from '../utils/steam.js';
import type { SteamStore } from '../utils/steamStore.js';
import { createVoteButtons } from '../votes.js';
import { createEventCommand } from './event.js';
import { createGamesCommand } from './games.js';
import { createHelpCommand } from './help.js';
import { createRecommendCommand } from './recommend.js';
import { createRegisterCommand } from './register.js';
import { createRemoveCommand } from './remove.js';
import { createSettingsCommand } from './settings.js';
import { createVoteCommand } from './vote.js';

export interface Services {
  steam: SteamClient;
  store: SteamStore;
  accounts: SteamAccounts;
  games: Games;
  events: Events;
  settings: SettingsStore;
}

export interface CommandRegistry {
  commands: Command[];
  find(name: string): Command | undefined;
  /** What handles a button, going by the part of its custom id before the first colon. */
  findButton(customId: string): ButtonHandler | undefined;
}

export function createRegistry({ steam, store, accounts, games, events, settings }: Services): CommandRegistry {
  // Order here is the order /help lists them in.
  const explained = [
    createRegisterCommand(steam, accounts),
    createRecommendCommand(store, games, settings),
    createGamesCommand(steam, accounts, games, settings),
    createVoteCommand(games),
    createEventCommand(games, events, settings),
    createRemoveCommand(games),
    createSettingsCommand(settings, games),
  ];
  const commands = [createHelpCommand(explained), ...explained];
  const buttons = [createVoteButtons(games, settings), createEventButtons(events, games)];

  const commandsByName = new Map(commands.map((command) => [command.data.name, command]));
  const buttonsByPrefix = new Map(buttons.map((button) => [button.prefix, button]));

  return {
    commands,
    find: (name) => commandsByName.get(name),
    findButton: (customId) => buttonsByPrefix.get(customId.split(':')[0] ?? ''),
  };
}
