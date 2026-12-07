export const POOL_WIDTH = 800;
export const POOL_HEIGHT = 400;
export const BALL_RADIUS = 9;
export const POCKET_RADIUS = 20;
export const FRAME_MS = 1000 / 30;
export const EIGHT_BALL = 'eight-ball';
export const MOST_BALLS = 'most-balls';
export const CUE_STRIKE_MS = 100;
export const CUE_PULL_DISTANCE = 100;
export const POOL_GROUPS = {
  host: [1, 2, 3, 4, 5, 6, 7],
  guest: [9, 10, 11, 12, 13, 14, 15],
};

export const POCKETS = [0, POOL_WIDTH / 2, POOL_WIDTH]
  .flatMap(x => [[x, 0], [x, POOL_HEIGHT]]);
