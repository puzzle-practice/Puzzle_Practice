import type { PuzzleMeta } from '../../core/puzzle';
import thumbnail from './thumbnail.jpg?url';

export default {
  title: 'Rumble',
  description: 'Rumbling: shoot balls from two fists, pop three of a colour, charge sparks for chains and punch your opponents. Build boards in Freeplay, survive the Baron for 90 seconds with custom attacks and six presets, or practise precision and bounce shots in Aim trainer.',
  help: 'Move the mouse over the board to aim both fists, or use the arrow keys (hold Shift for fine aim). The left button (or Z) fires the left fist and the right button (or X) the right; hold one for a second to charge the ball in Fight or Freeplay. Aim trainer: pick a difficulty (or Mixed), then shoot the active coloured ball into target 1; standard difficulties preview the next target and ball, while Low deals a fresh layout in the bottom eight safe rows each shot. Final row practises the last gap on a full board. Easy targets go straight in; Medium give a fair spread of angles or bounce near the target; Hard need a tighter angle and a longer bank; Very hard need two bounces, a window of a degree or less, or a bounce far from the target. Grey hands are disabled. Practice tracks accuracy and average time to shoot; stop whenever you like. With several pirates, A and S (or [ and ]) change who you attack, or click a status: click a teammate to defend them. In Freeplay mode you start on a fight’s starting board. Hold 1-5 to paint red, yellow, orange (a furball in werewolf rumbling), cyan or blue under the mouse and 0 or Delete to erase, or pick a colour or Erase in the panel and click or drag; hold Control while painting to place charged balls. The wheel changes a ball\'s colour, C toggles its charge, B bruises it, P lands the punch, R rolls a new one, G deals a new board, D drops a row, U undoes and V previews the punch on the board. Keys can be changed on the Settings tab.',
  width: 450,
  height: 600,
  order: 10,
  thumbnail,
} satisfies PuzzleMeta;
