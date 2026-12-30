export interface Choice {
  /** What the API gets: an id. */
  value: string;
  label: string;
  /** Under the name: an email address, a code, a position. It tells two of the same name apart. */
  detail?: string;
  /** A person, who gets a picture. */
  isPerson?: boolean;
  disabled?: boolean;
}

/** From so many on a list gets a search. */
export const SEARCH_FROM = 8;
