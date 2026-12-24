import type {
  AutocompleteInteraction,
  ButtonInteraction,
  ChatInputCommandInteraction,
  RESTPostAPIChatInputApplicationCommandsJSONBody,
} from 'discord.js';

export interface Command {
  data: RESTPostAPIChatInputApplicationCommandsJSONBody;
  /** Shown by /help. */
  usage: string;
  examples: string[];
  execute(interaction: ChatInputCommandInteraction): Promise<void>;
  autocomplete?(interaction: AutocompleteInteraction): Promise<void>;
}

export interface ButtonHandler {
  /** Its buttons' custom ids are this, a colon, then whatever it needs to know. */
  prefix: string;
  execute(interaction: ButtonInteraction): Promise<void>;
}

/** A Steam game, as its store page describes it. */
export interface Game {
  appId: number;
  name: string;
  description: string;
  imageUrl: string;
  isFree: boolean;
}

/** A game recommended in a server, with its votes so far. */
export interface RecommendedGame extends Game {
  recommendedBy: string;
  /** Whether it has made the game list. Once it has, only an admin can take it off. */
  isListed: boolean;
  up: number;
  down: number;
}

/** A game night, with the Discord event of the same id. Times are in milliseconds. */
export interface GameEvent {
  id: string;
  serverId: string;
  appId: number;
  hostId: string;
  startsAt: number;
  endsAt: number;
  maxPlayers: number;
  /** Where it was announced. */
  channelId: string;
  messageId: string;
  /** The temporary voice channel, from when the event starts. */
  voiceChannelId: string | undefined;
  /** Set once it's over or cancelled, and the voice channel is gone. */
  isFinished: boolean;
  /** The start time its players were last reminded of, so moving the event reminds them again. */
  remindedFor: number | undefined;
  /** Who has RSVP'd, in order. */
  players: string[];
}

/** What admins can change with /settings. */
export interface ServerSettings {
  remindersOn: boolean;
  /** How long before an event to remind people. */
  reminderMinutes: number;
  /** Undefined posts where the command was run. The same goes for events. */
  recommendationChannelId: string | undefined;
  eventChannelId: string | undefined;
  /** The share of thumbs up, and the total votes, a game needs to make the list. */
  approvalPercent: number;
  minVotes: number;
}

export interface SteamProfile {
  steamId: string;
  /** The display name, which its owner can set to anything. */
  name: string;
  avatarUrl: string;
}
