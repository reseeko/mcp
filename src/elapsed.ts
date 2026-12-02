/** Display precision only; structured elapsed measurements stay unmodified. */
export function formatElapsedSeconds(seconds: number): string {
  return seconds.toFixed(3).replace(/\.?0+$/, '');
}
