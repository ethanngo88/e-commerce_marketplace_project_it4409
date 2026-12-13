"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Pencil, Search } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useState, type FormEvent } from "react";
import { ActionDialog } from "@/components/dashboard/action-dialog";
import {
  DataTable,
  type DataTableColumn,
} from "@/components/dashboard/data-table";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { api, ApiError } from "@/lib/api";
import { formatNumber } from "@/lib/format";
import type {
  SellerInventoryItem,
  SellerInventoryUpdateResponse,
} from "@/types/seller";

/** Số nguyên không âm từ ô nhập; ô trống hoặc có ký tự khác chữ số trả `null`. */
function parseWholeNumber(raw: string): number | null {
  const value = raw.trim();
  return /^\d+$/.test(value) ? Number(value) : null;
}

function SellerInventoryContent() {
  const searchParams = useSearchParams();
  const queryClient = useQueryClient();

  const [searchInput, setSearchInput] = useState("");
  const [q, setQ] = useState("");
  const [lowStockOnly, setLowStockOnly] = useState(
    searchParams.get("lowStock") === "true",
  );
  const [page, setPage] = useState(1);

  const [editTarget, setEditTarget] = useState<SellerInventoryItem | null>(
    null,
  );
  const [qtyInput, setQtyInput] = useState("0");
  const [thresholdInput, setThresholdInput] = useState("5");
  const [modalError, setModalError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  const inventoryQuery = useQuery({
    queryKey: ["seller", "inventory", { q, lowStockOnly, page }],
    queryFn: ({ signal }) =>
      api.getPage<SellerInventoryItem>("/seller/inventory", {
        query: {
          q: q || undefined,
          lowStock: lowStockOnly ? true : undefined,
          page,
          limit: 20,
        },
        signal,
      }),
  });

  const updateMutation = useMutation({
    mutationFn: ({
      variantId,
      changes,
    }: {
      variantId: string;
      changes: { quantity?: number; lowStockThreshold?: number };
    }) =>
      api.patch<SellerInventoryUpdateResponse>(
        `/seller/inventory/${variantId}`,
        changes,
      ),
    onSuccess: () => {
      setEditTarget(null);
      setFeedback({
        type: "success",
        text: "Đã cập nhật số lượng tồn kho và ngưỡng cảnh báo.",
      });
      void queryClient.invalidateQueries({ queryKey: ["seller", "inventory"] });
      void queryClient.invalidateQueries({ queryKey: ["seller", "products"] });
      void queryClient.invalidateQueries({ queryKey: ["seller", "stats"] });
    },
    onError: (err) => {
      setModalError(
        err instanceof ApiError ? err.message : "Không thể cập nhật tồn kho.",
      );
    },
  });

  function handleSearch(event: FormEvent) {
    event.preventDefault();
    setPage(1);
    setQ(searchInput.trim());
  }

  function openEditDialog(row: SellerInventoryItem) {
    setEditTarget(row);
    setQtyInput(String(row.quantity));
    setThresholdInput(String(row.lowStockThreshold));
    setModalError(null);
  }

  function handleSaveInventory() {
    if (!editTarget) return;
    // Ô để trống không được hiểu là 0: Number("") = 0 sẽ làm sản phẩm hết hàng.
    const quantity = parseWholeNumber(qtyInput);
    const lowStockThreshold = parseWholeNumber(thresholdInput);

    if (quantity === null || quantity > 1_000_000) {
      setModalError("Số lượng tồn kho phải là số nguyên từ 0 đến 1.000.000.");
      return;
    }
    if (lowStockThreshold === null || lowStockThreshold > 100_000) {
      setModalError("Ngưỡng cảnh báo phải là số nguyên từ 0 đến 100.000.");
      return;
    }

    // Chỉ gửi trường đã đổi. Gửi lại số tồn kho cũ (lúc mở hộp thoại) sẽ ghi đè
    // các lượt trừ kho do khách đặt hàng trong lúc đó, gây bán vượt số hàng thật.
    const changes: { quantity?: number; lowStockThreshold?: number } = {};
    if (quantity !== editTarget.quantity) changes.quantity = quantity;
    if (lowStockThreshold !== editTarget.lowStockThreshold) {
      changes.lowStockThreshold = lowStockThreshold;
    }
    if (Object.keys(changes).length === 0) {
      setEditTarget(null);
      return;
    }

    setModalError(null);
    updateMutation.mutate({ variantId: editTarget.variantId, changes });
  }

  const columns: DataTableColumn<SellerInventoryItem>[] = [
    {
      key: "product",
      header: "Sản phẩm / Biến thể",
      cell: (row) => (
        <div className="min-w-52">
          <Link
            href={`/seller/products/${row.productId}`}
            className="font-medium text-foreground hover:underline"
          >
            {row.productName}
          </Link>
          <p className="text-xs text-muted-foreground">{row.variantName}</p>
        </div>
      ),
    },
    {
      key: "sku",
      header: "SKU",
      cell: (row) => <code className="text-xs">{row.sku}</code>,
    },
    {
      key: "quantity",
      header: "Tồn kho",
      cell: (row) => {
        const isLow = row.quantity <= row.lowStockThreshold;
        return (
          <div className="flex items-center gap-2">
            <span className="font-semibold">{formatNumber(row.quantity)}</span>
            {isLow ? (
              <Badge
                variant="outline"
                className="border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-300"
              >
                <AlertTriangle className="mr-1 size-3" />
                {row.quantity === 0 ? "Hết hàng" : "Sắp hết"}
              </Badge>
            ) : null}
          </div>
        );
      },
    },
    {
      key: "threshold",
      header: "Ngưỡng cảnh báo",
      cell: (row) => (
        <span className="text-muted-foreground">
          {formatNumber(row.lowStockThreshold)}
        </span>
      ),
    },
    {
      key: "actions",
      header: "Thao tác",
      className: "text-right",
      cell: (row) => (
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => openEditDialog(row)}
          data-testid={`edit-inventory-${row.sku}`}
        >
          <Pencil className="size-3.5" />
          Cập nhật
        </Button>
      ),
    },
  ];

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Quản lý tồn kho</h1>
        <p className="text-sm text-muted-foreground">
          Theo dõi số lượng tồn kho từng biến thể và điều chỉnh ngưỡng cảnh báo
          sắp hết hàng.
        </p>
      </div>

      {feedback ? (
        <div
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
        onSubmit={handleSearch}
        className="flex flex-wrap items-center gap-3 rounded-xl border bg-card p-3"
      >
        <div className="min-w-56 flex-1">
          <Input
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Tìm theo tên sản phẩm, biến thể hoặc SKU..."
            data-testid="inventory-search-input"
          />
        </div>
        <label className="flex cursor-pointer items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={lowStockOnly}
            onChange={(e) => {
              setLowStockOnly(e.target.checked);
              setPage(1);
            }}
            className="size-4 rounded border-input"
            data-testid="inventory-low-stock-checkbox"
          />
          Chỉ hiện sắp hết hàng
        </label>
        <Button type="submit" size="sm">
          <Search className="size-3.5" />
          Tìm
        </Button>
      </form>

      <DataTable
        columns={columns}
        rows={inventoryQuery.data?.data ?? []}
        rowKey={(row) => row.variantId}
        isLoading={inventoryQuery.isLoading}
        errorMessage={
          inventoryQuery.error instanceof ApiError
            ? inventoryQuery.error.message
            : inventoryQuery.isError
              ? "Không tải được danh sách tồn kho."
              : null
        }
        emptyMessage="Không có biến thể nào phù hợp."
        meta={inventoryQuery.data?.meta}
        onPageChange={setPage}
      />

      <ActionDialog
        open={editTarget !== null}
        title="Cập nhật tồn kho"
        description={
          editTarget
            ? `${editTarget.productName} · ${editTarget.variantName} (${editTarget.sku})`
            : undefined
        }
        onClose={() => setEditTarget(null)}
        footer={
          <>
            <Button
              type="button"
              variant="outline"
              onClick={() => setEditTarget(null)}
            >
              Hủy
            </Button>
            <Button
              type="button"
              disabled={updateMutation.isPending}
              onClick={handleSaveInventory}
              data-testid="inventory-save-btn"
            >
              {updateMutation.isPending ? "Đang lưu..." : "Lưu tồn kho"}
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          {modalError ? (
            <div className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive">
              {modalError}
            </div>
          ) : null}
          <div className="space-y-1">
            <label htmlFor="inv-qty" className="text-sm font-medium">
              Số lượng tồn kho mới <span className="text-destructive">*</span>
            </label>
            <Input
              id="inv-qty"
              type="number"
              min={0}
              max={1000000}
              value={qtyInput}
              onChange={(e) => setQtyInput(e.target.value)}
              data-testid="inventory-qty-input"
            />
          </div>
          <div className="space-y-1">
            <label htmlFor="inv-threshold" className="text-sm font-medium">
              Ngưỡng cảnh báo sắp hết
            </label>
            <Input
              id="inv-threshold"
              type="number"
              min={0}
              max={100000}
              value={thresholdInput}
              onChange={(e) => setThresholdInput(e.target.value)}
              data-testid="inventory-threshold-input"
            />
          </div>
        </div>
      </ActionDialog>
    </div>
  );
}

export default function SellerInventoryPage() {
  return (
    <Suspense
      fallback={
        <div className="py-10 text-center text-sm text-muted-foreground">
          Đang tải quản lý tồn kho...
        </div>
      }
    >
      <SellerInventoryContent />
    </Suspense>
  );
}
