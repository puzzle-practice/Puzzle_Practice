interface Review { weight: number; seen: number }

/** Session-based revision: favour mistakes, space out successes, and keep all tests in rotation. */
export class GapReview {
  private reviews = new Map<string, Review>();
  private turn = 0;
  private previous: string | null = null;

  record(key: string, hit: boolean, corrected: boolean): void {
    const review = this.reviews.get(key) ?? { weight: 1, seen: this.turn };
    // A correct immediate retry is assisted by the miss feedback; retain its review priority.
    if (!hit) review.weight = Math.min(12, review.weight + 4);
    else if (!corrected) review.weight = Math.max(.25, review.weight / 2);
    this.reviews.set(key, review);
  }

  next(keys: string[], current: string, random = Math.random): string | undefined {
    let candidates = keys.filter(key => key !== current && key !== this.previous);
    if (!candidates.length) candidates = keys.filter(key => key !== current);
    if (!candidates.length) return keys[0];
    const weights = candidates.map(key => {
      const review = this.reviews.get(key);
      // Age restores neglected tests, including ones that have become easy.
      return (review?.weight ?? 1) + Math.max(0, this.turn - (review?.seen ?? 0)) / keys.length;
    });
    let pick = random() * weights.reduce((sum, weight) => sum + weight, 0);
    const index = weights.findIndex(weight => (pick -= weight) < 0);
    const next = candidates[index < 0 ? candidates.length - 1 : index];
    this.turn++;
    const review = this.reviews.get(next) ?? { weight: 1, seen: this.turn };
    review.seen = this.turn;
    this.reviews.set(next, review);
    this.previous = current;
    return next;
  }
}
