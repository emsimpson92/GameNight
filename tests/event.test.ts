import {
  DiscordAPIError, GuildScheduledEventStatus, PermissionFlagsBits, PermissionsBitField,
  type Client, type GuildScheduledEvent, type Interaction,
} from 'discord.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { EventRunner } from '../src/eventRunner.js';
import { createInteractionRouter } from '../src/interactions.js';
import { buttonClick, chatCommand, createTestApp, stubSteam } from './helpers.js';

const SERVER = 'guild-1';
const HOUR = 60 * 60_000;
const NOW = Date.UTC(2026, 11, 23, 12);
const GAME = { appId: 620, name: 'Portal 2', description: 'Cake', imageUrl: 'https://example.com/620.jpg', isFree: false };
const LIMITS = {
  maxRequestsPerServer: 100, maxRequestsPerUser: 100, maxButtonClicksPerServer: 100, maxButtonClicksPerUser: 100, maxSuggestionsPerUser: 100,
};
const OPTIONS = { game: 'app:620', time: '<t:1798403400:F>', players: 2 };

interface Post {
  embeds: Array<{ data: { description?: string; footer?: { text: string } } }>;
  components: unknown[];
}

let app: ReturnType<typeof createTestApp>;
let route: (interaction: Interaction) => Promise<void>;
let discord: ReturnType<typeof fakeDiscord>;
let runner: EventRunner;

/** One server with an announcements channel, holding whatever the bot makes in it. */
function fakeDiscord() {
  const scheduled = {
    id: '1',
    status: GuildScheduledEventStatus.Scheduled as GuildScheduledEventStatus,
    scheduledStartTimestamp: NOW + HOUR,
    scheduledEndTimestamp: NOW + 4 * HOUR,
    edit: vi.fn(async () => undefined),
    delete: vi.fn(async () => undefined),
  };
  const permissions = { bot: new PermissionsBitField(PermissionsBitField.All), channel: new PermissionsBitField(PermissionsBitField.All) };
  const channels = new Map<string, unknown>();
  const voice = { id: 'voice-1', url: 'https://discord.com/channels/1/2', members: new Set<string>(), isVoiceBased: () => true, delete: vi.fn(async () => channels.delete('voice-1')) };
  const me = { id: 'bot', get permissions() {
    return permissions.bot;
  } };
  const guild = {
    available: true,
    name: 'Server',
    members: { fetchMe: async () => me, fetch: async () => ({ id: 'user-1' }) },
    scheduledEvents: { create: vi.fn<(options: { scheduledStartTime: number; scheduledEndTime: number }) => Promise<typeof scheduled>>(async () => scheduled), fetch: vi.fn(async () => scheduled) },
    channels: {
      cache: channels,
      fetch: async () => announcements,
      create: vi.fn<(options: unknown) => Promise<typeof voice>>(async () => {
        channels.set(voice.id, voice);

        return voice;
      }),
    },
  };
  const announcements = {
    id: 'announcements',
    guild,
    isTextBased: () => true,
    isDMBased: () => false,
    isThread: () => false,
    permissionsFor: (member: { id: string }) => member.id === 'bot' ? permissions.channel : new PermissionsBitField(),
    send: vi.fn<(post: unknown) => Promise<{ id: string }>>(async () => ({ id: 'message-1' })),
    messages: { edit: vi.fn<(id: string, post: Post) => Promise<void>>(async () => undefined) },
  };
  const client = {
    guilds: { cache: new Map([[SERVER, guild]]), fetch: async () => guild },
    channels: { fetch: vi.fn<(id: string) => Promise<typeof announcements>>(async () => announcements) },
    users: { send: vi.fn<(id: string, message: unknown) => Promise<void>>(async () => undefined) },
  };

  return { client, guild, scheduled, voice, announcements, permissions };
}

beforeEach(() => {
  vi.useFakeTimers({ now: NOW });
  app = createTestApp();
  app.games.recommend(SERVER, 'user-1', GAME);
  route = createInteractionRouter(app.registry, LIMITS);
  discord = fakeDiscord();
  runner = new EventRunner(discord.client as unknown as Client, app.events, app.games, app.settings);
  for (const method of ['log', 'warn', 'error'] as const) {
    vi.spyOn(console, method).mockImplementation(() => undefined);
  }
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

async function create(options: Partial<Record<keyof typeof OPTIONS | 'hours', string | number>> = {}) {
  const interaction = Object.assign(chatCommand('event', { ...OPTIONS, ...options } as Record<string, string | number>), { client: discord.client });
  await route(interaction as unknown as Interaction);

  return interaction.editReply.mock.calls[0]![0].embeds[0].data as { title: string; description: string };
}

async function rsvp(userId: string) {
  const interaction = buttonClick('event:rsvp:1', userId);
  await route(interaction as unknown as Interaction);

  return interaction;
}

/** An event an hour from now, lasting three. */
function addEvent(): void {
  app.events.add({
    id: '1', serverId: SERVER, appId: 620, hostId: 'user-1', startsAt: NOW + HOUR, endsAt: NOW + 4 * HOUR, maxPlayers: 2,
    channelId: 'announcements', messageId: 'message-1',
  });
}

async function checkAt(time: number): Promise<void> {
  vi.setSystemTime(time);
  await runner.check();
}

const update = (changes: { status: GuildScheduledEventStatus }) => runner.onUpdate(Object.assign(discord.scheduled, changes) as unknown as GuildScheduledEvent);
const lastPost = () => discord.announcements.messages.edit.mock.lastCall![1];

describe('/event', () => {
  it('creates the event and announces it', async () => {
    expect((await create({ hours: 2 })).title).toBe('Event created');

    const start = Date.UTC(2026, 11, 27, 20, 30);
    expect(discord.guild.scheduledEvents.create.mock.calls[0]![0]).toMatchObject({ scheduledStartTime: start, scheduledEndTime: start + 2 * HOUR });
    expect(discord.announcements.send).toHaveBeenCalledOnce();
    expect(app.events.find('1')).toMatchObject({ startsAt: start, maxPlayers: 2, messageId: 'message-1' });
  });

  it('puts the host on the roster, who can still drop out', async () => {
    await create();
    const { hostId, players } = app.events.find('1')!;
    expect(players).toEqual([hostId]);
    expect((discord.announcements.send.mock.calls[0]![0] as Post).embeds[0]!.data.description).toBe(`**Going (1/2)**\n<@${hostId}>`);

    await rsvp(hostId);
    expect(app.events.find('1')!.players).toEqual([]);
  });

  it.each([
    [{ game: 'Unknown' }, 'Game not found'],
    [{ time: '8:30pm' }, 'Unclear time'],
    [{ time: `<t:${NOW / 1000 - 60}>` }, 'That time has passed'],
    [{ time: `<t:${NOW / 1000 + 366 * 24 * 60 * 60}>` }, 'Too far ahead'],
  ])('refuses %o', async (options, title) => {
    expect((await create(options)).title).toBe(title);
    expect(discord.guild.scheduledEvents.create).not.toHaveBeenCalled();
  });

  it('names the permissions the bot is missing', async () => {
    discord.permissions.bot = new PermissionsBitField(PermissionsBitField.All & ~(PermissionFlagsBits.Administrator | PermissionFlagsBits.ManageChannels));

    expect((await create()).description).toContain('Manage Channels');
    expect(discord.guild.scheduledEvents.create).not.toHaveBeenCalled();
  });

  it('announces in the channel from the settings, or else where it was run', async () => {
    await create();
    expect(discord.client.channels.fetch).toHaveBeenLastCalledWith('channel-1');

    app.settings.set(SERVER, { ...app.settings.get(SERVER), eventChannelId: 'events' });
    app.events.finish('1');
    discord.scheduled.id = '2';
    await create();
    expect(discord.client.channels.fetch).toHaveBeenLastCalledWith('events');
  });

  it('takes the event back if announcing it fails', async () => {
    discord.announcements.send.mockRejectedValue(new Error('no'));

    expect((await create()).title).toBe('Something went wrong');
    expect(discord.scheduled.delete).toHaveBeenCalledOnce();
    expect(app.events.find('1')).toBeUndefined();
  });
});

describe('RSVP', () => {
  beforeEach(addEvent);

  it('adds people up to the player limit, and takes them off on a second click', async () => {
    await rsvp('a');
    const { update } = await rsvp('b');

    expect((update.mock.lastCall![0] as Post).embeds[0]!.data.description).toBe('**Going (2/2)**\n<@a>, <@b>');
    expect((await rsvp('c')).reply.mock.calls[0]![0].embeds[0].data.title).toBe('Event full');

    await rsvp('a');
    await rsvp('c');
    expect(app.events.find('1')!.players).toEqual(['b', 'c']);
  });

  it('closes when the event is over', async () => {
    app.events.finish('1');

    expect((await rsvp('a')).update).toHaveBeenCalledWith({ components: [] });
    expect(app.events.find('1')!.players).toEqual([]);
  });
});

describe('reminders', () => {
  const MINUTE = 60_000;
  const START = NOW + HOUR;
  const reminded = () => discord.client.users.send.mock.calls.map(([id]) => id);

  beforeEach(async () => {
    addEvent();
    await rsvp('a');
    await rsvp('b');
  });

  it('go once to everyone going, 15 minutes ahead', async () => {
    await checkAt(START - 16 * MINUTE);
    expect(reminded()).toEqual([]);

    await checkAt(START - 15 * MINUTE);
    await checkAt(START - 14 * MINUTE);
    expect(reminded()).toEqual(['a', 'b']);
  });

  it('still reach the others when someone blocks messages', async () => {
    discord.client.users.send.mockRejectedValueOnce(new Error('Cannot send messages to this user'));
    await checkAt(START - 15 * MINUTE);

    expect(reminded()).toEqual(['a', 'b']);
  });

  it('go again if the event is moved', async () => {
    await checkAt(START - 15 * MINUTE);
    discord.scheduled.scheduledStartTimestamp = START + HOUR;
    await update({ status: GuildScheduledEventStatus.Scheduled });
    expect(reminded()).toHaveLength(2);

    await checkAt(START + 45 * MINUTE);
    expect(reminded()).toHaveLength(4);
  });

  it('are not sent for an event cancelled while the bot was offline', async () => {
    discord.scheduled.status = GuildScheduledEventStatus.Canceled;
    await checkAt(START - 15 * MINUTE);

    expect(reminded()).toEqual([]);
    expect(app.events.unfinished()).toEqual([]);
  });

  it('follow the server\'s settings', async () => {
    app.settings.set(SERVER, { ...app.settings.get(SERVER), remindersOn: false, reminderMinutes: 30 });
    await checkAt(START - 30 * MINUTE);
    expect(reminded()).toEqual([]);

    app.settings.set(SERVER, { ...app.settings.get(SERVER), remindersOn: true });
    await checkAt(START - 30 * MINUTE);
    expect(reminded()).toEqual(['a', 'b']);
  });

  it('still go out for a game that was removed', async () => {
    app.games.remove(SERVER, 620);
    await checkAt(START - 15 * MINUTE);

    expect(reminded()).toEqual(['a', 'b']);
  });

  it('are skipped once the event has started', async () => {
    await checkAt(START);

    expect(reminded()).toEqual([]);
    expect(discord.guild.channels.create).toHaveBeenCalledOnce();
  });
});

describe('the voice channel', () => {
  beforeEach(addEvent);

  it('opens once at the start, and goes when the event has ended and everyone has left', async () => {
    await checkAt(NOW);
    expect(discord.guild.channels.create).not.toHaveBeenCalled();

    await checkAt(NOW + HOUR);
    await checkAt(NOW + 2 * HOUR);
    expect(discord.guild.channels.create).toHaveBeenCalledOnce();
    expect(discord.guild.channels.create.mock.calls[0]![0]).toMatchObject({ name: 'Game Night: Portal 2', userLimit: 2 });

    discord.voice.members.add('a');
    await checkAt(NOW + 5 * HOUR);
    expect(discord.voice.delete).not.toHaveBeenCalled();

    discord.voice.members.clear();
    await checkAt(NOW + 6 * HOUR);
    expect(discord.voice.delete).toHaveBeenCalledOnce();
    expect(app.events.unfinished()).toEqual([]);
    expect(lastPost()).toMatchObject({ components: [] });
    expect(lastPost().embeds[0]!.data.footer!.text).toBe('This event is over.');
  });

  it('opens once even if Discord reports the start during a check', async () => {
    vi.setSystemTime(NOW + HOUR);
    await Promise.all([runner.check(), update({ status: GuildScheduledEventStatus.Active })]);

    expect(discord.guild.channels.create).toHaveBeenCalledOnce();
  });

  it('opens early if someone starts the event early', async () => {
    await update({ status: GuildScheduledEventStatus.Active });

    expect(discord.guild.channels.create).toHaveBeenCalledOnce();
  });

  it('never opens for an event that ended while the bot was offline', async () => {
    await checkAt(NOW + 10 * HOUR);

    expect(discord.guild.channels.create).not.toHaveBeenCalled();
    expect(app.events.unfinished()).toEqual([]);
  });

  it('follows an event that was moved, even while the bot was offline', async () => {
    discord.scheduled.scheduledStartTimestamp = NOW + 3 * HOUR;
    discord.scheduled.scheduledEndTimestamp = NOW + 6 * HOUR;

    await checkAt(NOW + HOUR);
    expect(discord.guild.channels.create).not.toHaveBeenCalled();
    expect(app.events.find('1')).toMatchObject({ startsAt: NOW + 3 * HOUR, endsAt: NOW + 6 * HOUR });

    await checkAt(NOW + 3 * HOUR);
    expect(discord.guild.channels.create).toHaveBeenCalledOnce();
  });

  it('never opens for a cancelled event, whether or not the bot saw it happen', async () => {
    discord.guild.scheduledEvents.fetch.mockRejectedValue(
      new DiscordAPIError({ code: 10070, message: 'Unknown Guild Scheduled Event' }, 10070, 404, 'GET', '', {}),
    );
    await checkAt(NOW + HOUR);

    expect(discord.guild.channels.create).not.toHaveBeenCalled();
    expect(app.events.unfinished()).toEqual([]);
    expect(lastPost().embeds[0]!.data.footer!.text).toContain('didn\'t take place');
  });

  it('closes the announcement as soon as an event is cancelled', async () => {
    await runner.onDelete('1');

    expect(app.events.unfinished()).toEqual([]);
    expect(lastPost()).toMatchObject({ components: [] });
  });

  it('opens even if the announcement was deleted', async () => {
    discord.announcements.messages.edit.mockRejectedValue(new DiscordAPIError({ code: 10008, message: 'Unknown Message' }, 10008, 404, 'PATCH', '', {}));
    await checkAt(NOW + HOUR);

    expect(app.events.find('1')!.voiceChannelId).toBe('voice-1');
    expect(console.warn).not.toHaveBeenCalled();
  });

  it('is tried again if Discord refuses it', async () => {
    discord.guild.channels.create.mockRejectedValueOnce(new Error('no'));
    await checkAt(NOW + HOUR);
    await checkAt(NOW + HOUR + 1);

    expect(app.events.find('1')!.voiceChannelId).toBe('voice-1');
  });
});

describe('/settings', () => {
  async function run(name: string, options: Record<string, string | number | boolean> = {}) {
    const interaction = Object.assign(chatCommand(name, options), { client: discord.client });
    await route(interaction as unknown as Interaction);

    return interaction;
  }

  it('is for admins', () => {
    expect(app.registry.find('settings')!.data.default_member_permissions).toBe('8');
  });

  it('changes only what is given, for one server', async () => {
    await run('settings', { reminders: false, 'event-channel': 'events' });
    await run('settings', { 'reminder-minutes': 45, approval: 60, 'min-votes': 2, 'recommendation-channel': 'games' });
    const shown = await run('settings');

    expect(app.settings.get(SERVER)).toEqual({
      remindersOn: false, reminderMinutes: 45, recommendationChannelId: 'games', eventChannelId: 'events', approvalPercent: 60, minVotes: 2,
    });
    expect(shown.editReply.mock.calls[0]![0].embeds[0].data.title).toBe('Settings');
    expect(app.settings.get('guild-2')).toMatchObject({ remindersOn: true, reminderMinutes: 15, approvalPercent: 75, minVotes: 4 });
  });

  it('lists games that pass once the settings loosen', async () => {
    app.games.vote(SERVER, 620, 'a', true);
    await run('settings', { 'min-votes': 1 });

    expect(app.games.listed(SERVER)).toHaveLength(1);
  });

  it('refuses a channel the bot cannot post in', async () => {
    discord.permissions.channel = new PermissionsBitField(PermissionFlagsBits.ViewChannel);
    const interaction = await run('settings', { 'event-channel': 'events', approval: 60 });

    expect(interaction.editReply.mock.calls[0]![0].embeds[0].data.description).toContain('Send Messages, Embed Links');
    expect(app.settings.get(SERVER)).toMatchObject({ eventChannelId: undefined, approvalPercent: 75 });
  });

  it('sends recommendations to their channel', async () => {
    app.games.remove(SERVER, 620);
    app.settings.set(SERVER, { ...app.settings.get(SERVER), recommendationChannelId: 'games' });
    stubSteam({ appdetails: { 620: { success: true, data: {
      type: 'game', name: 'Portal 2', steam_appid: 620, is_free: false, short_description: 'Cake', header_image: GAME.imageUrl,
    } } } });
    const interaction = await run('recommend', { game: 'app:620' });
    vi.unstubAllGlobals();

    expect(discord.client.channels.fetch).toHaveBeenLastCalledWith('games');
    expect(discord.announcements.send).toHaveBeenCalledOnce();
    expect(interaction.followUp).not.toHaveBeenCalled();
  });
});
