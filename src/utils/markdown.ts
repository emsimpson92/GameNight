import { escapeMarkdown } from 'discord.js';

/** Shows text written by users as it was typed, so a name can't format itself or carry a link into an embed. */
export function escapeText(text: string): string {
  return escapeMarkdown(text, { bulletedList: true, heading: true, maskedLink: true, numberedList: true });
}
