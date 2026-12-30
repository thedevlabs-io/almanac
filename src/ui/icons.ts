/** Almanac's own mark, the day dial of media/icon.svg: twelve hours, the worked ones lit. */
export const MARK = `<svg class="mark" viewBox="4 4 24 24" aria-hidden="true"><path class="worked" d="M16 7.6L16 5M20.2 8.73L21.5 6.47M23.27 11.8L25.53 10.5M24.4 16L27 16M23.27 20.2L25.53 21.5M20.2 23.27L21.5 25.53M16 24.4L16 27M11.8 23.27L10.5 25.53"/><path class="rest" d="M8.73 20.2L6.47 21.5M7.6 16L5 16M8.73 11.8L6.47 10.5M11.8 8.73L10.5 6.47"/><path class="hand" d="M16 11.2V16l3.4 2.2"/></svg>`;

const PATHS = {
  back: "m14 6-6 6 6 6",
  forward: "m10 6 6 6-6 6",
  close: "M6 6l12 12M18 6 6 18",
  clock: "M12 7v5l3 2M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z",
  hand: "M4 20h4L19 9l-4-4L4 16v4ZM13 7l4 4",
  file: "M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8l-5-5ZM14 3v5h5",
};

export type IconName = keyof typeof PATHS;

export function icon(name: IconName): string {
  return `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="${PATHS[name]}"/></svg>`;
}
