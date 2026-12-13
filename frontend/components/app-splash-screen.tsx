"use client";

import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import rofLogoColor from "@/assets/logo/Nexora emblem.png";
const MIN_SPLASH_DURATION = 900;
const MAX_SPLASH_DURATION = 2600;

export function AppSplashScreen() {
  const [isVisible, setIsVisible] = useState(true);
  const startTimeRef = useRef(Date.now());
  const hideTimeoutRef = useRef<number | null>(null);

  useEffect(() => {
    const clearHideTimeout = () => {
      if (hideTimeoutRef.current) {
        window.clearTimeout(hideTimeoutRef.current);
        hideTimeoutRef.current = null;
      }
    };

    const finishSplash = () => {
      clearHideTimeout();
      const elapsed = Date.now() - startTimeRef.current;
      const remainingDelay = Math.max(MIN_SPLASH_DURATION - elapsed, 0);

      hideTimeoutRef.current = window.setTimeout(() => {
        setIsVisible(false);
        hideTimeoutRef.current = null;
      }, remainingDelay);
    };

    if (document.readyState === "complete") {
      finishSplash();
    } else {
      window.addEventListener("load", finishSplash, { once: true });
      hideTimeoutRef.current = window.setTimeout(finishSplash, MAX_SPLASH_DURATION);
    }

    return () => {
      window.removeEventListener("load", finishSplash);
      clearHideTimeout();
    };
  }, []);

  if (!isVisible) {
    return null;
  }

  return (
    <div
      aria-hidden="true"
      className="app-splash-screen fixed inset-0 z-[120] flex items-center justify-center overflow-hidden"
    >
      <div className="app-splash-screen__glow" />
      <Image
        src={rofLogoColor}
        alt="Nexora Store"
        loading="eager"
        className="app-splash-screen__logo"
        sizes="160px"
      />
    </div>
  );
}
