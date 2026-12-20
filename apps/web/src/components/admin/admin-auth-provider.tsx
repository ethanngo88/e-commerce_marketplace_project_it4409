"use client";

import { useQueryClient } from "@tanstack/react-query";
import { usePathname, useRouter } from "next/navigation";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import {
  api,
  ApiError,
  endSession,
  getAccessToken,
  mayHaveSession,
  onSessionExpire,
  refreshAccessToken,
  setAccessToken,
} from "@/lib/api";
import type { AuthUserProfile, LoginResponse } from "@/types/admin";

interface AdminAuthContextValue {
  user: AuthUserProfile | null;
  status: "loading" | "authenticated" | "unauthenticated";
  login: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
}

const AdminAuthContext = createContext<AdminAuthContextValue | null>(null);

/**
 * Quản lý phiên đăng nhập riêng cho khu vực `/admin/*`.
 * Dùng chung API client của T-07 (access token giữ trong bộ nhớ, refresh token qua cookie httpOnly)
 * và không phụ thuộc vào trang `/login` của M2 (T-23).
 */
export function AdminAuthProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const queryClient = useQueryClient();
  const [user, setUser] = useState<AuthUserProfile | null>(null);
  const [status, setStatus] = useState<
    "loading" | "authenticated" | "unauthenticated"
  >("loading");

  useEffect(() => {
    const unsubscribe = onSessionExpire(() => {
      // Xóa toàn bộ cache: người đăng nhập sau không được thấy dữ liệu của phiên này.
      queryClient.clear();
      setUser(null);
      setStatus("unauthenticated");
      if (pathname !== "/admin/login") {
        router.replace("/admin/login");
      }
    });
    return unsubscribe;
  }, [pathname, router, queryClient]);

  useEffect(() => {
    let active = true;

    async function restoreSession() {
      try {
        if (!getAccessToken()) {
          const refreshed = mayHaveSession() && (await refreshAccessToken());
          if (!refreshed) {
            if (active) {
              setUser(null);
              setStatus("unauthenticated");
            }
            return;
          }
        }

        // GET /auth/me trả `{ user }` (doc 05 mục 3), không phải user trực tiếp.
        const { user: profile } = await api.get<{ user: AuthUserProfile }>(
          "/auth/me",
        );
        if (!active) return;

        if (!profile.roles.includes("ADMIN")) {
          setAccessToken(null);
          setUser(null);
          setStatus("unauthenticated");
          return;
        }

        setUser(profile);
        setStatus("authenticated");
      } catch {
        if (active) {
          setAccessToken(null);
          setUser(null);
          setStatus("unauthenticated");
        }
      }
    }

    void restoreSession();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (status === "unauthenticated" && pathname !== "/admin/login") {
      router.replace("/admin/login");
    }
    if (status === "authenticated" && pathname === "/admin/login") {
      router.replace("/admin");
    }
  }, [status, pathname, router]);

  const login = useCallback(async (email: string, password: string) => {
    const res = await api.post<LoginResponse>("/auth/login", {
      email: email.trim(),
      password,
    });

    if (!res.user.roles.includes("ADMIN")) {
      // Đăng xuất bằng chính token vừa nhận rồi mới xóa. Nếu xóa trước, /auth/logout
      // trả 401, API client tự refresh bằng cookie vừa tạo và token của tài khoản
      // không phải admin lại nằm trong bộ nhớ.
      setAccessToken(res.accessToken);
      await api.post("/auth/logout").catch(() => undefined);
      endSession();
      throw new ApiError(
        403,
        "FORBIDDEN",
        "Tài khoản này không có quyền quản trị viên",
      );
    }

    queryClient.clear();
    setAccessToken(res.accessToken);
    setUser(res.user);
    setStatus("authenticated");
  }, [queryClient]);

  const logout = useCallback(async () => {
    try {
      await api.post("/auth/logout");
    } catch {
      // Bỏ qua lỗi mạng khi đăng xuất cục bộ
    } finally {
      endSession();
      queryClient.clear();
      setUser(null);
      setStatus("unauthenticated");
      router.replace("/admin/login");
    }
  }, [router, queryClient]);

  return (
    <AdminAuthContext.Provider value={{ user, status, login, logout }}>
      {children}
    </AdminAuthContext.Provider>
  );
}

export function useAdminAuth(): AdminAuthContextValue {
  const ctx = useContext(AdminAuthContext);
  if (!ctx) {
    throw new Error("useAdminAuth phải được dùng bên trong AdminAuthProvider");
  }
  return ctx;
}
