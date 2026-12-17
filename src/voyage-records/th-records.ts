import categories from './th-categories.json';

export const TH_CATEGORIES = categories;
export const TH_CREW_SIZES = Array.from({ length: 12 }, (_, index) => index + 1);

/** Separate slots for each entry size and for the two individual records. */
export const thSlots = TH_CATEGORIES.flatMap(({ category, individual }) =>
  (individual ? [undefined] : TH_CREW_SIZES).map((crewSize) => ({ category, crewSize })));
