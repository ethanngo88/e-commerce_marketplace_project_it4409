"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { useAuth } from "@/contexts/auth-context";
import { ApiError } from "@/lib/api";
import { getSafeRedirect } from "@/lib/safe-redirect";

/**
 * Trang chuyển tới sau khi đăng nhập: `?redirect=` (nếu an toàn) được ưu tiên;
 * không có thì Admin vào trang quản trị, người dùng khác về trang chủ.
 */
function destinationFor(roles: readonly string[], explicitRedirect: string): string {
  if (explicitRedirect) return explicitRedirect;
  return roles.includes("ADMIN") ? "/admin" : "/";
}

export function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { isAuthenticated, user, login } = useAuth();

  const explicitRedirect = getSafeRedirect(searchParams.get("redirect"), "");
  const redirectTo = explicitRedirect || "/";
  const signedInDestination = user
    ? destinationFor(user.roles, explicitRedirect)
    : null;

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (isAuthenticated && signedInDestination) {
      router.replace(signedInDestination);
    }
  }, [isAuthenticated, signedInDestination, router]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    const trimmedEmail = email.trim();
    if (!trimmedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setError("Vui lòng nhập email hợp lệ");
      return;
    }
    if (!password) {
      setError("Vui lòng nhập mật khẩu");
      return;
    }

    setSubmitting(true);
    try {
      const profile = await login(trimmedEmail, password);
      router.replace(destinationFor(profile.roles, explicitRedirect));
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
      } else {
        setError("Không thể đăng nhập, vui lòng thử lại");
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Card className="w-full max-w-md shadow-sm">
      <CardHeader className="space-y-1">
        <CardTitle className="text-2xl font-bold">Đăng nhập</CardTitle>
        <CardDescription>
          Đăng nhập tài khoản Marketplace để mua sắm và theo dõi đơn hàng.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form
          onSubmit={(e) => void handleSubmit(e)}
          className="space-y-4"
          noValidate
          data-testid="login-form"
        >
          {error ? (
            <div
              role="alert"
              data-testid="login-error"
              className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive"
            >
              {error}
            </div>
          ) : null}

          <div className="space-y-1.5">
            <label htmlFor="login-email" className="text-sm font-medium">
              Email
            </label>
            <Input
              id="login-email"
              type="email"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="an@example.com"
              className="h-9"
              data-testid="login-email-input"
              required
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="login-password" className="text-sm font-medium">
              Mật khẩu
            </label>
            <Input
              id="login-password"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              className="h-9"
              data-testid="login-password-input"
              required
            />
          </div>

          <Button
            type="submit"
            className="h-9 w-full"
            disabled={submitting}
            data-testid="login-submit-button"
          >
            {submitting ? "Đang đăng nhập..." : "Đăng nhập"}
          </Button>
        </form>

        <p className="mt-4 text-center text-sm text-muted-foreground">
          Chưa có tài khoản?{" "}
          <Link
            href={
              redirectTo !== "/"
                ? `/register?redirect=${encodeURIComponent(redirectTo)}`
                : "/register"
            }
            className="font-medium text-primary hover:underline"
          >
            Đăng ký ngay
          </Link>
        </p>
      </CardContent>
    </Card>
  );
}
