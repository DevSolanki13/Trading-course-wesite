import Link from "next/link";
import type { ComponentProps } from "react";

export function PaymentLink({ href, ...props }: ComponentProps<"a"> & { href: string }) {
  if (href.startsWith("/checkout/")) {
    // Checkout needs a new document so the browser applies its payment-specific CSP.
    return <a href={href} {...props} />;
  }
  return <Link href={href} {...props} />;
}
