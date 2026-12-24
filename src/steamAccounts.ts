import type { DatabaseSync } from 'node:sqlite';

/** Which Steam account each Discord user has linked. Someone is the same person everywhere, so it isn't kept per server. */
export class SteamAccounts {
  constructor(private readonly db: DatabaseSync) {}

  /** Undefined if they haven't registered. */
  find(userId: string): string | undefined {
    const row = this.db.prepare('SELECT steam_id FROM steam_accounts WHERE user_id = ?').get(userId);

    return row?.['steam_id'] as string | undefined;
  }

  /** Links the account, replacing any they had. */
  link(userId: string, steamId: string): void {
    this.db.prepare(
      `INSERT INTO steam_accounts (user_id, steam_id) VALUES (?, ?)
       ON CONFLICT (user_id) DO UPDATE SET steam_id = excluded.steam_id`,
    ).run(userId, steamId);
  }
}
