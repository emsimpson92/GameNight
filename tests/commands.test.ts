// Creating the registry builds every command, and the builders throw on anything Discord would refuse to register.
import { MessageFlags, type AutocompleteInteraction, type Interaction } from 'discord.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createInteractionRouter } from '../src/interactions.js';
import { chatCommand, createTestApp, stubSteam } from './helpers.js';

const ID = '76561197960287930';
const PLAYER = { steamid: ID, personaname: 'Rabscuttle', avatarfull: 'https://avatars.steamstatic.com/a.jpg' };

let app: ReturnType<typeof createTestApp>;
let route: (interaction: Interaction) => Promise<void>;

beforeEach(() => {
  app = createTestApp();
  route = createInteractionRouter(app.registry, {
    maxRequestsPerServer: 4,
    maxRequestsPerUser: 2,
    maxButtonClicksPerServer: 4,
    maxButtonClicksPerUser: 2,
    maxSuggestionsPerUser: 2,
  });
  for (const method of ['log', 'warn', 'error'] as const) {
    vi.spyOn(console, method).mockImplementation(() => undefined);
  }
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function run(...args: Parameters<typeof chatCommand>) {
  const interaction = chatCommand(...args);
  await route(interaction as unknown as Interaction);

  return interaction;
}

const names = createTestApp().registry.commands.map((command) => command.data.name);

describe('commands', () => {
  it('have unique names', () => {
    expect(new Set(names).size).toBe(names.length);
  });

  it.each(names)('/%s documents itself, and handles autocomplete if an option asks for it', (name) => {
    const command = app.registry.find(name)!;
    const ownSyntax = new RegExp(`^/${name}( |$)`);
    const wantsAutocomplete = (command.data.options ?? []).some((option) => 'autocomplete' in option && option.autocomplete);

    expect(command.examples.length).toBeGreaterThan(0);
    for (const line of [command.usage, ...command.examples]) {
      expect(line).toMatch(ownSyntax);
    }
    expect(Boolean(command.autocomplete)).toBe(wantsAutocomplete);
  });
});

describe('/register', () => {
  it('links the account behind a custom URL and shows whose it is', async () => {
    const fetch = stubSteam({
      ResolveVanityURL: { success: 1, steamid: ID },
      GetPlayerSummaries: { players: [PLAYER] },
      GetOwnedGames: { game_count: 2, games: [{ appid: 440 }, { appid: 570 }] },
    });

    const interaction = await run('register', { profile: 'https://steamcommunity.com/id/rabscuttle' });

    expect(new URL(fetch.mock.calls[0]![0]).searchParams.get('vanityurl')).toBe('rabscuttle');
    expect(interaction.deferReply).toHaveBeenCalledWith({ flags: MessageFlags.Ephemeral });
    expect(interaction.editReply.mock.calls[0]![0].embeds[0].data).toMatchObject({
      description: 'You\'re registered as **Rabscuttle**.',
      url: `https://steamcommunity.com/profiles/${ID}`,
      fields: [{ name: 'Games owned', value: '2' }],
    });
    expect(app.accounts.find('user-1')).toBe(ID);
  });

  it('links an account that hides its games, and says how to show them', async () => {
    stubSteam({ GetPlayerSummaries: { players: [PLAYER] }, GetOwnedGames: {} });

    const interaction = await run('register', { profile: ID });

    expect(interaction.editReply.mock.calls[0]![0].embeds[0].data.fields[0].name).toBe('Your games are hidden');
    expect(app.accounts.find('user-1')).toBe(ID);
  });

  it.each([
    ['text that is no profile', 'my display name'],
    ['a custom URL nobody has', 'nobody-has-this'],
    ['an id nobody has', ID],
  ])('links nothing for %s', async (_, profile) => {
    stubSteam({ ResolveVanityURL: { success: 42, message: 'No match' }, GetPlayerSummaries: { players: [] } });

    const interaction = await run('register', { profile });

    expect(interaction.editReply.mock.calls[0]![0].embeds[0].data.title).toBe('Steam profile not found');
    expect(app.accounts.find('user-1')).toBeUndefined();
  });

  it('keeps the old account and says so when Steam is down', async () => {
    app.accounts.link('user-1', 'old');
    stubSteam({});

    const interaction = await run('register', { profile: ID });

    expect(interaction.editReply.mock.calls[0]![0].embeds[0].data.description).toContain('Steam isn\'t answering');
    expect(app.accounts.find('user-1')).toBe('old');
  });
});

describe('/help', () => {
  it('lists every command but itself', async () => {
    const interaction = await run('help');
    const { description } = interaction.reply.mock.calls[0]![0].embeds[0].data;

    for (const name of names.filter((each) => each !== 'help')) {
      expect(description).toContain(`/${name}`);
    }

    expect(description).not.toContain('/help');
  });

  it('explains one command, with or without its slash', async () => {
    const interaction = await run('help', { command: '/Register' });

    expect(interaction.reply.mock.calls[0]![0].embeds[0].data.title).toBe('/register');
  });

  it('suggests commands as they are typed', async () => {
    const respond = vi.fn();
    await app.registry.find('help')!.autocomplete!({ options: { getFocused: () => '/reg' }, respond } as unknown as AutocompleteInteraction);

    expect(respond).toHaveBeenCalledWith([{ name: '/register', value: 'register' }]);
  });
});

describe('rate limits', () => {
  it('tells one person privately, and a busy server publicly once', async () => {
    const replies = [];
    for (const user of ['a', 'a', 'a', 'b', 'b', 'c', 'c']) {
      const interaction = await run('help', {}, user);
      const { embeds, flags } = interaction.reply.mock.calls[0]![0];
      replies.push([embeds[0].data.title, flags === MessageFlags.Ephemeral]);
    }

    expect(replies).toEqual([
      ['Commands', true],
      ['Commands', true],
      ['Slow down', true],
      ['Commands', true],
      ['Commands', true],
      ['Slow down', false],
      ['Slow down', true],
    ]);
  });
});
