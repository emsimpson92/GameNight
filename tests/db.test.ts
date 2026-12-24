import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { openDatabase } from '../src/db.js';
import { SteamAccounts } from '../src/steamAccounts.js';

let folder: string;

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'gamenight-'));
});

afterEach(() => rmSync(folder, { recursive: true, force: true }));

describe('the database', () => {
  it('creates its folder, and keeps accounts when reopened', () => {
    const path = join(folder, 'nested', 'test.db');
    const first = openDatabase(path);
    new SteamAccounts(first).link('user-1', '76561197960287930');
    first.close();

    const second = openDatabase(path);
    const found = new SteamAccounts(second).find('user-1');
    second.close();

    expect(found).toBe('76561197960287930');
  });
});

describe('SteamAccounts', () => {
  it('replaces an account on linking another, and leaves other users alone', () => {
    const db = openDatabase(':memory:');
    const accounts = new SteamAccounts(db);
    accounts.link('user-1', 'old');
    accounts.link('user-2', 'other');
    accounts.link('user-1', 'new');

    expect(accounts.find('user-1')).toBe('new');
    expect(accounts.find('user-2')).toBe('other');
    expect(accounts.find('user-3')).toBeUndefined();
    db.close();
  });
});
