"use client";

import { RouteError } from "@/components/layout/route-error";

export default function AdminError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <RouteError
      error={error}
      reset={reset}
      area="Trang quản trị"
      homeHref="/admin"
      homeLabel="Về tổng quan"
    />
  );
}
