/** Large cities, to a tenth of a degree: enough to say in words which area a position is in. */
const CITIES: readonly [name: string, lat: number, lon: number][] = [
  ['Madrid', 40.4, -3.7],
  ['Barcelona', 41.4, 2.2],
  ['Lisbon', 38.7, -9.1],
  ['Paris', 48.9, 2.4],
  ['London', 51.5, -0.1],
  ['Dublin', 53.3, -6.3],
  ['Berlin', 52.5, 13.4],
  ['Munich', 48.1, 11.6],
  ['Rome', 41.9, 12.5],
  ['Milan', 45.5, 9.2],
  ['Naples', 40.9, 14.3],
  ['Vienna', 48.2, 16.4],
  ['Warsaw', 52.2, 21],
  ['Stockholm', 59.3, 18.1],
  ['Athens', 38, 23.7],
  ['Istanbul', 41, 29],
  ['Casablanca', 33.6, -7.6],
  ['Algiers', 36.8, 3.1],
  ['Cairo', 30, 31.2],
  ['New York', 40.7, -74],
  ['Los Angeles', 34.1, -118.2],
  ['Tokyo', 35.7, 139.7],
  ['Sydney', -33.9, 151.2],
];

/** The nearest of the cities above and how far it is, rounded to 10 km. */
export function nearestCity(lat: number, lon: number): { name: string; km: number } {
  const rad = Math.PI / 180;
  const distances = CITIES.map(([name, a, b]) => {
    const cos =
      Math.sin(lat * rad) * Math.sin(a * rad) +
      Math.cos(lat * rad) * Math.cos(a * rad) * Math.cos((lon - b) * rad);
    return { name, km: Math.round((6371 * Math.acos(Math.min(cos, 1))) / 10) * 10 };
  });
  return distances.reduce((best, d) => (d.km < best.km ? d : best));
}
