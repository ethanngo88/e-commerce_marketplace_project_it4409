import type { Metadata } from "next";
import { Suspense } from "react";
import { RegisterForm } from "@/components/auth/register-form";
import { Card } from "@/components/ui/card";

export const metadata: Metadata = {
  title: "Đăng ký",
  description: "Tạo tài khoản để mua hàng và mở cửa hàng trên Marketplace.",
};

export default function RegisterPage() {
  return (
    <Suspense
      fallback={
        <Card className="w-full max-w-md p-6">
          <div className="h-80 animate-pulse rounded-lg bg-muted" />
        </Card>
      }
    >
      <RegisterForm />
    </Suspense>
  );
}
