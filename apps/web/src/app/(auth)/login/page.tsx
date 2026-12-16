import type { Metadata } from "next";
import { Suspense } from "react";
import { LoginForm } from "@/components/auth/login-form";
import { Card } from "@/components/ui/card";

export const metadata: Metadata = {
  title: "Đăng nhập",
  description: "Đăng nhập để mua hàng, theo dõi đơn và quản lý cửa hàng.",
};

export default function LoginPage() {
  return (
    <Suspense
      fallback={
        <Card className="w-full max-w-md p-6">
          <div className="h-64 animate-pulse rounded-lg bg-muted" />
        </Card>
      }
    >
      <LoginForm />
    </Suspense>
  );
}
