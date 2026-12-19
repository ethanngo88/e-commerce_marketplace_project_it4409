"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Megaphone, Send } from "lucide-react";
import { useState, type FormEvent } from "react";
import { ActionDialog } from "@/components/dashboard/action-dialog";
import {
  DataTable,
  type DataTableColumn,
} from "@/components/dashboard/data-table";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  AUDIENCE_LABEL,
  SELECT_CLASS,
  TEXTAREA_CLASS,
} from "@/lib/admin-labels";
import { api, ApiError } from "@/lib/api";
import { formatDateTime, formatNumber } from "@/lib/format";
import { getSafeRedirect } from "@/lib/safe-redirect";
import type { AnnouncementAudience, AnnouncementItem } from "@/types/admin";

const TITLE_MAX = 120;
const BODY_MAX = 1000;

interface FormState {
  title: string;
  body: string;
  audience: AnnouncementAudience;
  link: string;
}

const EMPTY_FORM: FormState = {
  title: "",
  body: "",
  audience: "ALL",
  link: "",
};

export default function AdminAnnouncementsPage() {
  const queryClient = useQueryClient();
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [formError, setFormError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [page, setPage] = useState(1);
  const [feedback, setFeedback] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  const historyQuery = useQuery({
    queryKey: ["admin", "announcements", { page }],
    queryFn: ({ signal }) =>
      api.getPage<AnnouncementItem>("/admin/announcements", {
        query: { page, limit: 10 },
        signal,
      }),
  });

  const sendMutation = useMutation({
    mutationFn: (input: FormState) =>
      api.post<AnnouncementItem>("/admin/announcements", {
        title: input.title.trim(),
        body: input.body.trim(),
        audience: input.audience,
        link: input.link.trim() || undefined,
      }),
    onSuccess: (sent) => {
      setConfirming(false);
      setForm(EMPTY_FORM);
      setFeedback({
        type: "success",
        text: `Đã gửi "${sent.title}" tới ${formatNumber(sent.recipientCount)} người dùng.`,
      });
      setPage(1);
      void queryClient.invalidateQueries({
        queryKey: ["admin", "announcements"],
      });
    },
    onError: (err) => {
      setConfirming(false);
      setFeedback({
        type: "error",
        text:
          err instanceof ApiError
            ? err.message
            : "Không gửi được thông báo, vui lòng thử lại",
      });
    },
  });

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) =>
    setForm((current) => ({ ...current, [key]: value }));

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFeedback(null);
    if (!form.title.trim() || !form.body.trim()) {
      setFormError("Vui lòng nhập tiêu đề và nội dung");
      return;
    }
    const link = form.link.trim();
    if (link && getSafeRedirect(link, "") !== link) {
      setFormError(
        'Đường dẫn phải là đường dẫn nội bộ bắt đầu bằng "/", ví dụ /products',
      );
      return;
    }
    setFormError(null);
    setConfirming(true);
  }

  const columns: DataTableColumn<AnnouncementItem>[] = [
    {
      key: "createdAt",
      header: "Thời gian",
      cell: (row) => (
        <span className="whitespace-nowrap text-xs text-muted-foreground">
          {formatDateTime(row.createdAt)}
        </span>
      ),
    },
    {
      key: "content",
      header: "Nội dung",
      cell: (row) => (
        <div className="max-w-md space-y-0.5">
          <p className="font-medium">{row.title}</p>
          <p className="line-clamp-2 text-xs whitespace-pre-line text-muted-foreground">
            {row.body}
          </p>
          {row.link ? (
            <p className="font-mono text-[11px] text-muted-foreground">
              → {row.link}
            </p>
          ) : null}
        </div>
      ),
    },
    {
      key: "audience",
      header: "Gửi tới",
      cell: (row) => (
        <div className="text-xs">
          <p>{AUDIENCE_LABEL[row.audience]}</p>
          <p className="text-muted-foreground">
            {formatNumber(row.recipientCount)} người nhận
          </p>
        </div>
      ),
    },
    {
      key: "admin",
      header: "Người gửi",
      cell: (row) => <span className="text-xs">{row.admin.fullName}</span>,
    },
  ];

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">
          Thông báo hệ thống
        </h1>
        <p className="text-sm text-muted-foreground">
          Gửi thông báo tới chuông thông báo của người dùng, ví dụ lịch bảo trì
          hay chương trình khuyến mãi. Tài khoản bị khóa và tài khoản quản trị
          không nhận.
        </p>
      </div>

      {feedback ? (
        <div
          role="status"
          data-testid="announcement-feedback"
          className={
            feedback.type === "error"
              ? "rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-2.5 text-sm text-destructive"
              : "rounded-lg border border-emerald-300 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-300"
          }
        >
          {feedback.text}
        </div>
      ) : null}

      <form
        onSubmit={handleSubmit}
        className="space-y-3 rounded-xl border bg-card p-4"
        noValidate
      >
        <div className="flex items-center gap-2 text-sm font-semibold">
          <Megaphone className="size-4 text-primary" />
          Soạn thông báo
        </div>
        <div className="grid gap-3 md:grid-cols-[1fr_16rem]">
          <label className="space-y-1 text-sm">
            <span className="font-medium">Tiêu đề</span>
            <Input
              value={form.title}
              maxLength={TITLE_MAX}
              onChange={(e) => set("title", e.target.value)}
              placeholder="VD: Bảo trì hệ thống 23:00 – 23:30 tối nay"
              data-testid="announcement-title"
            />
          </label>
          <label className="space-y-1 text-sm">
            <span className="font-medium">Gửi tới</span>
            <select
              value={form.audience}
              onChange={(e) =>
                set("audience", e.target.value as AnnouncementAudience)
              }
              className={SELECT_CLASS}
              data-testid="announcement-audience"
            >
              {(Object.keys(AUDIENCE_LABEL) as AnnouncementAudience[]).map(
                (value) => (
                  <option key={value} value={value}>
                    {AUDIENCE_LABEL[value]}
                  </option>
                ),
              )}
            </select>
          </label>
        </div>
        <label className="block space-y-1 text-sm">
          <span className="flex justify-between font-medium">
            Nội dung
            <span className="text-xs font-normal text-muted-foreground">
              {form.body.length}/{BODY_MAX}
            </span>
          </span>
          <textarea
            rows={4}
            value={form.body}
            maxLength={BODY_MAX}
            onChange={(e) => set("body", e.target.value)}
            className={TEXTAREA_CLASS}
            data-testid="announcement-body"
          />
        </label>
        <label className="block space-y-1 text-sm">
          <span className="font-medium">
            Đường dẫn khi bấm vào{" "}
            <span className="font-normal text-muted-foreground">
              (tùy chọn, đường dẫn trong website)
            </span>
          </span>
          <Input
            value={form.link}
            maxLength={300}
            onChange={(e) => set("link", e.target.value)}
            placeholder="/products?categorySlug=sach"
            className="font-mono"
            data-testid="announcement-link"
          />
        </label>
        {formError ? (
          <p className="text-sm text-destructive" role="alert">
            {formError}
          </p>
        ) : null}
        <div className="flex justify-end">
          <Button type="submit" data-testid="announcement-submit">
            <Send className="size-3.5" />
            Gửi thông báo
          </Button>
        </div>
      </form>

      <section className="space-y-2">
        <h2 className="text-base font-semibold">Đã gửi</h2>
        <DataTable
          columns={columns}
          rows={historyQuery.data?.data ?? []}
          rowKey={(row) => row.id}
          isLoading={historyQuery.isLoading}
          errorMessage={
            historyQuery.error instanceof ApiError
              ? historyQuery.error.message
              : historyQuery.isError
                ? "Không tải được lịch sử thông báo"
                : null
          }
          emptyMessage="Chưa gửi thông báo nào."
          meta={historyQuery.data?.meta}
          onPageChange={setPage}
        />
      </section>

      <ActionDialog
        open={confirming}
        title="Gửi thông báo?"
        description={`Thông báo sẽ tới: ${AUDIENCE_LABEL[form.audience]}. Đã gửi thì không thu hồi được.`}
        onClose={() => {
          if (!sendMutation.isPending) setConfirming(false);
        }}
        footer={
          <>
            <Button
              type="button"
              variant="outline"
              disabled={sendMutation.isPending}
              onClick={() => setConfirming(false)}
            >
              Hủy
            </Button>
            <Button
              type="button"
              disabled={sendMutation.isPending}
              onClick={() => sendMutation.mutate(form)}
              data-testid="announcement-confirm"
            >
              {sendMutation.isPending ? "Đang gửi..." : "Gửi ngay"}
            </Button>
          </>
        }
      >
        <div className="rounded-lg border bg-muted/40 p-3 text-sm">
          <p className="font-semibold">{form.title.trim()}</p>
          <p className="mt-1 whitespace-pre-line text-muted-foreground">
            {form.body.trim()}
          </p>
        </div>
      </ActionDialog>
    </div>
  );
}
