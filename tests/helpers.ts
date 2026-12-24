import { vi } from 'vitest';

import { createRegistry } from '../src/commands/registry.js';
import { openDatabase } from '../src/db.js';
import { Events } from '../src/events.js';
import { Games } from '../src/games.js';
import { SettingsStore } from '../src/serverSettings.js';
import { SteamAccounts } from '../src/steamAccounts.js';
import { SteamClient } from '../src/utils/steam.js';
import { SteamStore } from '../src/utils/steamStore.js';

/** Every command, wired to an empty in-memory database. */
export function createTestApp() {
  const db = openDatabase(':memory:');
  const accounts = new SteamAccounts(db);
  const games = new Games(db);
  const events = new Events(db);
  const settings = new SettingsStore(db);
  const registry = createRegistry({ steam: new SteamClient('test-key'), store: new SteamStore(), accounts, games, events, settings });

  return { accounts, games, events, settings, registry };
}

/** Answers Steam by method name, e.g. `GetOwnedGames`, or `storesearch` and `appdetails` for the store. Any method not given answers 500. */
export function stubSteam(responses: Record<string, unknown>) {
  const stub = vi.fn(async (url: string) => {
    const { host, pathname } = new URL(url);
    const method = pathname.split('/')[2] ?? '';
    if (!(method in responses)) {
      return new Response(null, { status: 500 });
    }

    return Response.json(host === 'store.steampowered.com' ? responses[method] : { response: responses[method] });
  });
  vi.stubGlobal('fetch', stub);

  return stub;
}

/** A slash command as the router and commands see it, with replies to inspect. */
export function chatCommand(commandName: string, options: Record<string, string | number | boolean> = {}, userId = 'user-1') {
  const interaction = {
    commandName,
    isAutocomplete: () => false,
    isButton: () => false,
    isChatInputCommand: () => true,
    options: {
      data: Object.entries(options).map(([name, value]) => ({ name, value })),
      getString: (name: string) => options[name] ?? null,
      getInteger: (name: string) => options[name] ?? null,
      getBoolean: (name: string) => options[name] ?? null,
      getChannel: (name: string) => name in options ? { id: options[name] } : null,
    },
    user: { id: userId, tag: userId },
    inGuild: () => true,
    channel: { name: 'general' },
    channelId: 'channel-1',
    guild: { name: 'Server' },
    guildId: 'guild-1',
    deferred: false,
    replied: false,
    deferReply: vi.fn(async () => {
      interaction.deferred = true;
    }),
    reply: vi.fn(),
    editReply: vi.fn(),
    followUp: vi.fn(),
  };
  interaction.reply.mockResolvedValue(undefined);
  interaction.editReply.mockResolvedValue(undefined);
  interaction.followUp.mockResolvedValue(undefined);

  return interaction;
}

/** A click on a button, with replies to inspect. */
export function buttonClick(customId: string, userId = 'user-1') {
  return {
    ...chatCommand('', {}, userId),
    customId,
    isButton: () => true,
    isChatInputCommand: () => false,
    update: vi.fn<(message: unknown) => Promise<void>>(async () => undefined),
  };
}
