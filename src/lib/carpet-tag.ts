export function carpetTagUrl(origin: string, trackingNumber: string): string {
  const url = new URL("/carpet-cleaning", origin);
  url.searchParams.set("tag", trackingNumber);
  return url.toString();
}
