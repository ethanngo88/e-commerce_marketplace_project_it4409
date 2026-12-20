"use client";

import { Ticket, X } from "lucide-react";
import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatVnd } from "@/lib/format";
import { cn } from "@/lib/utils";
import {
  describeDiscount,
  describeMinOrder,
  normalizeVoucherCode,
  VOUCHER_CODE_PATTERN,
} from "@/lib/voucher";
import type { AppliedVoucher, AvailableVoucher } from "@/types/voucher";

export interface VoucherPickerProps {
  /** Dùng trong data-testid: "platform" hoặc slug cửa hàng. */
  testId: string;
  title: string;
  placeholder: string;
  applied: AppliedVoucher | null;
  options: AvailableVoucher[];
  /** Tạm tính dùng để so với "đơn tối thiểu" của từng mã. */
  subtotal: number;
  pending: boolean;
  error: string | null;
  onApply: (code: string) => void;
  onRemove: () => void;
}

/**
 * Chọn một mã giảm giá cho một chỗ áp mã (mã của sàn, hoặc mã của một cửa hàng):
 * chọn từ danh sách mã đang có, hoặc tự nhập mã.
 */
export function VoucherPicker({
  testId,
  title,
  placeholder,
  applied,
  options,
  subtotal,
  pending,
  error,
  onApply,
  onRemove,
}: VoucherPickerProps) {
  const [input, setInput] = useState("");
  const [inputError, setInputError] = useState<string | null>(null);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const code = normalizeVoucherCode(input);
    if (!VOUCHER_CODE_PATTERN.test(code)) {
      setInputError("Mã gồm 4–20 ký tự chữ không dấu hoặc số");
      return;
    }
    setInputError(null);
    setInput("");
    onApply(code);
  }

  const shownError = inputError ?? error;

  return (
    <div className="space-y-2.5" data-testid={`voucher-picker-${testId}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="flex items-center gap-1.5 text-sm font-medium">
          <Ticket className="size-4 text-primary" />
          {title}
        </p>
        {applied ? (
          <span
            className="inline-flex items-center gap-1.5 rounded-md border border-dashed border-primary/50 bg-primary/5 py-0.5 pr-1 pl-2 text-xs font-semibold text-primary"
            data-testid={`voucher-applied-${testId}`}
          >
            {applied.code}
            <span className="font-normal">−{formatVnd(applied.amount)}</span>
            <button
              type="button"
              onClick={onRemove}
              disabled={pending}
              className="rounded p-0.5 hover:bg-primary/10 disabled:opacity-50"
              aria-label={`Bỏ mã ${applied.code}`}
              data-testid={`voucher-remove-${testId}`}
            >
              <X className="size-3.5" />
            </button>
          </span>
        ) : null}
      </div>

      {options.length > 0 ? (
        <div className="flex flex-wrap gap-2">
          {options.map((option) => {
            const isApplied = applied?.code === option.code;
            const belowMinimum = subtotal < option.minOrderValue;
            return (
              <button
                key={option.id}
                type="button"
                disabled={pending || isApplied || belowMinimum}
                onClick={() => {
                  setInputError(null);
                  onApply(option.code);
                }}
                title={
                  belowMinimum
                    ? `Cần tạm tính từ ${formatVnd(option.minOrderValue)}`
                    : option.name
                }
                className={cn(
                  "rounded-lg border px-2.5 py-1.5 text-left text-xs transition-colors",
                  isApplied
                    ? "border-primary bg-primary/5"
                    : "hover:border-primary/60 hover:bg-muted/40",
                  "disabled:cursor-not-allowed",
                  belowMinimum && "opacity-50",
                )}
                data-testid={`voucher-option-${option.code}`}
              >
                <span className="block font-semibold">{option.code}</span>
                <span className="block text-muted-foreground">
                  {describeDiscount(option)} · {describeMinOrder(option)}
                </span>
              </button>
            );
          })}
        </div>
      ) : null}

      <form onSubmit={handleSubmit} className="flex gap-2">
        <Input
          value={input}
          onChange={(e) => {
            setInput(e.target.value);
            setInputError(null);
          }}
          placeholder={placeholder}
          maxLength={20}
          autoCapitalize="characters"
          className="h-8 uppercase placeholder:normal-case"
          aria-label={placeholder}
          data-testid={`voucher-input-${testId}`}
        />
        <Button
          type="submit"
          size="sm"
          variant="outline"
          disabled={pending || input.trim() === ""}
          data-testid={`voucher-apply-${testId}`}
        >
          {pending ? "Đang áp..." : "Áp dụng"}
        </Button>
      </form>

      {shownError ? (
        <p
          role="alert"
          className="text-xs text-destructive"
          data-testid={`voucher-error-${testId}`}
        >
          {shownError}
        </p>
      ) : null}
    </div>
  );
}
