/** The Dev Labs mark. */
export const MARK = `<svg class="mark" viewBox="0 0 32 32" aria-hidden="true"><path class="fill" d="M9.4 17.2Q12.6 15.4 16 17.2T22.6 17.2L26.9 24.3A2.5 2.5 0 0 1 24.7 28H7.3A2.5 2.5 0 0 1 5.1 24.3Z"/><g class="glass"><path d="M12.4 4.6V11.9L5.1 24.3A2.5 2.5 0 0 0 7.3 28H24.7A2.5 2.5 0 0 0 26.9 24.3L19.6 11.9V4.6"/><path d="M10.4 4.6H21.6"/></g><g class="prompt"><path d="m11.6 20.4 2.9 2.2-2.9 2.2"/><path d="M16.7 24.9h3.9"/></g><circle class="fill" cx="17.4" cy="13.4" r="1.15"/><circle class="fill" cx="14.9" cy="9.3" r=".85"/></svg>`;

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
