/** Request-specific script trust. Inline styles support React/Radix positioning. */
export function contentSecurityPolicy(
  nonce: string,
  development = false,
  _sandboxPayments = false,
  razorpayPayments = false,
  localDemo = false,
) {
  void _sandboxPayments;
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${development ? " 'unsafe-eval'" : ""} https://player.vdocipher.com${razorpayPayments ? " https://checkout.razorpay.com" : ""}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https:",
    "font-src 'self'",
    `connect-src 'self' https://*.amazonaws.com https://video.bunnycdn.com${razorpayPayments ? " https://api.razorpay.com https://checkout.razorpay.com https://lumberjack.razorpay.com" : ""}${development ? " ws: wss:" : ""}`,
    `frame-src https://player.vdocipher.com https://iframe.mediadelivery.net${razorpayPayments ? " https://api.razorpay.com https://checkout.razorpay.com" : ""}`,
    `media-src 'self' blob:${localDemo ? " https://interactive-examples.mdn.mozilla.net" : ""}`,
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join("; ");
}
