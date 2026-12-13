"use client";

import Image from "next/image";
import rofLogo from "@/assets/logo/Nexora emblem.png";
import { cn } from "@/lib/utils";

export function SkeletonBlock({
  className,
}: {
  className?: string;
}) {
  return <div className={cn("animate-pulse rounded-[24px] bg-slate-200/70", className)} />;
}

export function LogoLoader({
  className,
  imageClassName,
}: {
  className?: string;
  imageClassName?: string;
}) {
  return (
    <div className={cn("flex items-center justify-center", className)}>
      <Image
        src={rofLogo}
        alt="Nexora Store"
        className={cn("h-14 w-auto animate-pulse", imageClassName)}
        sizes="160px"
        priority
      />
    </div>
  );
}
