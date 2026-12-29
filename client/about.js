// What the site is, what it keeps and who to write to (/about). All of it is in
// about.html: this only puts the page in the player's theme, and lets it be
// gone to during a voice call (visit.mjs).

import { applyTheme } from './common.mjs';
import './trip.mjs'; // a transition from page to page that's cut short isn't an error
import { begin } from './visit.mjs';

export const show = () => applyTheme();

begin(show);
