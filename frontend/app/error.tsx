"use client";

import { useEffect } from "react";
import { AppErrorState } from "@/components/app-error-state";

export default function ErrorPage({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return <AppErrorState error={error} reset={reset} />;
}
