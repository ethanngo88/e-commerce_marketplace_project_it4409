"use client";

import { useMutation } from "@tanstack/react-query";
import {
  ArrowLeft,
  ArrowRight as ArrowMoveRight,
  ImagePlus,
  Trash2,
} from "lucide-react";
import { useState, type ChangeEvent } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { api, ApiError, errorMessage } from "@/lib/api";
import type { ProductImageItem } from "@/types/seller";

import type { ProductEditorProps } from "./types";

const MAX_IMAGES = 8;
const MAX_FILE_BYTES = 5 * 1024 * 1024;

/** Tải lên, sắp xếp và xóa ảnh của một sản phẩm. */
export function ProductImagesCard({
  product,
  readOnly,
  onSaved,
  onError,
}: ProductEditorProps) {
  const [cloudinaryWarning, setCloudinaryWarning] = useState<string | null>(
    null,
  );

  const uploadImagesMutation = useMutation({
    mutationFn: (files: File[]) => {
      const formData = new FormData();
      for (const file of files) {
        formData.append("files", file);
      }
      return api.post<ProductImageItem[]>(
        `/seller/products/${product.id}/images`,
        formData,
      );
    },
    onSuccess: () => {
      setCloudinaryWarning(null);
      onSaved("Đã tải ảnh sản phẩm thành công.");
    },
    onError: (err) => {
      if (
        err instanceof ApiError &&
        (err.status === 503 || err.code === "SERVICE_UNAVAILABLE")
      ) {
        setCloudinaryWarning(
          "Dịch vụ lưu trữ ảnh (Cloudinary) chưa được cấu hình trên môi trường này (503). Bạn vẫn có thể tiếp tục chỉnh sửa thông tin, biến thể và tồn kho sản phẩm bình thường.",
        );
        return;
      }
      onError(errorMessage(err, "Không thể tải ảnh sản phẩm lên."));
    },
  });

  const reorderImagesMutation = useMutation({
    mutationFn: (imageIds: string[]) =>
      api.patch<ProductImageItem[]>(
        `/seller/products/${product.id}/images/order`,
        {
          imageIds,
        },
      ),
    onSuccess: () => {
      onSaved("Đã cập nhật thứ tự ảnh.");
    },
    onError: (err) => {
      onError(errorMessage(err, "Không thể sắp xếp lại thứ tự ảnh."));
    },
  });

  const deleteImageMutation = useMutation({
    mutationFn: (imageId: string) =>
      api.delete(`/seller/products/${product.id}/images/${imageId}`),
    onSuccess: () => {
      onSaved("Đã xóa ảnh sản phẩm.");
    },
    onError: (err) => {
      onError(errorMessage(err, "Không thể xóa ảnh sản phẩm."));
    },
  });

  function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    const fileList = event.target.files;
    if (!fileList || fileList.length === 0) return;
    const files = Array.from(fileList);
    event.target.value = "";

    const currentCount = product.images.length;
    if (currentCount + files.length > MAX_IMAGES) {
      onError(
        `Mỗi sản phẩm tối đa ${MAX_IMAGES} ảnh (hiện có ${currentCount} ảnh).`,
      );
      return;
    }

    for (const file of files) {
      if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
        onError(
          `File "${file.name}" không phải định dạng JPEG, PNG hoặc WebP.`,
        );
        return;
      }
      if (file.size > MAX_FILE_BYTES) {
        onError(`File "${file.name}" vượt quá giới hạn 5MB.`);
        return;
      }
    }

    uploadImagesMutation.mutate(files);
  }

  function moveImage(index: number, direction: -1 | 1) {
    const { images } = product;
    const targetIdx = index + direction;
    if (targetIdx < 0 || targetIdx >= images.length) return;
    const next = [...images];
    const [moved] = next.splice(index, 1);
    next.splice(targetIdx, 0, moved);
    reorderImagesMutation.mutate(next.map((img) => img.id));
  }

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
        <div>
          <CardTitle>
            Hình ảnh sản phẩm ({product.images.length}/{MAX_IMAGES})
          </CardTitle>
          <CardDescription>
            JPEG, PNG hoặc WebP tối đa 5MB. Ảnh đầu tiên là ảnh đại diện.
          </CardDescription>
        </div>
        {!readOnly && product.images.length < MAX_IMAGES ? (
          <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-input bg-background px-3 py-1.5 text-sm font-medium hover:bg-muted">
            <ImagePlus className="size-4" />
            <span>
              {uploadImagesMutation.isPending
                ? "Đang tải lên..."
                : "Tải ảnh lên"}
            </span>
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp"
              multiple
              disabled={uploadImagesMutation.isPending}
              onChange={handleFileChange}
              className="sr-only"
              data-testid="product-image-upload-input"
            />
          </label>
        ) : null}
      </CardHeader>
      <CardContent className="space-y-3">
        {cloudinaryWarning ? (
          <div
            data-testid="cloudinary-unavailable-notice"
            className="rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200"
          >
            {cloudinaryWarning}
          </div>
        ) : null}

        {product.images.length === 0 ? (
          <p className="rounded-lg border border-dashed py-8 text-center text-sm text-muted-foreground">
            Chưa có hình ảnh nào. Tải lên ít nhất 1 ảnh trước khi đăng bán.
          </p>
        ) : (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {product.images.map((img, idx) => (
              <div
                key={img.id}
                className="group relative overflow-hidden rounded-xl border bg-muted/20"
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={img.url}
                  alt={`${product.name} - ảnh ${idx + 1}`}
                  className="aspect-square w-full object-cover"
                />
                {idx === 0 ? (
                  <Badge className="absolute top-2 left-2 text-[10px]">
                    Ảnh đại diện
                  </Badge>
                ) : null}
                {!readOnly ? (
                  <div className="flex items-center justify-between gap-1 border-t bg-card p-1.5">
                    <div className="flex gap-1">
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-xs"
                        disabled={idx === 0 || reorderImagesMutation.isPending}
                        aria-label="Chuyển sang trái"
                        onClick={() => moveImage(idx, -1)}
                      >
                        <ArrowLeft className="size-3" />
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-xs"
                        disabled={
                          idx === product.images.length - 1 ||
                          reorderImagesMutation.isPending
                        }
                        aria-label="Chuyển sang phải"
                        onClick={() => moveImage(idx, 1)}
                      >
                        <ArrowMoveRight className="size-3" />
                      </Button>
                    </div>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-xs"
                      disabled={deleteImageMutation.isPending}
                      aria-label="Xóa ảnh"
                      onClick={() => deleteImageMutation.mutate(img.id)}
                    >
                      <Trash2 className="size-3 text-destructive" />
                    </Button>
                  </div>
                ) : null}
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
