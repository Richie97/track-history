// The Worker-rendered pages of the sign-in-elsewhere flows: the MCP consent
// page (routes/oauth.ts) and the device pairing page (routes/device.ts). Plain
// HTML on the app's own stylesheet, with a CSP that allows no script and no
// framing, never cached.
import type { Ctx } from "../types";

export const esc = (s: string) =>
  s.replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]!);

const CSP = [
  "default-src 'none'",
  "style-src 'self' https://fonts.googleapis.com",
  "font-src https://fonts.gstatic.com",
  "img-src 'self'",
  "base-uri 'none'",
  "frame-ancestors 'none'",
].join("; ");

export function page(c: Ctx, title: string, body: string, status: 200 | 400 = 200) {
  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<meta name="robots" content="noindex" />
<title>${esc(title)} · Track Evolution</title>
<link rel="stylesheet" href="/style.css" />
<link rel="icon" href="/favicon.svg" type="image/svg+xml" />
</head>
<body>
<div class="login-wrap"><div class="login-card consent-card">
<div class="flag"><img src="/favicon.svg" alt="" width="56" height="56" /></div>
${body}
</div></div>
</body>
</html>`;
  c.header("Content-Security-Policy", CSP);
  c.header("X-Frame-Options", "DENY");
  c.header("Cache-Control", "no-store");
  c.header("Referrer-Policy", "no-referrer");
  return c.html(html, status);
}

