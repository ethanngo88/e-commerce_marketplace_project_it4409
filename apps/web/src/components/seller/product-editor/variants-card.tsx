"use client";

import { useMutation } from "@tanstack/react-query";
import { Boxes, Pencil, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { ActionDialog } from "@/components/dashboard/action-dialog";
import {
  DataTable,
  type DataTableColumn,
} from "@/components/dashboard/data-table";
import { StatusBadge } from "@/components/dashboard/status-badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { api, errorMessage } from "@/lib/api";
import { formatNumber, formatVnd } from "@/lib/format";
import type {
  SellerInventoryUpdateResponse,
  SellerProductVariant,
} from "@/types/seller";

import type { ProductEditorProps } from "./types";

const SKU_REGEX = /^[A-Za-z0-9-]+$/;
const MAX_VARIANTS = 30;

/** Thêm, sửa, xóa biến thể và cập nhật tồn kho của một sản phẩm. */
export function ProductVariantsCard({
  product,
  readOnly,
  onSaved,
  onError,
}: ProductEditorProps) {
  // Hộp thoại thêm, sửa biến thể
  const [variantDialog, setVariantDialog] = useState<{
    mode: "create" | "edit";
    variant?: SellerProductVariant;
  } | null>(null);
  const [vSku, setVSku] = useState("");
  const [vName, setVName] = useState("");
  const [vPrice, setVPrice] = useState("");
  const [vStock, setVStock] = useState("0");
  const [vActive, setVActive] = useState(true);
  const [vError, setVError] = useState<string | null>(null);

  // Hộp thoại cập nhật tồn kho
  const [stockDialog, setStockDialog] = useState<SellerProductVariant | null>(
    null,
  );
  const [stockQty, setStockQty] = useState("0");
  const [stockError, setStockError] = useState<string | null>(null);

  // Hộp thoại xóa biến thể
  const [deleteVariantTarget, setDeleteVariantTarget] =
    useState<SellerProductVariant | null>(null);

  const saveVariantMutation = useMutation({
    mutationFn: async () => {
      if (!variantDialog) return;
      const sku = vSku.trim();
      const name = vName.trim();
      const price = Number(vPrice);
      if (variantDialog.mode === "create") {
        const stock = Number(vStock);
        return api.post<SellerProductVariant>(
          `/seller/products/${product.id}/variants`,
          { sku, name, price, stock },
        );
      }
      return api.patch<SellerProductVariant>(
        `/seller/products/${product.id}/variants/${variantDialog.variant!.id}`,
        { sku, name, price, isActive: vActive },
      );
    },
    onSuccess: () => {
      setVariantDialog(null);
      onSaved("Đã lưu thông tin biến thể.");
    },
    onError: (err) => {
      setVError(errorMessage(err, "Không thể lưu thông tin biến thể."));
    },
  });

  const updateStockMutation = useMutation({
    mutationFn: ({
      variantId,
      quantity,
    }: {
      variantId: string;
      quantity: number;
    }) =>
      api.patch<SellerInventoryUpdateResponse>(
        `/seller/inventory/${variantId}`,
        { quantity },
      ),
    onSuccess: () => {
      setStockDialog(null);
      onSaved("Đã cập nhật tồn kho biến thể.");
    },
    onError: (err) => {
      setStockError(errorMessage(err, "Không thể cập nhật tồn kho."));
    },
  });

  const deleteVariantMutation = useMutation({
    mutationFn: (variantId: string) =>
      api.delete(`/seller/products/${product.id}/variants/${variantId}`),
    onSuccess: () => {
      setDeleteVariantTarget(null);
      onSaved("Đã xóa biến thể.");
    },
    onError: (err) => {
      setDeleteVariantTarget(null);
      onError(errorMessage(err, "Không thể xóa biến thể."));
    },
  });

  function openCreateVariant() {
    setVSku("");
    setVName("");
    setVPrice("");
    setVStock("10");
    setVActive(true);
    setVError(null);
    setVariantDialog({ mode: "create" });
  }

  function openEditVariant(variant: SellerProductVariant) {
    setVSku(variant.sku);
    setVName(variant.name);
    setVPrice(String(variant.price));
    setVStock(String(variant.stock));
    setVActive(variant.isActive);
    setVError(null);
    setVariantDialog({ mode: "edit", variant });
  }

  function handleSaveVariant() {
    const sku = vSku.trim();
    const name = vName.trim();
    const price = Number(vPrice);
    const stock = Number(vStock);

    if (!sku || sku.length > 50 || !SKU_REGEX.test(sku)) {
      setVError("SKU dài 1–50 ký tự, chỉ gồm chữ, số và dấu gạch ngang.");
      return;
    }
    if (!name || name.length > 255) {
      setVError("Tên biến thể phải dài 1–255 ký tự.");
      return;
    }
    if (!Number.isInteger(price) || price < 1000 || price > 500_000_000) {
      setVError("Giá biến thể phải là số nguyên từ 1.000đ đến 500.000.000đ.");
      return;
    }
    if (
      variantDialog?.mode === "create" &&
      (!Number.isInteger(stock) || stock < 0 || stock > 1_000_000)
    ) {
      setVError("Tồn kho phải là số nguyên từ 0 đến 1.000.000.");
      return;
    }

    setVError(null);
    saveVariantMutation.mutate();
  }

  const variantColumns: DataTableColumn<SellerProductVariant>[] = [
    {
      key: "name",
      header: "Tên biến thể",
      cell: (variant) => <span className="font-medium">{variant.name}</span>,
    },
    {
      key: "sku",
      header: "SKU",
      cell: (variant) => (
        <span className="font-mono text-xs">{variant.sku}</span>
      ),
    },
    {
      key: "price",
      header: "Giá bán",
      cell: (variant) => (
        <span className="whitespace-nowrap">{formatVnd(variant.price)}</span>
      ),
    },
    {
      key: "stock",
      header: "Tồn kho",
      cell: (variant) => (
        <span className="font-medium">{formatNumber(variant.stock)}</span>
      ),
    },
    {
      key: "status",
      header: "Trạng thái",
      cell: (variant) => (
        <StatusBadge
          status={variant.isActive ? "ACTIVE" : "HIDDEN"}
          label={variant.isActive ? "Đang bật" : "Đang tắt"}
        />
      ),
    },
    {
      key: "actions",
      header: "Thao tác",
      className: "text-right",
      cell: (variant) =>
        readOnly ? null : (
          <div className="flex justify-end gap-1.5">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                setStockDialog(variant);
                setStockQty(String(variant.stock));
                setStockError(null);
              }}
              data-testid={`update-stock-${variant.sku}`}
            >
              <Boxes className="size-3.5" />
              Kho
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => openEditVariant(variant)}
              data-testid={`edit-variant-${variant.sku}`}
            >
              <Pencil className="size-3.5" />
              Sửa
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label={`Xóa biến thể ${variant.name}`}
              onClick={() => setDeleteVariantTarget(variant)}
            >
              <Trash2 className="size-3.5 text-destructive" />
            </Button>
          </div>
        ),
    },
  ];

  return (
    <>
      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
          <div>
            <CardTitle>
              Biến thể & Tồn kho ({product.variants.length}/{MAX_VARIANTS})
            </CardTitle>
            <CardDescription>
              Cập nhật giá bán, SKU, trạng thái bật/tắt hoặc số lượng tồn kho
              của từng biến thể.
            </CardDescription>
          </div>
          {!readOnly && product.variants.length < MAX_VARIANTS ? (
            <Button
              type="button"
              size="sm"
              onClick={openCreateVariant}
              data-testid="add-variant-btn"
            >
              <Plus className="size-3.5" />
              Thêm biến thể
            </Button>
          ) : null}
        </CardHeader>
        <CardContent>
          <DataTable
            columns={variantColumns}
            rows={product.variants}
            rowKey={(variant) => variant.id}
          />
        </CardContent>
      </Card>

      {/* Dialog thêm/sửa biến thể */}
      <ActionDialog
        open={variantDialog !== null}
        title={
          variantDialog?.mode === "create"
            ? "Thêm biến thể mới"
            : `Chỉnh sửa biến thể ${variantDialog?.variant?.sku ?? ""}`
        }
        onClose={() => setVariantDialog(null)}
        footer={
          <>
            <Button
              type="button"
              variant="outline"
              onClick={() => setVariantDialog(null)}
            >
              Hủy
            </Button>
            <Button
              type="button"
              disabled={saveVariantMutation.isPending}
              onClick={handleSaveVariant}
              data-testid="save-variant-submit"
            >
              {saveVariantMutation.isPending ? "Đang lưu..." : "Lưu biến thể"}
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          {vError ? (
            <div className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive">
              {vError}
            </div>
          ) : null}

          <div className="space-y-1">
            <label htmlFor="modal-v-sku" className="text-sm font-medium">
              SKU <span className="text-destructive">*</span>
            </label>
            <Input
              id="modal-v-sku"
              value={vSku}
              onChange={(e) => setVSku(e.target.value)}
              placeholder="VD: AT-XANH-M"
            />
          </div>

          <div className="space-y-1">
            <label htmlFor="modal-v-name" className="text-sm font-medium">
              Tên biến thể <span className="text-destructive">*</span>
            </label>
            <Input
              id="modal-v-name"
              value={vName}
              onChange={(e) => setVName(e.target.value)}
              placeholder="VD: Xanh / M"
            />
          </div>

          <div className="space-y-1">
            <label htmlFor="modal-v-price" className="text-sm font-medium">
              Giá bán (VND) <span className="text-destructive">*</span>
            </label>
            <Input
              id="modal-v-price"
              type="number"
              min={1000}
              max={500000000}
              value={vPrice}
              onChange={(e) => setVPrice(e.target.value)}
            />
          </div>

          {variantDialog?.mode === "create" ? (
            <div className="space-y-1">
              <label htmlFor="modal-v-stock" className="text-sm font-medium">
                Tồn kho ban đầu <span className="text-destructive">*</span>
              </label>
              <Input
                id="modal-v-stock"
                type="number"
                min={0}
                max={1000000}
                value={vStock}
                onChange={(e) => setVStock(e.target.value)}
              />
            </div>
          ) : (
            <label className="flex items-center gap-2 pt-1 text-sm">
              <input
                type="checkbox"
                checked={vActive}
                onChange={(e) => setVActive(e.target.checked)}
                className="size-4 rounded border-input"
              />
              Bật bán biến thể này
            </label>
          )}
        </div>
      </ActionDialog>

      {/* Dialog cập nhật tồn kho biến thể */}
      <ActionDialog
        open={stockDialog !== null}
        title="Cập nhật tồn kho"
        description={
          stockDialog
            ? `${stockDialog.name} (SKU: ${stockDialog.sku})`
            : undefined
        }
        onClose={() => setStockDialog(null)}
        footer={
          <>
            <Button
              type="button"
              variant="outline"
              onClick={() => setStockDialog(null)}
            >
              Hủy
            </Button>
            <Button
              type="button"
              disabled={updateStockMutation.isPending}
              onClick={() => {
                if (!stockDialog) return;
                const qty = Number(stockQty);
                if (!Number.isInteger(qty) || qty < 0 || qty > 1_000_000) {
                  setStockError(
                    "Số lượng tồn kho phải là số nguyên từ 0 đến 1.000.000.",
                  );
                  return;
                }
                setStockError(null);
                updateStockMutation.mutate({
                  variantId: stockDialog.id,
                  quantity: qty,
                });
              }}
              data-testid="save-variant-stock-submit"
            >
              {updateStockMutation.isPending ? "Đang lưu..." : "Lưu tồn kho"}
            </Button>
          </>
        }
      >
        <div className="space-y-2">
          {stockError ? (
            <div className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive">
              {stockError}
            </div>
          ) : null}
          <label htmlFor="modal-stock-qty" className="text-sm font-medium">
            Số lượng tồn kho mới
          </label>
          <Input
            id="modal-stock-qty"
            type="number"
            min={0}
            max={1000000}
            value={stockQty}
            onChange={(e) => setStockQty(e.target.value)}
          />
        </div>
      </ActionDialog>

      {/* Dialog xóa biến thể */}
      <ActionDialog
        open={deleteVariantTarget !== null}
        title="Xác nhận xóa biến thể"
        description={
          deleteVariantTarget
            ? `Xóa biến thể "${deleteVariantTarget.name}" (${deleteVariantTarget.sku})? Nếu biến thể đã từng có đơn hàng, hãy tắt trạng thái bán thay vì xóa.`
            : undefined
        }
        onClose={() => setDeleteVariantTarget(null)}
        footer={
          <>
            <Button
              type="button"
              variant="outline"
              onClick={() => setDeleteVariantTarget(null)}
            >
              Hủy
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={deleteVariantMutation.isPending}
              onClick={() => {
                if (deleteVariantTarget) {
                  deleteVariantMutation.mutate(deleteVariantTarget.id);
                }
              }}
            >
              {deleteVariantMutation.isPending ? "Đang xóa..." : "Xóa"}
            </Button>
          </>
        }
      />
    </>
  );
}
