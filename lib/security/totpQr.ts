export function toTotpQrImageSrc(value: unknown): string {
  if (typeof value !== "string") return "";

  const input = value.trim();
  if (!input) return "";

  // The Auth client can return either the SVG markup or an image data URL.
  // Preserve an existing data URL so it is never double-wrapped.
  if (/^data:image\/svg\+xml(?:;[^,]*)?,/i.test(input)) {
    return input;
  }

  let svg = input;
  if (/^%3c(?:\?xml|svg)/i.test(svg)) {
    try {
      svg = decodeURIComponent(svg);
    } catch {
      return "";
    }
  }

  // Refuse arbitrary strings rather than rendering an invalid image source.
  if (!/^<svg\b/i.test(svg) && !/^<\?xml[\s\S]*?<svg\b/i.test(svg)) {
    return "";
  }

  return "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
}
