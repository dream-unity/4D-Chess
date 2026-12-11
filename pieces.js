export const PIECE_NAMES = ['', 'Pawn', 'Knight', 'Bishop', 'Rook', 'Queen', 'King'];
export const PIECE_LETTERS = ['', 'P', 'N', 'B', 'R', 'Q', 'K'];
export const MOVEMENT = {
  1: 'One step forward on Y or W. Capture with that step plus one step on X or Z. Promote at both far edges.',
  2: 'Jump two squares on one axis and one on any other axis. The two remaining coordinates stay fixed.',
  3: 'Slide equal distances along exactly two axes. Stop before a friendly piece or capture the first enemy.',
  4: 'Slide along exactly one of the four axes. A line can continue straight through other boards.',
  5: 'Slide equal distances along any combination of one, two, three, or four axes. Pieces block the line.',
  6: 'One step along any combination of axes. Every destination must be safe from enemy attacks.'
};
const shapes = {
  1: '<circle cx="24" cy="12" r="6.8"/><path d="M20 19h8l-1.2 8 5.2 10H16l5.2-10Z"/><path d="M14 38h20l2 7H12Z"/>',
  2: '<path d="M13 38c1-6 1-13 9-18l-3-1-7 5-5-6 9-9 2-6 6 4c13 0 17 17 10 31Z"/><path d="M12 39h24l2 6H10Z"/><path d="m16 11 4 1m4 13c2-5 4-7 5-9" fill="none"/><circle cx="22" cy="12" r="1.2" fill="var(--piece-line)" stroke="none"/>',
  3: '<path d="M24 4C12 12 12 19 21 23l-3 12h12l-3-12C36 19 36 12 24 4Z"/><path d="m27 11-7 8" fill="none"/><path d="M15 35h18v4H15Zm-2 4h22l2 6H11Z"/><circle cx="24" cy="3" r="2"/>',
  4: '<path d="M11 6h6v6h4V6h6v6h4V6h6v14l-5 4v13H16V24l-5-4Z"/><path d="M16 21h16M16 33h16" fill="none"/><path d="M13 37h22l2 8H11Z"/>',
  5: '<path d="m10 13 7 7 7-12 7 12 7-7-6 20H16Z"/><circle cx="9" cy="11" r="2.8"/><circle cx="24" cy="6" r="2.8"/><circle cx="39" cy="11" r="2.8"/><path d="M16 32h16v5H16Zm-2 6h20l3 7H11Z"/><path d="m18 26 12 0" fill="none"/>',
  6: '<path d="M24 2v11m-5-7h10" fill="none" stroke-width="3.5"/><path d="M24 16c-4-9-15-8-14 1 0 5 7 10 8 16h12c1-6 8-11 8-16 1-9-10-10-14-1Z"/><path d="M18 32h12v6H18Zm-3 6h18l3 7H12Z"/><path d="M24 17v12" fill="none"/>'
};
export function pieceSVG(piece) {
  const white=piece>0, type=Math.abs(piece);
  if (!shapes[type]) return '';
  return `<svg class="chess-piece ${white?'white-piece':'black-piece'}" viewBox="0 0 48 50" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false" style="--piece-line:${white?'#735e42':'#b7d5d7'}" fill="${white?'#fff0d3':'#15343f'}" stroke="${white?'#735e42':'#b7d5d7'}" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round">${shapes[type]}</svg>`;
}
