// NEWSPAPER: the page as a Sunday paper (newspaper.css).

import { restyled } from './look.mjs';

/** @type {import('./stage.mjs').Play} */
export const play = ({ stage, calm }) => restyled(stage, 'newspaper', calm);
