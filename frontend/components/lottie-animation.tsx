"use client";

import { LogoLoader } from "@/components/loading-ui";
import { cn } from "@/lib/utils";

interface LottieAnimationProps {
  url: string;
  className?: string;
  loop?: boolean;
}

export function LottieAnimation({ url: _url, className, loop: _loop = true }: LottieAnimationProps) {
  void _url;
  void _loop;

  return <LogoLoader className={cn("min-h-0 min-w-0", className)} imageClassName="h-full w-auto max-h-full" />;
}
