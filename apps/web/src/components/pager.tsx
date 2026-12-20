import { Button } from "@/components/ui/button";
import type { PaginationMeta } from "@/types/api";

/** Nút chuyển trang dưới một danh sách; chỉ có một trang thì không hiện. */
export function Pager({
  meta,
  onPageChange,
}: {
  meta: PaginationMeta | undefined;
  onPageChange: (page: number) => void;
}) {
  if (!meta || meta.totalPages <= 1) {
    return null;
  }
  return (
    <div className="flex items-center justify-center gap-2">
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={meta.page <= 1}
        onClick={() => onPageChange(meta.page - 1)}
      >
        Trước
      </Button>
      <span className="text-xs text-muted-foreground">
        Trang {meta.page} / {meta.totalPages}
      </span>
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={meta.page >= meta.totalPages}
        onClick={() => onPageChange(meta.page + 1)}
      >
        Sau
      </Button>
    </div>
  );
}
