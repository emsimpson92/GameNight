import { afterEach, describe, expect, it, vi } from 'vitest';

import { parseProfile, SteamClient, SteamUnavailableError } from '../src/utils/steam.js';

const ID = '76561197960287930';

afterEach(() => vi.unstubAllGlobals());

describe('parseProfile', () => {
  it.each([
    ID,
    ` ${ID} `,
    `https://steamcommunity.com/profiles/${ID}`,
    `steamcommunity.com/profiles/${ID}/games?tab=all`,
  ])('reads an id from "%s"', (input) => {
    expect(parseProfile(input)).toEqual({ steamId: ID });
  });

  it.each([
    'gabelogannewell',
    'https://steamcommunity.com/id/gabelogannewell',
    'http://www.steamcommunity.com/id/gabelogannewell/',
    'HTTPS://SteamCommunity.com/id/gabelogannewell?l=english',
  ])('reads a custom name from "%s"', (input) => {
    expect(parseProfile(input)).toEqual({ vanity: 'gabelogannewell' });
  });

  it('takes /id/ as a name even when it looks like an id', () => {
    expect(parseProfile(`https://steamcommunity.com/id/${ID}`)).toEqual({ vanity: ID });
  });

  it.each([
    '',
    'my display name',
    'https://example.com/id/gaben',
    'https://steamcommunity.com/profiles/gaben',
    'https://steamcommunity.com/app/440',
  ])('refuses "%s"', (input) => {
    expect(parseProfile(input)).toBeUndefined();
  });
});

describe('SteamClient', () => {
  it('tells an empty library from a hidden one', async () => {
    const steam = new SteamClient('key');

    vi.stubGlobal('fetch', async () => Response.json({ response: { game_count: 0 } }));
    expect(await steam.ownedGames(ID)).toEqual([]);

    vi.stubGlobal('fetch', async () => Response.json({ response: {} }));
    expect(await steam.ownedGames(ID)).toBeUndefined();
  });

  it('reports a failure without the API key', async () => {
    vi.stubGlobal('fetch', async () => new Response(null, { status: 503 }));
    const error: unknown = await new SteamClient('secret-key').findProfile(ID).catch((reason: unknown) => reason);

    expect(error).toBeInstanceOf(SteamUnavailableError);
    expect(`${error} ${(error as Error).cause}`).toContain('503');
    expect(`${error} ${(error as Error).cause}`).not.toContain('secret-key');
  });
});
