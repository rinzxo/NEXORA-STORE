"use client";

import * as React from "react";
import { cn } from "@/lib/utils";

type ButtonVariant = "default" | "secondary" | "outline" | "ghost";
type ButtonSize = "sm" | "md" | "icon";

export function Button({
  className,
  variant = "default",
  size = "md",
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant;
  size?: ButtonSize;
}) {
  const variantClass = {
    default: "bg-red-600 text-white shadow-[0_14px_30px_rgba(220,38,38,0.28)] hover:bg-red-500",
    secondary: "bg-red-600/15 text-red-400 hover:bg-red-600/25 hover:text-red-300",
    outline: "border border-white/10 bg-[#141418] text-zinc-200 hover:border-red-500/40 hover:bg-red-600/10 hover:text-white",
    ghost: "text-zinc-300 hover:bg-white/5 hover:text-white",
  }[variant];
  const sizeClass = {
    sm: "min-h-[44px] px-4 text-xs",
    md: "min-h-[48px] px-5 py-3 text-sm",
    icon: "h-11 w-11 px-0",
  }[size];

  return (
    <button
      className={cn(
        "inline-flex shrink-0 items-center justify-center gap-2 rounded-full font-bold transition disabled:pointer-events-none disabled:opacity-50",
        variantClass,
        sizeClass,
        className,
      )}
      {...props}
    />
  );
}

export function Card({
  as,
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement> & {
  as?: "article" | "div";
}) {
  const Component = as ?? "div";

  return (
    <Component
      className={cn(
        "rounded-[24px] border border-white/10 bg-[#131317] text-zinc-100 shadow-[0_12px_30px_rgba(0,0,0,0.4)]",
        className,
      )}
      {...props}
    />
  );
}

export function Badge({
  className,
  ...props
}: React.HTMLAttributes<HTMLSpanElement>) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full bg-red-600/15 px-3 py-1 text-xs font-bold text-red-400",
        className,
      )}
      {...props}
    />
  );
}

export function Input({
  className,
  ...props
}: React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      className={cn(
        "h-11 w-full rounded-xl border border-white/10 bg-[#111115] px-4 text-sm font-medium text-zinc-100 transition placeholder:text-zinc-400 focus:border-red-500/60 focus:ring-4 focus:ring-red-600/15",
        className,
      )}
      {...props}
    />
  );
}
