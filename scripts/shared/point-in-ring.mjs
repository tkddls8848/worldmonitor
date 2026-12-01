export function pointInRing(lon, lat, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [x, y] = ring[i];
    const [otherX, otherY] = ring[j];
    if ((y > lat) !== (otherY > lat) && lon < x + (otherX - x) * (lat - y) / (otherY - y)) inside = !inside;
  }
  return inside;
}
