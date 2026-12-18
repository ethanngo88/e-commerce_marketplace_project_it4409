"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Heart, Loader2 } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/contexts/auth-context";
import { api, ApiError } from "@/lib/api";
import { formatNumber } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { FollowStatus } from "@/types/social";

export function followStatusKey(storeSlug: string) {
  return ["follows", "status", storeSlug] as const;
}

/**
 * Trạng thái theo dõi của khách đang đăng nhập với một cửa hàng. Dùng chung giữa
 * nút Theo dõi và nút Chat (để ẩn cả hai trên cửa hàng của chính Seller).
 */
export function useFollowStatus(storeSlug: string) {
  const { isAuthenticated, hasRole } = useAuth();
  return useQuery({
    queryKey: followStatusKey(storeSlug),
    queryFn: ({ signal }) =>
      api.get<FollowStatus>(
        `/follows/stores/${encodeURIComponent(storeSlug)}`,
        { signal },
      ),
    enabled: Boolean(storeSlug) && isAuthenticated && hasRole("CUSTOMER"),
    staleTime: 30_000,
  });
}

interface FollowStoreButtonProps {
  storeSlug: string;
  /** Số người theo dõi lúc render phía server, dùng khi khách chưa đăng nhập. */
  initialFollowerCount?: number;
  showCount?: boolean;
  size?: "sm" | "default";
  className?: string;
}

export function FollowStoreButton({
  storeSlug,
  initialFollowerCount,
  showCount = false,
  size = "sm",
  className,
}: FollowStoreButtonProps) {
  const router = useRouter();
  const pathname = usePathname();
  const queryClient = useQueryClient();
  const { isAuthenticated, status: authStatus } = useAuth();
  const [error, setError] = useState<string | null>(null);

  const statusQuery = useFollowStatus(storeSlug);
  const status = statusQuery.data;

  const toggleMutation = useMutation({
    mutationFn: (follow: boolean) => {
      const path = `/follows/stores/${encodeURIComponent(storeSlug)}`;
      return follow ? api.put<FollowStatus>(path) : api.delete<FollowStatus>(path);
    },
    onSuccess: (next) => {
      setError(null);
      queryClient.setQueryData(followStatusKey(storeSlug), next);
      void queryClient.invalidateQueries({ queryKey: ["follows", "stores"] });
      void queryClient.invalidateQueries({ queryKey: ["follows", "products"] });
    },
    onError: (err) => {
      setError(
        err instanceof ApiError ? err.message : "Không thể cập nhật lúc này.",
      );
    },
  });

  if (status?.isOwnStore) {
    return null;
  }

  const following = status?.following ?? false;
  const followerCount = status?.followerCount ?? initialFollowerCount;

  function handleClick() {
    if (!isAuthenticated) {
      router.push(`/login?redirect=${encodeURIComponent(pathname)}`);
      return;
    }
    toggleMutation.mutate(!following);
  }

  return (
    <div className={cn("flex flex-col items-start gap-1", className)}>
      <div className="flex items-center gap-2">
        <Button
          type="button"
          size={size}
          variant={following ? "outline" : "default"}
          onClick={handleClick}
          disabled={
            authStatus === "loading" ||
            toggleMutation.isPending ||
            (isAuthenticated && statusQuery.isLoading)
          }
          aria-pressed={following}
          data-testid="follow-store-button"
        >
          {toggleMutation.isPending ? (
            <Loader2 className="size-4 animate-spin" />
          ) : (
            <Heart className={cn("size-4", following && "fill-current")} />
          )}
          {following ? "Đang theo dõi" : "Theo dõi"}
        </Button>
        {showCount && typeof followerCount === "number" ? (
          <span
            className="text-xs text-muted-foreground"
            data-testid="store-follower-count"
          >
            {formatNumber(followerCount)} người theo dõi
          </span>
        ) : null}
      </div>
      {error ? <p className="text-xs text-destructive">{error}</p> : null}
    </div>
  );
}
