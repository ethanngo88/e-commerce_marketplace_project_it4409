import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/** Kết quả của một thao tác, hiện ngay trên trang. */
export interface Feedback {
  type: "success" | "error" | "warning";
  text: string;
}

const STYLES: Record<Feedback["type"], string> = {
  success:
    "border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-300",
  error: "border-destructive/30 bg-destructive/10 text-destructive",
  warning: "border-amber-300 bg-amber-50 text-amber-900",
};

export function FeedbackBanner({
  feedback,
  children,
  testId,
}: {
  feedback: Feedback | null;
  /** Nút hoặc liên kết đi kèm thông báo. */
  children?: ReactNode;
  testId?: string;
}) {
  if (!feedback) {
    return null;
  }
  return (
    <div
      role="status"
      data-testid={testId}
      className={cn(
        "flex flex-wrap items-center justify-between gap-2 rounded-lg border px-4 py-2.5 text-sm",
        STYLES[feedback.type],
      )}
    >
      <span>{feedback.text}</span>
      {children}
    </div>
  );
}
