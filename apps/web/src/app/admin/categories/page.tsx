"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { FolderPlus, Pencil, Plus, Trash2 } from "lucide-react";
import { useState, type FormEvent } from "react";
import { ActionDialog } from "@/components/dashboard/action-dialog";
import { StatusBadge } from "@/components/dashboard/status-badge";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { api, ApiError } from "@/lib/api";
import type { AdminCategoryNode } from "@/types/admin";

interface CategoryFormState {
  mode: "create" | "edit";
  id?: string;
  parentId: string | null;
  parentName?: string;
  name: string;
  sortOrder: number;
  isActive: boolean;
}

export default function AdminCategoriesPage() {
  const queryClient = useQueryClient();
  const [formState, setFormState] = useState<CategoryFormState | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<AdminCategoryNode | null>(
    null,
  );
  const [feedback, setFeedback] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  const categoriesQuery = useQuery({
    queryKey: ["admin", "categories"],
    queryFn: ({ signal }) =>
      api.get<AdminCategoryNode[]>("/admin/categories", { signal }),
  });

  const saveMutation = useMutation({
    mutationFn: async (state: CategoryFormState) => {
      if (state.mode === "create") {
        return api.post("/admin/categories", {
          name: state.name.trim(),
          parentId: state.parentId || undefined,
          sortOrder: state.sortOrder,
        });
      }
      return api.patch(`/admin/categories/${state.id}`, {
        name: state.name.trim(),
        sortOrder: state.sortOrder,
        isActive: state.isActive,
      });
    },
    onSuccess: () => {
      setFormState(null);
      setFeedback({
        type: "success",
        text: "Đã lưu danh mục và làm mới cache cây danh mục.",
      });
      void queryClient.invalidateQueries({ queryKey: ["admin", "categories"] });
    },
    onError: (err) => {
      setFeedback({
        type: "error",
        text:
          err instanceof ApiError ? err.message : "Không thể lưu danh mục",
      });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => api.delete(`/admin/categories/${id}`),
    onSuccess: () => {
      setDeleteTarget(null);
      setFeedback({ type: "success", text: "Đã xóa danh mục thành công." });
      void queryClient.invalidateQueries({ queryKey: ["admin", "categories"] });
    },
    onError: (err) => {
      setDeleteTarget(null);
      setFeedback({
        type: "error",
        text:
          err instanceof ApiError ? err.message : "Không thể xóa danh mục",
      });
    },
  });

  function handleSave(event: FormEvent) {
    event.preventDefault();
    if (!formState || formState.name.trim().length < 2) return;
    saveMutation.mutate(formState);
  }

  const roots = categoriesQuery.data ?? [];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">
            Quản lý danh mục (2 cấp)
          </h1>
          <p className="text-sm text-muted-foreground">
            Tạo, sửa, bật/tắt hoặc xóa danh mục gốc và danh mục con.
          </p>
        </div>
        <Button
          type="button"
          onClick={() =>
            setFormState({
              mode: "create",
              parentId: null,
              name: "",
              sortOrder: roots.length,
              isActive: true,
            })
          }
        >
          <Plus className="size-4" />
          Thêm danh mục gốc
        </Button>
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

      {categoriesQuery.isLoading ? (
        <div className="space-y-3">
          {Array.from({ length: 4 }, (_, i) => (
            <div key={i} className="h-24 animate-pulse rounded-xl bg-muted" />
          ))}
        </div>
      ) : categoriesQuery.isError ? (
        <Card>
          <CardContent className="py-10 text-center text-sm text-destructive">
            {categoriesQuery.error instanceof ApiError
              ? categoriesQuery.error.message
              : "Không tải được cây danh mục"}
          </CardContent>
        </Card>
      ) : roots.length === 0 ? (
        <Card>
          <CardContent className="py-10 text-center text-sm text-muted-foreground">
            Chưa có danh mục nào.
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-3">
          {roots.map((root) => (
            <Card key={root.id} className="gap-0 py-0">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b bg-muted/25 px-4 py-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold">{root.name}</span>
                  <code className="rounded bg-muted px-1.5 py-0.5 text-xs text-muted-foreground">
                    {root.slug}
                  </code>
                  <StatusBadge
                    status={root.isActive ? "ACTIVE" : "HIDDEN"}
                    label={root.isActive ? "Đang bật" : "Đang tắt"}
                  />
                  <Badge variant="outline" className="text-xs">
                    {root.productCount} SP · Thứ tự {root.sortOrder}
                  </Badge>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() =>
                      setFormState({
                        mode: "create",
                        parentId: root.id,
                        parentName: root.name,
                        name: "",
                        sortOrder: (root.children?.length ?? 0) + 1,
                        isActive: true,
                      })
                    }
                  >
                    <FolderPlus className="size-3.5" />
                    Thêm mục con
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    aria-label={`Sửa ${root.name}`}
                    onClick={() =>
                      setFormState({
                        mode: "edit",
                        id: root.id,
                        parentId: null,
                        name: root.name,
                        sortOrder: root.sortOrder,
                        isActive: root.isActive,
                      })
                    }
                  >
                    <Pencil className="size-3.5" />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    aria-label={`Xóa ${root.name}`}
                    onClick={() => setDeleteTarget(root)}
                  >
                    <Trash2 className="size-3.5 text-destructive" />
                  </Button>
                </div>
              </div>

              {root.children && root.children.length > 0 ? (
                <ul className="divide-y">
                  {root.children.map((child) => (
                    <li
                      key={child.id}
                      className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 pl-8 text-sm hover:bg-muted/20"
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <span>{child.name}</span>
                        <code className="rounded bg-muted px-1.5 py-0.5 text-xs text-muted-foreground">
                          {child.slug}
                        </code>
                        <StatusBadge
                          status={child.isActive ? "ACTIVE" : "HIDDEN"}
                          label={child.isActive ? "Đang bật" : "Đang tắt"}
                        />
                        <span className="text-xs text-muted-foreground">
                          {child.productCount} sản phẩm · Thứ tự {child.sortOrder}
                        </span>
                      </div>

                      <div className="flex items-center gap-1">
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-sm"
                          aria-label={`Sửa ${child.name}`}
                          onClick={() =>
                            setFormState({
                              mode: "edit",
                              id: child.id,
                              parentId: child.parentId,
                              parentName: root.name,
                              name: child.name,
                              sortOrder: child.sortOrder,
                              isActive: child.isActive,
                            })
                          }
                        >
                          <Pencil className="size-3.5" />
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-sm"
                          aria-label={`Xóa ${child.name}`}
                          onClick={() => setDeleteTarget(child)}
                        >
                          <Trash2 className="size-3.5 text-destructive" />
                        </Button>
                      </div>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="px-4 py-2.5 pl-8 text-xs text-muted-foreground">
                  Chưa có danh mục con.
                </p>
              )}
            </Card>
          ))}
        </div>
      )}

      {/* Modal tạo / sửa danh mục */}
      <ActionDialog
        open={formState !== null}
        title={
          formState?.mode === "create"
            ? formState.parentName
              ? `Thêm danh mục con thuộc "${formState.parentName}"`
              : "Thêm danh mục gốc"
            : "Chỉnh sửa danh mục"
        }
        onClose={() => setFormState(null)}
        footer={
          <>
            <Button
              type="button"
              variant="outline"
              onClick={() => setFormState(null)}
            >
              Hủy
            </Button>
            <Button
              type="submit"
              form="category-form"
              disabled={
                saveMutation.isPending ||
                (formState?.name.trim().length ?? 0) < 2
              }
            >
              {saveMutation.isPending ? "Đang lưu..." : "Lưu"}
            </Button>
          </>
        }
      >
        {formState ? (
          <form id="category-form" onSubmit={handleSave} className="space-y-3">
            <div className="space-y-1">
              <label htmlFor="cat-name" className="text-sm font-medium">
                Tên danh mục <span className="text-destructive">*</span>
              </label>
              <Input
                id="cat-name"
                required
                minLength={2}
                maxLength={100}
                value={formState.name}
                onChange={(e) =>
                  setFormState({ ...formState, name: e.target.value })
                }
                placeholder="Ví dụ: Thời trang nam"
              />
            </div>

            <div className="space-y-1">
              <label htmlFor="cat-order" className="text-sm font-medium">
                Thứ tự hiển thị
              </label>
              <Input
                id="cat-order"
                type="number"
                min={0}
                max={10000}
                value={formState.sortOrder}
                onChange={(e) =>
                  setFormState({
                    ...formState,
                    sortOrder: Number(e.target.value) || 0,
                  })
                }
              />
            </div>

            {formState.mode === "edit" ? (
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={formState.isActive}
                  onChange={(e) =>
                    setFormState({ ...formState, isActive: e.target.checked })
                  }
                  className="size-4 rounded border-input"
                />
                Hiển thị công khai danh mục này
              </label>
            ) : null}
          </form>
        ) : null}
      </ActionDialog>

      {/* Modal xóa danh mục */}
      <ActionDialog
        open={deleteTarget !== null}
        title="Xác nhận xóa danh mục"
        description={
          deleteTarget
            ? `Xóa danh mục "${deleteTarget.name}"? Thao tác sẽ bị từ chối nếu danh mục còn danh mục con hoặc còn sản phẩm.`
            : undefined
        }
        onClose={() => setDeleteTarget(null)}
        footer={
          <>
            <Button
              type="button"
              variant="outline"
              onClick={() => setDeleteTarget(null)}
            >
              Hủy
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={deleteMutation.isPending}
              onClick={() => {
                if (deleteTarget) {
                  deleteMutation.mutate(deleteTarget.id);
                }
              }}
            >
              {deleteMutation.isPending ? "Đang xóa..." : "Xóa"}
            </Button>
          </>
        }
      />
    </div>
  );
}
