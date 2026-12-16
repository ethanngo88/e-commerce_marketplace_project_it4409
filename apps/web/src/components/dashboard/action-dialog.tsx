"use client";

import { useEffect, type ReactNode } from "react";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";

export interface ActionDialogProps {
  open: boolean;
  title: string;
  description?: string;
  onClose: () => void;
  children?: ReactNode;
  footer?: ReactNode;
}

/**
 * Hộp thoại thao tác dùng chung cho các form tạo/sửa/xác nhận lý do trên dashboard.
 */
export function ActionDialog({
  open,
  title,
  description,
  onClose,
  children,
  footer,
}: ActionDialogProps) {
  useEffect(() => {
    if (!open) return;
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [open, onClose]);

  if (!open) {
    return null;
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="action-dialog-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg rounded-xl border bg-card p-5 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="space-y-1">
            <h2
              id="action-dialog-title"
              className="text-base font-semibold tracking-tight"
            >
              {title}
            </h2>
            {description ? (
              <p className="text-sm text-muted-foreground">{description}</p>
            ) : null}
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label="Đóng hộp thoại"
            onClick={onClose}
          >
            <X className="size-4" />
          </Button>
        </div>

        {children ? <div className="mt-4">{children}</div> : null}

        {footer ? (
          <div className="mt-5 flex flex-wrap justify-end gap-2 border-t pt-4">
            {footer}
          </div>
        ) : null}
      </div>
    </div>
  );
}
