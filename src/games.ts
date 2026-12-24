import type { DatabaseSync } from 'node:sqlite';

import type { Game, RecommendedGame, ServerSettings } from './types.js';

/** Votes are joined in, so a game always comes with its current totals. */
const SELECT_RECOMMENDED = `
  SELECT games.*, recommended_by, is_listed, COUNT(votes.user_id) AS votes, COALESCE(SUM(votes.is_up), 0) AS up
  FROM recommendations JOIN games USING (app_id) LEFT JOIN votes USING (server_id, app_id)
  WHERE server_id = ?
  GROUP BY app_id
  ORDER BY name COLLATE NOCASE, app_id`;

/** The games recommended in each server, and the votes on them. */
export class Games {
  constructor(private readonly db: DatabaseSync) {}

  /** Undefined if it was never recommended, or was removed. */
  find(serverId: string, appId: number): RecommendedGame | undefined {
    return this.list(serverId).find((game) => game.appId === appId);
  }

  /** The game itself, for events. Known for any game ever recommended, even if every server has removed it since. */
  findDetails(appId: number): Game | undefined {
    const row = this.db.prepare('SELECT * FROM games WHERE app_id = ?').get(appId);

    return row && toGame(row);
  }

  /** Every game recommended in the server, whether or not it passed the vote, by name. */
  list(serverId: string): RecommendedGame[] {
    return this.db.prepare(SELECT_RECOMMENDED).all(serverId).map(toRecommendedGame);
  }

  /** The game list: every game that has passed the vote at some point, by name. */
  listed(serverId: string): RecommendedGame[] {
    return this.list(serverId).filter((game) => game.isListed);
  }

  /** Puts games that now pass the vote on the list. Never takes any off. Call after a vote, or a change of settings. */
  updateListed(serverId: string, settings: ServerSettings): void {
    for (const game of this.list(serverId)) {
      if (!game.isListed && isApproved(game, settings)) {
        this.db.prepare('UPDATE recommendations SET is_listed = 1 WHERE server_id = ? AND app_id = ?').run(serverId, game.appId);
      }
    }
  }

  /** Adds the game, which mustn't be there already, and brings its details up to date. */
  recommend(serverId: string, userId: string, game: Game): void {
    this.db.prepare(
      `INSERT INTO games (app_id, name, description, image_url, is_free) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT (app_id) DO UPDATE SET
         name = excluded.name, description = excluded.description, image_url = excluded.image_url, is_free = excluded.is_free`,
    ).run(game.appId, game.name, game.description, game.imageUrl, Number(game.isFree));
    this.db.prepare('INSERT INTO recommendations (server_id, app_id, recommended_by) VALUES (?, ?, ?)').run(serverId, game.appId, userId);
  }

  /** Deletes the recommendation, and its votes with it. The game's details stay, as events may still need them. */
  remove(serverId: string, appId: number): void {
    this.db.prepare('DELETE FROM recommendations WHERE server_id = ? AND app_id = ?').run(serverId, appId);
  }

  /** Casts or switches someone's vote. Voting the same way twice takes the vote back. The game must exist. */
  vote(serverId: string, appId: number, userId: string, isUp: boolean): void {
    const { changes } = this.db.prepare('DELETE FROM votes WHERE server_id = ? AND app_id = ? AND user_id = ? AND is_up = ?')
      .run(serverId, appId, userId, Number(isUp));
    if (changes) {
      return;
    }

    this.db.prepare(
      `INSERT INTO votes (server_id, app_id, user_id, is_up) VALUES (?, ?, ?, ?)
       ON CONFLICT (server_id, app_id, user_id) DO UPDATE SET is_up = excluded.is_up`,
    ).run(serverId, appId, userId, Number(isUp));
  }
}

function toGame(row: Record<string, unknown>): Game {
  return {
    appId: Number(row['app_id']),
    name: String(row['name']),
    description: String(row['description']),
    imageUrl: String(row['image_url']),
    isFree: Boolean(row['is_free']),
  };
}

function toRecommendedGame(row: Record<string, unknown>): RecommendedGame {
  const up = Number(row['up']);

  return {
    ...toGame(row),
    recommendedBy: String(row['recommended_by']),
    isListed: Boolean(row['is_listed']),
    up,
    down: Number(row['votes']) - up,
  };
}

/** The share of votes that are thumbs up, from 0 to 100. 0 if there are none. */
export function approval({ up, down }: Pick<RecommendedGame, 'up' | 'down'>): number {
  return up + down === 0 ? 0 : (up * 100) / (up + down);
}

/** Whether the votes as they stand are enough to make the list. */
export function isApproved(game: Pick<RecommendedGame, 'up' | 'down'>, settings: ServerSettings): boolean {
  return game.up + game.down >= settings.minVotes && approval(game) >= settings.approvalPercent;
}
