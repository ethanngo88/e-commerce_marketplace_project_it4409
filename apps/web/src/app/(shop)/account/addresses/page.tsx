"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { MapPin, Pencil, Plus, Trash2 } from "lucide-react";
import { useState, type FormEvent } from "react";
import { ActionDialog } from "@/components/dashboard/action-dialog";
import { AccountShell } from "@/components/shop/account-shell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { api, ApiError } from "@/lib/api";
import type { Address } from "@/types/shop";

const EMPTY_FORM = {
  recipientName: "",
  phone: "",
  province: "",
  district: "",
  ward: "",
  street: "",
  isDefault: false,
};

function AddressesManager() {
  const queryClient = useQueryClient();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<Address | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [formError, setFormError] = useState<string | null>(null);
  const [pageError, setPageError] = useState<string | null>(null);

  const addressesQuery = useQuery({
    queryKey: ["addresses"],
    queryFn: ({ signal }) =>
      api.get<Address[]>("/users/me/addresses", { signal }),
  });

  const saveMutation = useMutation({
    mutationFn: async (payload: typeof EMPTY_FORM) => {
      if (editing) {
        return api.patch<Address>(`/users/me/addresses/${editing.id}`, payload);
      }
      return api.post<Address>("/users/me/addresses", payload);
    },
    onSuccess: () => {
      setDialogOpen(false);
      setEditing(null);
      setFormError(null);
      void queryClient.invalidateQueries({ queryKey: ["addresses"] });
    },
    onError: (err) => {
      setFormError(
        err instanceof ApiError ? err.message : "Không thể lưu địa chỉ",
      );
    },
  });

  const setDefaultMutation = useMutation({
    mutationFn: (id: string) =>
      api.patch<Address>(`/users/me/addresses/${id}`, { isDefault: true }),
    onSuccess: () => {
      setPageError(null);
      void queryClient.invalidateQueries({ queryKey: ["addresses"] });
    },
    onError: (err) => {
      setPageError(
        err instanceof ApiError ? err.message : "Không thể đặt mặc định",
      );
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => api.delete(`/users/me/addresses/${id}`),
    onSuccess: () => {
      setPageError(null);
      void queryClient.invalidateQueries({ queryKey: ["addresses"] });
    },
    onError: (err) => {
      setPageError(
        err instanceof ApiError ? err.message : "Không thể xóa địa chỉ",
      );
    },
  });

  function openCreate() {
    setEditing(null);
    setForm(EMPTY_FORM);
    setFormError(null);
    setDialogOpen(true);
  }

  function openEdit(address: Address) {
    setEditing(address);
    setForm({
      recipientName: address.recipientName,
      phone: address.phone,
      province: address.province,
      district: address.district,
      ward: address.ward,
      street: address.street,
      isDefault: address.isDefault,
    });
    setFormError(null);
    setDialogOpen(true);
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);

    if (form.recipientName.trim().length < 2) {
      setFormError("Tên người nhận phải dài ít nhất 2 ký tự");
      return;
    }
    if (!/^0\d{9}$/.test(form.phone.trim())) {
      setFormError("Số điện thoại phải gồm 10 chữ số và bắt đầu bằng 0");
      return;
    }
    if (
      !form.province.trim() ||
      !form.district.trim() ||
      !form.ward.trim() ||
      !form.street.trim()
    ) {
      setFormError("Vui lòng nhập đầy đủ địa chỉ");
      return;
    }

    saveMutation.mutate({
      recipientName: form.recipientName.trim(),
      phone: form.phone.trim(),
      province: form.province.trim(),
      district: form.district.trim(),
      ward: form.ward.trim(),
      street: form.street.trim(),
      isDefault: form.isDefault,
    });
  }

  const addresses = addressesQuery.data ?? [];

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-2">
        <CardTitle>Sổ địa chỉ</CardTitle>
        <Button
          type="button"
          size="sm"
          onClick={openCreate}
          disabled={addresses.length >= 10}
          data-testid="addresses-add-button"
        >
          <Plus className="size-4" />
          Thêm địa chỉ
        </Button>
      </CardHeader>
      <CardContent className="space-y-4">
        {pageError ? (
          <div className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">
            {pageError}
          </div>
        ) : null}

        {addressesQuery.isLoading ? (
          <div className="space-y-3">
            <div className="h-20 animate-pulse rounded-xl bg-muted" />
            <div className="h-20 animate-pulse rounded-xl bg-muted" />
          </div>
        ) : addressesQuery.isError ? (
          <div className="flex flex-col items-center gap-3 py-10 text-center">
            <p className="text-sm text-destructive">
              {addressesQuery.error instanceof ApiError
                ? addressesQuery.error.message
                : "Không thể tải danh sách địa chỉ lúc này."}
            </p>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void addressesQuery.refetch()}
            >
              Thử lại
            </Button>
          </div>
        ) : addresses.length === 0 ? (
          <div className="flex flex-col items-center gap-2 py-10 text-center text-sm text-muted-foreground">
            <MapPin className="size-8 opacity-40" />
            <p>Bạn chưa lưu địa chỉ giao hàng nào.</p>
          </div>
        ) : (
          <div className="space-y-3">
            {addresses.map((addr) => (
              <div
                key={addr.id}
                className="flex flex-col justify-between gap-3 rounded-xl border p-4 sm:flex-row sm:items-center"
              >
                <div className="space-y-1 text-sm">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold">{addr.recipientName}</span>
                    <span className="text-muted-foreground">· {addr.phone}</span>
                    {addr.isDefault ? (
                      <Badge variant="secondary">Mặc định</Badge>
                    ) : null}
                  </div>
                  <p className="text-muted-foreground">
                    {addr.street}, {addr.ward}, {addr.district}, {addr.province}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {!addr.isDefault ? (
                    <Button
                      type="button"
                      variant="outline"
                      size="xs"
                      disabled={setDefaultMutation.isPending}
                      onClick={() => setDefaultMutation.mutate(addr.id)}
                    >
                      Đặt mặc định
                    </Button>
                  ) : null}
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    aria-label="Sửa địa chỉ"
                    onClick={() => openEdit(addr)}
                  >
                    <Pencil className="size-4" />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    aria-label="Xóa địa chỉ"
                    className="text-destructive hover:text-destructive"
                    disabled={deleteMutation.isPending}
                    onClick={() => deleteMutation.mutate(addr.id)}
                  >
                    <Trash2 className="size-4" />
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </CardContent>

      <ActionDialog
        open={dialogOpen}
        title={editing ? "Chỉnh sửa địa chỉ" : "Thêm địa chỉ mới"}
        onClose={() => setDialogOpen(false)}
      >
        <form onSubmit={handleSubmit} className="space-y-3">
          {formError ? (
            <p className="text-xs text-destructive">{formError}</p>
          ) : null}
          <div className="grid gap-3 sm:grid-cols-2">
            <Input
              placeholder="Họ tên người nhận"
              value={form.recipientName}
              onChange={(e) =>
                setForm((p) => ({ ...p, recipientName: e.target.value }))
              }
              required
            />
            <Input
              placeholder="Số điện thoại (10 số)"
              value={form.phone}
              onChange={(e) =>
                setForm((p) => ({ ...p, phone: e.target.value }))
              }
              required
            />
            <Input
              placeholder="Tỉnh / Thành phố"
              value={form.province}
              onChange={(e) =>
                setForm((p) => ({ ...p, province: e.target.value }))
              }
              required
            />
            <Input
              placeholder="Quận / Huyện"
              value={form.district}
              onChange={(e) =>
                setForm((p) => ({ ...p, district: e.target.value }))
              }
              required
            />
            <Input
              placeholder="Phường / Xã"
              value={form.ward}
              onChange={(e) =>
                setForm((p) => ({ ...p, ward: e.target.value }))
              }
              required
            />
            <Input
              placeholder="Số nhà, tên đường"
              value={form.street}
              onChange={(e) =>
                setForm((p) => ({ ...p, street: e.target.value }))
              }
              required
            />
          </div>
          <label className="flex cursor-pointer items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={form.isDefault}
              onChange={(e) =>
                setForm((p) => ({ ...p, isDefault: e.target.checked }))
              }
              className="size-4 accent-primary"
            />
            <span>Đặt làm địa chỉ mặc định</span>
          </label>
          <div className="flex justify-end gap-2 border-t pt-3">
            <Button
              type="button"
              variant="ghost"
              onClick={() => setDialogOpen(false)}
            >
              Hủy
            </Button>
            <Button type="submit" disabled={saveMutation.isPending}>
              {saveMutation.isPending ? "Đang lưu..." : "Lưu địa chỉ"}
            </Button>
          </div>
        </form>
      </ActionDialog>
    </Card>
  );
}

export default function AddressesPage() {
  return (
    <AccountShell>
      <AddressesManager />
    </AccountShell>
  );
}
