/** Seat availability as shown on cards and the details page. */
export function seatsLabel(seatsAvailable: number): string {
  if (seatsAvailable === 0) return 'Sold out';
  if (seatsAvailable === 1) return 'Only 1 seat left';
  if (seatsAvailable <= 10) return `Only ${seatsAvailable} seats left`;
  return `${seatsAvailable.toLocaleString()} seats left`;
}
