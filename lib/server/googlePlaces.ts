export type GooglePlaceDetails = {
  placeId: string;
  displayName: string;
  formattedAddress: string;
  latitude: number;
  longitude: number;
  countryCode: string;
  localityText: string;
  adminAreaText: string;
};

export function getGooglePlacesApiKey(): string | null {
  const key = process.env.GOOGLE_MAPS_PLACES_API_KEY || process.env.GOOGLE_MAPS_API_KEY;
  return typeof key === "string" && key.trim() ? key.trim() : null;
}

export function validSessionToken(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const token = value.trim();
  return /^[A-Za-z0-9_-]{1,36}$/.test(token) ? token : null;
}

export async function getGooglePlaceDetails(placeIdInput: string, sessionToken?: string | null): Promise<GooglePlaceDetails> {
  const apiKey = getGooglePlacesApiKey();
  if (!apiKey) throw new Error("Google Places server key is missing. Set GOOGLE_MAPS_PLACES_API_KEY in the server environment and restart the app.");
  const placeId = placeIdInput.trim();
  if (!placeId || placeId.length > 512) throw new Error("A valid Google place ID is required.");

  const url = new URL(`https://places.googleapis.com/v1/places/${encodeURIComponent(placeId)}`);
  url.searchParams.set("languageCode", "en");
  url.searchParams.set("regionCode", "NG");
  if (sessionToken) url.searchParams.set("sessionToken", sessionToken);

  const response = await fetch(url.toString(), {
    method: "GET",
    cache: "no-store",
    headers: {
      "X-Goog-Api-Key": apiKey,
¶»§q«^