import { Home, Search } from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";

interface RouteNotFoundProps {
  title?: string;
  description?: string;
}

/**
 * Giao diện 404 dùng chung, thông báo bằng tiếng Việt theo NFR-09. Trang chi tiết
 * sản phẩm và trang store gọi `notFound()` khi API trả 404 (doc 05 mục 15).
 */
export function RouteNotFound({
  title = "Không tìm thấy trang",
  description = "Đường dẫn không tồn tại hoặc nội dung đã bị xóa.",
}: RouteNotFoundProps) {
  return (
    <div className="flex flex-1 items-center justify-center py-10">
      <Card className="w-full max-w-md" data-testid="route-not-found">
        <CardContent className="space-y-4 text-center">
          <p className="text-4xl font-bold tracking-tight text-muted-foreground">
            404
          </p>
          <div className="space-y-1.5">
            <h1 className="text-xl font-bold tracking-tight">{title}</h1>
            <p className="text-sm text-muted-foreground">{description}</p>
          </div>
          <div className="flex flex-wrap justify-center gap-2">
            <Button asChild>
              <Link href="/products">
                <Search className="size-4" />
                Xem sản phẩm
              </Link>
            </Button>
            <Button asChild variant="outline">
              <Link href="/">
                <Home className="size-4" />
                Về trang chủ
              </Link>
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
