import type { AutocompleteInteraction, Interaction } from 'discord.js';
import { MessageFlags } from 'discord.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { gameListEmbed } from '../src/embeds/games.js';
import { isApproved } from '../src/games.js';
import { createInteractionRouter } from '../src/interactions.js';
import type { Game } from '../src/types.js';
import { parseAppId, SteamStore } from '../src/utils/steamStore.js';
import { buttonClick, chatCommand, createTestApp, stubSteam } from './helpers.js';

const SERVER = 'guild-1';
const PORTAL: Game = { appId: 620, name: 'Portal 2', description: 'Puzzles & cake', imageUrl: 'https://example.com/620.jpg', isFree: false };
const TF2: Game = { appId: 440, name: 'Team Fortress 2', description: 'Hats', imageUrl: 'https://example.com/440.jpg', isFree: true };
const LIMITS = {
  maxRequestsPerServer: 100,
  maxRequestsPerUser: 100,
  maxButtonClicksPerServer: 100,
  maxButtonClicksPerUser: 3,
  maxSuggestionsPerUser: 2,
};

const SEARCH = { total: 2, items: [{ type: 'app', id: 620, name: 'Portal 2' }, { type: 'bundle', id: 7, name: 'Portal Bundle' }] };
const details = (type = 'game') => ({
  620: {
    success: true,
    data: {
      type, name: 'Portal 2', steam_appid: 620, is_free: false, short_description: 'Puzzles &amp; cake', header_image: PORTAL.imageUrl,
    },
  },
});

let app: ReturnType<typeof createTestApp>;
let route: (interaction: Interaction) => Promise<void>;

beforeEach(() => {
  app = createTestApp();
  route = createInteractionRouter(app.registry, LIMITS);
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

async function click(...args: Parameters<typeof buttonClick>) {
  const interaction = buttonClick(...args);
  await route(interaction as unknown as Interaction);

  return interaction;
}

async function type(commandName: string, text: string) {
  const respond = vi.fn(async () => undefined);
  await route({
    commandName, respond, isAutocomplete: () => true, inGuild: () => false, user: { id: 'user-1' }, guildId: SERVER, options: { getFocused: () => text },
  } as unknown as AutocompleteInteraction);

  return respond;
}

/** Recommends the game and gives it this many votes each way. */
function addGame(game: Game, up = 0, down = 0): void {
  app.games.recommend(SERVER, 'user-1', game);
  for (let voter = 0; voter < up + down; voter++) {
    app.games.vote(SERVER, game.appId, `voter-${voter}`, voter < up);
  }
  app.games.updateListed(SERVER, app.settings.get(SERVER));
}

const totals = (appId = 620) => {
  const { up, down } = app.games.find(SERVER, appId)!;

  return { up, down };
};

describe('votes', () => {
  it('count one per person, who can switch or take theirs back', () => {
    addGame(PORTAL);
    app.games.vote(SERVER, 620, 'a', true);
    app.games.vote(SERVER, 620, 'b', true);
    expect(totals()).toEqual({ up: 2, down: 0 });

    app.games.vote(SERVER, 620, 'a', false);
    expect(totals()).toEqual({ up: 1, down: 1 });

    app.games.vote(SERVER, 620, 'a', false);
    expect(totals()).toEqual({ up: 1, down: 0 });
  });

  it('stay in their own server', () => {
    addGame(PORTAL, 2);
    app.games.recommend('guild-2', 'user-1', PORTAL);

    expect(app.games.find('guild-2', 620)).toMatchObject({ up: 0, down: 0 });

    app.games.remove('guild-2', 620);
    expect(app.games.find('guild-2', 620)).toBeUndefined();
    expect(totals()).toEqual({ up: 2, down: 0 });
  });

  it.each([
    [3, 1, true],
    [3, 0, false],
    [5, 2, false],
    [0, 0, false],
  ])('%i up and %i down: approved is %s', (up, down, expected) => {
    expect(isApproved({ up, down }, app.settings.get(SERVER))).toBe(expected);
  });
});

describe('the game list', () => {
  const names = () => app.games.listed(SERVER).map((game) => game.name);

  it('gains a game with the vote that passes it, and keeps it when votes turn against it', async () => {
    addGame(PORTAL, 3);
    expect(names()).toEqual([]);

    await click('vote:up:620', 'd');
    expect(names()).toEqual(['Portal 2']);

    for (const voter of ['e', 'f', 'g']) {
      await click('vote:down:620', voter);
    }
    expect(totals()).toEqual({ up: 4, down: 3 });
    expect(names()).toEqual(['Portal 2']);
  });

  it('keeps its games when the settings get stricter, and gains any that now pass when they loosen', () => {
    addGame(PORTAL, 4);
    addGame(TF2, 2);

    app.games.updateListed(SERVER, { ...app.settings.get(SERVER), minVotes: 10 });
    expect(names()).toEqual(['Portal 2']);

    app.games.updateListed(SERVER, { ...app.settings.get(SERVER), minVotes: 2 });
    expect(names()).toEqual(['Portal 2', 'Team Fortress 2']);
  });

  it('makes a removed game pass the vote again', () => {
    addGame(PORTAL, 4);
    app.games.remove(SERVER, 620);
    addGame(PORTAL, 1);

    expect(names()).toEqual([]);
  });
});

describe('vote buttons', () => {
  it('update the post they are on', async () => {
    addGame(PORTAL, 2);

    const { update } = await click('vote:up:620');
    const post = update.mock.calls[0]![0] as { components: Array<{ toJSON(): { components: Array<{ label: string }> } }> };

    expect(post.components[0]!.toJSON().components.map((button) => button.label)).toEqual(['3', '0']);
  });

  it('close the vote on a game that was removed', async () => {
    addGame(PORTAL, 2);
    app.games.remove(SERVER, 620);

    const interaction = await click('vote:up:620');

    expect(interaction.update).toHaveBeenCalledWith({ components: [] });
    expect(interaction.followUp.mock.calls[0]![0].flags).toBe(MessageFlags.Ephemeral);
    expect(app.games.find(SERVER, 620)).toBeUndefined();
  });

  it('have their own rate limit', async () => {
    addGame(PORTAL);
    for (let clicks = 0; clicks < LIMITS.maxButtonClicksPerUser; clicks++) {
      await click('vote:up:620');
    }

    const interaction = await click('vote:up:620');

    expect(interaction.update).not.toHaveBeenCalled();
    expect(interaction.reply.mock.calls[0]![0].embeds[0].data.title).toBe('Slow down');
    expect(totals()).toEqual({ up: 1, down: 0 });
  });

  it('ignore buttons that belong to nothing', async () => {
    const interaction = await click('other:up:620');

    expect(interaction.reply).not.toHaveBeenCalled();
  });
});

describe('/recommend', () => {
  it.each(['app:620', 'https://store.steampowered.com/app/620/Portal_2/', 'portal 2'])('posts the game publicly for "%s"', async (game) => {
    stubSteam({ storesearch: SEARCH, appdetails: details() });

    const interaction = await run('recommend', { game });

    expect(interaction.deferReply).toHaveBeenCalledWith({ flags: MessageFlags.Ephemeral });
    const post = interaction.followUp.mock.calls[0]![0];
    expect(post.flags).toBeUndefined();
    expect(post.embeds[0].data).toMatchObject({ title: 'Portal 2', description: 'Puzzles & cake', url: 'https://store.steampowered.com/app/620' });
    // Discord makes the first follow-up to a deferred reply as private as the deferral, so the edit has to come first.
    expect(interaction.editReply.mock.invocationCallOrder[0]).toBeLessThan(interaction.followUp.mock.invocationCallOrder[0]!);
    expect(app.games.find(SERVER, 620)).toMatchObject({ ...PORTAL, recommendedBy: 'user-1' });
  });

  it('forgets the game if posting it fails, so it can be recommended again', async () => {
    stubSteam({ appdetails: details() });
    const interaction = chatCommand('recommend', { game: 'app:620' });
    interaction.followUp.mockRejectedValueOnce(new Error('no'));
    await route(interaction as unknown as Interaction);

    expect(app.games.find(SERVER, 620)).toBeUndefined();
  });

  it.each([
    ['passed the vote', 4],
    ['is still being voted on', 1],
  ])('posts nothing for a game that %s', async (_, votes) => {
    addGame(PORTAL, votes);
    stubSteam({ appdetails: details() });

    const interaction = await run('recommend', { game: 'app:620' });

    expect(interaction.editReply.mock.calls[0]![0].embeds[0].data.title).toBe('Already on the game list');
    expect(interaction.followUp).not.toHaveBeenCalled();
    expect(app.games.find(SERVER, 620)).toMatchObject({ up: votes });
  });

  it.each([
    ['a name that is only close', 'portl', details()],
    ['an app that is not a game', 'app:620', details('dlc')],
    ['an app that does not exist', 'app:620', { 620: { success: false } }],
  ])('posts nothing for %s', async (_, game, appdetails) => {
    stubSteam({ storesearch: SEARCH, appdetails });

    const interaction = await run('recommend', { game });

    expect(interaction.editReply.mock.calls[0]![0].embeds[0].data.title).toBe('Game not found');
    expect(interaction.followUp).not.toHaveBeenCalled();
    expect(app.games.list(SERVER)).toEqual([]);
  });

  it('says when Steam is down or refuses to answer', async () => {
    stubSteam({ appdetails: null });

    const interaction = await run('recommend', { game: 'app:620' });

    expect(interaction.editReply.mock.calls[0]![0].embeds[0].data.description).toContain('Steam isn\'t answering');
  });

  it('suggests apps, asking Steam once per name, until the person hits their limit', async () => {
    const fetch = stubSteam({ storesearch: SEARCH });

    expect(await type('recommend', 'Portal')).toHaveBeenCalledWith([{ name: 'Portal 2', value: 'app:620' }]);
    expect(await type('recommend', 'portal ')).toHaveBeenCalledWith([{ name: 'Portal 2', value: 'app:620' }]);
    expect(fetch).toHaveBeenCalledOnce();
    expect(await type('recommend', 'portal')).toHaveBeenCalledWith([]);
  });
});

describe('/games', () => {
  const list = async () => (await run('games')).editReply.mock.calls[0]![0].embeds[0].data;

  it('lists approved games only, marking owned and free ones', async () => {
    addGame(PORTAL, 4);
    addGame(TF2, 4);
    addGame({ ...PORTAL, appId: 1, name: 'Unpopular' }, 1, 3);
    addGame({ ...PORTAL, appId: 2, name: 'Unowned' }, 4);
    app.accounts.link('user-1', '76561197960287930');
    stubSteam({ GetOwnedGames: { game_count: 1, games: [{ appid: 620 }] } });

    const { title, description, footer } = await list();

    expect(title).toBe('Games List (3)');
    expect(description).toMatch(/^✅ \[Portal 2\]\S+\n🆓 \[Team Fortress 2\]\S+\n🛒 \[Unowned\]\S+$/);
    expect(footer.text).toContain('1 recommended game not on the list');
  });

  it.each([
    ['nobody has registered', false, {}, '/register'],
    ['the profile hides its games', true, { GetOwnedGames: {} }, 'hides your games'],
    ['Steam is down', true, {}, 'isn\'t answering'],
  ])('still lists games when %s', async (_, registered, responses, note) => {
    addGame(PORTAL, 4);
    if (registered) {
      app.accounts.link('user-1', '76561197960287930');
    }
    stubSteam(responses);

    const { description, footer } = await list();

    expect(description).toMatch(/^\[Portal 2\]\S+$/m);
    expect(footer.text).toContain(note);
  });

  it('says so when nothing has passed yet', async () => {
    expect((await list()).description).toContain('No games have made the list');
  });

  it('stays within what Discord allows', () => {
    const many = Array.from({ length: 200 }, (_, appId) => ({ ...PORTAL, appId, name: 'x'.repeat(90), recommendedBy: 'a', isListed: true, up: 4, down: 0 }));
    const { description } = gameListEmbed(many, app.settings.get(SERVER), new Set()).data;

    const shown = description!.match(/🛒/g)!.length;
    expect(description!.length).toBeLessThanOrEqual(4096);
    expect(description).toContain(`…and ${200 - shown} more.`);
  });
});

describe('/vote', () => {
  const poll = async () => (await run('vote')).reply.mock.calls[0]![0];

  it('polls the approved games', async () => {
    addGame(PORTAL, 4);
    addGame(TF2, 4);
    addGame({ ...PORTAL, appId: 1, name: 'Unpopular' }, 1, 3);

    expect((await poll()).poll).toMatchObject({ answers: [{ text: 'Portal 2' }, { text: 'Team Fortress 2' }], duration: 24 });
  });

  it('takes 10 different games when more qualify, with names cut to fit', async () => {
    for (let appId = 1; appId <= 15; appId++) {
      addGame({ ...PORTAL, appId, name: `${appId} ${'x'.repeat(80)}` }, 4);
    }

    const texts: string[] = (await poll()).poll.answers.map((answer: { text: string }) => answer.text);

    expect(new Set(texts).size).toBe(10);
    expect(Math.max(...texts.map((text) => text.length))).toBeLessThanOrEqual(55);
  });

  it('needs two games', async () => {
    addGame(PORTAL, 4);

    const reply = await poll();

    expect(reply.poll).toBeUndefined();
    expect(reply.flags).toBe(MessageFlags.Ephemeral);
  });
});

describe('/remove', () => {
  it('is for admins', () => {
    expect(app.registry.find('remove')!.data.default_member_permissions).toBe('8');
  });

  it('removes a game by its suggestion or name', async () => {
    addGame(PORTAL, 4);
    addGame(TF2);

    expect(await type('remove', 'port')).toHaveBeenCalledWith([{ name: 'Portal 2', value: 'app:620' }]);
    await run('remove', { game: 'app:620' });
    await run('remove', { game: 'team fortress 2' });
    const missing = await run('remove', { game: 'app:620' });

    expect(app.games.list(SERVER)).toEqual([]);
    expect(missing.reply.mock.calls[0]![0].embeds[0].data.title).toBe('Game not found');
  });

  it('lets a removed game start over, without its old votes', () => {
    addGame(PORTAL, 4);
    app.games.remove(SERVER, 620);
    app.games.recommend(SERVER, 'user-2', PORTAL);

    expect(app.games.find(SERVER, 620)).toMatchObject({ up: 0, down: 0, recommendedBy: 'user-2' });
  });
});

describe('the Steam store', () => {
  it.each([
    ['app:620', 620],
    ['store.steampowered.com/app/620?l=german', 620],
    ['620', undefined],
    ['https://example.com/app/620', undefined],
  ])('reads "%s" as %s', (input, expected) => {
    expect(parseAppId(input)).toBe(expected);
  });

  it('forgets old searches rather than growing forever', async () => {
    stubSteam({ storesearch: SEARCH });
    const store = new SteamStore();
    for (let index = 0; index < 600; index++) {
      await store.search(`game ${index}`);
    }

    expect(store['searches'].size).toBe(500);
  });
});
