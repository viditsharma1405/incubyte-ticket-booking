/** "Wankhede Stadium, Mumbai": the city tells apart venues with the same name (ADR-019). */
export function venueLabel({ venue, city }: { venue: string; city: string }): string {
  return `${venue}, ${city}`;
}
