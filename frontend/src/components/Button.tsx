import Link from "next/link";
import type { AnchorHTMLAttributes, ButtonHTMLAttributes, ComponentProps } from "react";

import { buttonClass, type ButtonSize, type ButtonVariant } from "@/lib/theme";

type Look = { variant?: ButtonVariant; size?: ButtonSize };

/** The one button. Choose it by meaning (variant), never by writing colour or class strings in a page. */
export function Button({ variant = "secondary", size = "normal", className = "", type = "button", ...rest }: Look & ButtonHTMLAttributes<HTMLButtonElement>) {
  // eslint-disable-next-line react/button-has-type
  return <button type={type} className={buttonClass(variant, size, className)} {...rest} />;
}

/** A link that looks like a button, for moving to another page. */
export function LinkButton({ variant = "secondary", size = "normal", className = "", ...rest }: Look & ComponentProps<typeof Link>) {
  return <Link className={buttonClass(variant, size, className)} {...rest} />;
}

/** A plain <a> that looks like a button, for file downloads and other non-page addresses. */
export function AnchorButton({ variant = "secondary", size = "normal", className = "", ...rest }: Look & AnchorHTMLAttributes<HTMLAnchorElement>) {
  // eslint-disable-next-line jsx-a11y/anchor-has-content
  return <a className={buttonClass(variant, size, className)} {...rest} />;
}
