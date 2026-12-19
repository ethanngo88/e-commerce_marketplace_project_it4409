"use client";

import { useMutation } from "@tanstack/react-query";
import { Camera, Loader2, Trash2 } from "lucide-react";
import { useRef, useState, type ChangeEvent } from "react";
import { UserAvatar } from "@/components/user/user-avatar";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/contexts/auth-context";
import { api, ApiError } from "@/lib/api";
import { cn } from "@/lib/utils";
import type { AuthUserProfile } from "@/types/shop";

/** Khớp kiểm tra phía API (`validateImageFile`): JPEG/PNG/WebP, tối đa 5 MB. */
const ACCEPTED_TYPES = ["image/jpeg", "image/png", "image/webp"];
const MAX_AVATAR_BYTES = 5 * 1024 * 1024;

type Feedback = { type: "success" | "error"; text: string } | null;

/** Đổi hoặc gỡ ảnh đại diện ở trang Hồ sơ cá nhân. */
export function AvatarUploader() {
  const { user, refreshUser } = useAuth();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [feedback, setFeedback] = useState<Feedback>(null);

  const uploadMutation = useMutation({
    mutationFn: (file: File) => {
      const formData = new FormData();
      formData.append("file", file);
      return api.post<AuthUserProfile>("/users/me/avatar", formData);
    },
    onSuccess: async () => {
      await refreshUser();
      setFeedback({ type: "success", text: "Đã cập nhật ảnh đại diện." });
    },
    onError: (err) => {
      setFeedback({
        type: "error",
        text:
          err instanceof ApiError ? err.message : "Không thể tải ảnh lên.",
      });
    },
  });

  const removeMutation = useMutation({
    mutationFn: () => api.delete<AuthUserProfile>("/users/me/avatar"),
    onSuccess: async () => {
      await refreshUser();
      setFeedback({ type: "success", text: "Đã gỡ ảnh đại diện." });
    },
    onError: (err) => {
      setFeedback({
        type: "error",
        text: err instanceof ApiError ? err.message : "Không thể gỡ ảnh.",
      });
    },
  });

  const busy = uploadMutation.isPending || removeMutation.isPending;

  function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    // Cho phép chọn lại cùng một file sau khi lỗi.
    event.target.value = "";
    if (!file) return;
    if (!ACCEPTED_TYPES.includes(file.type)) {
      setFeedback({
        type: "error",
        text: "Chỉ chấp nhận ảnh JPEG, PNG hoặc WebP.",
      });
      return;
    }
    if (file.size > MAX_AVATAR_BYTES) {
      setFeedback({ type: "error", text: "Ảnh tối đa 5MB." });
      return;
    }
    setFeedback(null);
    uploadMutation.mutate(file);
  }

  if (!user) return null;

  return (
    <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
      <div className="relative">
        <UserAvatar src={user.avatarUrl} name={user.fullName} size={88} />
        {busy ? (
          <span className="absolute inset-0 flex items-center justify-center rounded-full bg-background/70">
            <Loader2 className="size-5 animate-spin" />
          </span>
        ) : null}
      </div>
      <div className="space-y-2">
        <div className="flex flex-wrap gap-2">
          <input
            ref={inputRef}
            type="file"
            accept={ACCEPTED_TYPES.join(",")}
            className="hidden"
            onChange={handleFileChange}
            data-testid="avatar-file-input"
          />
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={busy}
            onClick={() => inputRef.current?.click()}
            data-testid="avatar-change-button"
          >
            <Camera className="size-4" />
            {user.avatarUrl ? "Đổi ảnh" : "Tải ảnh lên"}
          </Button>
          {user.avatarUrl ? (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={busy}
              onClick={() => removeMutation.mutate()}
              data-testid="avatar-remove-button"
            >
              <Trash2 className="size-4" />
              Gỡ ảnh
            </Button>
          ) : null}
        </div>
        <p className="text-xs text-muted-foreground">
          JPEG, PNG hoặc WebP, tối đa 5MB. Ảnh được cắt vuông tự động.
        </p>
        {feedback ? (
          <p
            role="status"
            className={cn(
              "text-xs",
              feedback.type === "success"
                ? "text-emerald-700"
                : "text-destructive",
            )}
          >
            {feedback.text}
          </p>
        ) : null}
      </div>
    </div>
  );
}
