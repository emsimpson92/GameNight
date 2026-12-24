import { ActionRowBuilder, ButtonBuilder, ButtonStyle } from 'discord.js';

import { eventEmbed } from './embeds/event.js';
import { ephemeralError } from './embeds/general.js';
import type { Events } from './events.js';
import type { Games } from './games.js';
import type { ButtonHandler, Game, GameEvent } from './types.js';

const PREFIX = 'event';
const EVENT_ID = /^event:rsvp:(\d+)$/;

/** An event's announcement. The button carries its id, so it keeps working after a restart. */
export function eventPost(event: GameEvent, game: Game) {
  const button = new ButtonBuilder().setCustomId(`${PREFIX}:rsvp:${event.id}`).setLabel('RSVP').setStyle(ButtonStyle.Success);
  const row = new ActionRowBuilder<ButtonBuilder>().addComponents(button);

  return { embeds: [eventEmbed(event, game)], components: event.isFinished ? [] : [row] };
}

export function createEventButtons(events: Events, games: Games): ButtonHandler {
  return {
    prefix: PREFIX,

    async execute(interaction) {
      const [, id = ''] = EVENT_ID.exec(interaction.customId) ?? [];
      const event = events.find(id);
      if (!event || event.isFinished) {
        await interaction.update({ components: [] });
        await interaction.followUp(ephemeralError('Event over', 'This event is over.'));

        return;
      }

      if (!events.toggleRsvp(id, interaction.user.id)) {
        await interaction.reply(ephemeralError('Event full', `All ${event.maxPlayers} places are taken. Check back in case someone drops out.`));

        return;
      }

      await interaction.update(eventPost(events.find(id)!, games.findDetails(event.appId)!));
    },
  };
}
