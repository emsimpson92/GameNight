import type { Game } from '../types.js';
import { fetchSteam, SteamUnavailableError } from './steam.js';

const STORE = 'https://store.steampowered.com';
const DETAILS_TIMEOUT_MS = 10_000;
/** Discord drops suggestions that take over 3 seconds. */
const SEARCH_TIMEOUT_MS = 2500;
const SEARCH_CACHE_MS = 10 * 60_000;
const SEARCH_CACHE_SIZE = 500;
/** What's in the store varies by country, and Steam would otherwise go by wherever the bot is hosted. */
const LOCALE = { l: 'english', cc: 'US' };

const APP_URL = /^(?:https?:\/\/)?store\.steampowered\.com\/app\/(\d{1,10})(?:[/?#]|$)/i;
/** Marks a picked suggestion, so a game whose name is a number can still be typed. */
const CHOICE = /^app:(\d{1,10})$/;

const ENTITIES: Record<string, string> = { quot: '"', '#39': '\'', '#039': '\'', apos: '\'', lt: '<', gt: '>', nbsp: ' ', amp: '&' };

export type SearchResult = Pick<Game, 'appId' | 'name'>;

export const storeUrl = (appId: number): string => `${STORE}/app/${appId}`;

export const choiceValue = (appId: number): string => `app:${appId}`;

/** Reads a picked suggestion or a store page URL. Undefined for anything else, such as a typed name. */
export function parseAppId(input: string): number | undefined {
  const text = input.trim();
  const id = CHOICE.exec(text)?.[1] ?? APP_URL.exec(text)?.[1];

  return id === undefined ? undefined : Number(id);
}

/** The app id for what someone entered: a suggestion, a store URL, or the exact name of one of `games`. */
export function matchGame(input: string, games: SearchResult[]): number | undefined {
  const name = input.trim().toLowerCase();

  return parseAppId(input) ?? games.find((game) => game.name.toLowerCase() === name)?.appId;
}

/** Steam's public store, which needs no API key. */
export class SteamStore {
  /** Everyone typing a name goes through the same few prefixes, and Steam limits how often one address can ask. */
  private readonly searches = new Map<string, { expires: number; results: SearchResult[] }>();

  /** Apps matching a name, best match first. Some are DLC or soundtracks, which only `findGame` can tell apart. */
  async search(term: string): Promise<SearchResult[]> {
    const key = term.trim().toLowerCase();
    if (!key) {
      return [];
    }

    const cached = this.searches.get(key);
    if (cached && cached.expires > Date.now()) {
      return cached.results;
    }

    const query = new URLSearchParams({ term: key, ...LOCALE });
    const found = await fetchSteam<{ items?: Array<{ type: string; id: number; name: string }> } | null>(
      'store search',
      `${STORE}/api/storesearch/?${query}`,
      SEARCH_TIMEOUT_MS,
    );
    const results = (found?.items ?? []).filter((item) => item.type === 'app').map((item) => ({ appId: item.id, name: item.name }));
    this.remember(key, results);

    return results;
  }

  /** The game's store page details, or undefined if there is no such app or it isn't a game. */
  async findGame(appId: number): Promise<Game | undefined> {
    const query = new URLSearchParams({ appids: String(appId), filters: 'basic', ...LOCALE });
    const answer = await fetchSteam<Record<string, { success: boolean; data?: AppDetails }> | null>(
      'store details',
      `${STORE}/api/appdetails?${query}`,
      DETAILS_TIMEOUT_MS,
    );
    const details = answer?.[appId];
    if (!details) {
      throw new SteamUnavailableError('Steam store details came back empty.');
    }

    const { success, data } = details;
    if (!success || data?.type !== 'game') {
      return undefined;
    }

    return {
      appId: data.steam_appid,
      name: decodeEntities(data.name),
      description: decodeEntities(data.short_description),
      imageUrl: data.header_image,
      isFree: data.is_free,
    };
  }

  private remember(key: string, results: SearchResult[]): void {
    // Maps keep insertion order, so the first key is the oldest.
    const oldest = this.searches.keys().next().value;
    if (this.searches.size >= SEARCH_CACHE_SIZE && oldest !== undefined) {
      this.searches.delete(oldest);
    }

    this.searches.delete(key);
    this.searches.set(key, { expires: Date.now() + SEARCH_CACHE_MS, results });
  }
}

interface AppDetails {
  type: string;
  name: string;
  steam_appid: number;
  is_free: boolean;
  short_description: string;
  header_image: string;
}

/** Store text arrives as HTML. */
function decodeEntities(html: string): string {
  return html.replace(/&(#?\w+);/g, (entity, name: string) => ENTITIES[name] ?? entity);
}
