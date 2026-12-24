import type { SteamProfile } from '../types.js';

const API = 'https://api.steampowered.com';
const TIMEOUT_MS = 10_000;
const STEAM_ID = /^7656119\d{10}$/;
const VANITY = /^[\w-]{2,32}$/;
const PROFILE_URL = /^(?:https?:\/\/)?(?:www\.)?steamcommunity\.com\/(profiles|id)\/([^/?#]+)/i;

/** Steam didn't answer, or answered with an error. */
export class SteamUnavailableError extends Error {}

/** Errors carry `label` and never the address, which can hold the API key. */
export async function fetchSteam<T>(label: string, url: string, timeoutMs: number): Promise<T> {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
    if (response.ok) {
      return await response.json() as T;
    }

    throw new Error(`answered ${response.status}`);
  }
  catch (error) {
    throw new SteamUnavailableError(`Steam ${label} failed.`, { cause: error });
  }
}

export type ProfileReference = { steamId: string } | { vanity: string };

export const profileUrl = (steamId: string): string => `https://steamcommunity.com/profiles/${steamId}`;

/** Reads a profile URL, SteamID64 or custom URL name. Undefined if it can't be any of them. */
export function parseProfile(input: string): ProfileReference | undefined {
  const text = input.trim();
  const [, kind, name] = PROFILE_URL.exec(text) ?? [];
  const value = name ?? text;

  // A custom URL can look like an id, so /id/ is always a name.
  if (kind?.toLowerCase() !== 'id' && STEAM_ID.test(value)) {
    return { steamId: value };
  }

  return kind?.toLowerCase() !== 'profiles' && VANITY.test(value) ? { vanity: value } : undefined;
}

export class SteamClient {
  constructor(private readonly apiKey: string) {}

  /** The id behind a custom URL name, or undefined if nobody has it. */
  async resolveVanity(vanity: string): Promise<string | undefined> {
    const { response } = await this.get<{ response: { steamid?: string } }>('ISteamUser/ResolveVanityURL/v1', { vanityurl: vanity });

    return response.steamid;
  }

  async findProfile(steamId: string): Promise<SteamProfile | undefined> {
    const { response } = await this.get<{ response: { players: Array<{ steamid: string; personaname: string; avatarfull: string }> } }>(
      'ISteamUser/GetPlayerSummaries/v2',
      { steamids: steamId },
    );
    const player = response.players[0];

    return player && { steamId: player.steamid, name: player.personaname, avatarUrl: player.avatarfull };
  }

  /** The app ids they own, or undefined if their privacy settings hide them. */
  async ownedGames(steamId: string): Promise<number[] | undefined> {
    const { response } = await this.get<{ response: { game_count?: number; games?: Array<{ appid: number }> } }>(
      'IPlayerService/GetOwnedGames/v1',
      { steamid: steamId, include_played_free_games: '1' },
    );

    // Steam answers with an empty object when the list is hidden.
    return response.game_count === undefined ? undefined : (response.games ?? []).map((game) => game.appid);
  }

  private async get<T>(method: string, params: Record<string, string>): Promise<T> {
    const query = new URLSearchParams({ key: this.apiKey, ...params });

    return fetchSteam<T>(method, `${API}/${method}/?${query}`, TIMEOUT_MS);
  }
}
