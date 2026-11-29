"use client";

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
  getAccessToken,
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
  const [user, setUser] = useState<AuthUserProfile | null>(null);
  const [status, setStatus] = useState<
    "loading" | "authenticated" | "unauthenticated"
  >("loading");

  useEffect(() => {
    const unsubscribe = onSessionExpire(() => {
      setUser(null);
      setStatus("unauthenticated");
      if (pathname !== "/admin/login") {
        router.replace("/admin/login");
      }
    });
    return unsubscribe;
  }, [pathname, router]);

  useEffect(() => {
    let active = true;

    async function restoreSession() {
      try {
        if (!getAccessToken()) {
          const refreshed = await refreshAccessToken();
          if (!refreshed) {
            if (active) {
              setUser(null);
              setStatus("unauthenticated");
            }
            return;
          }
        }

        const profile = await api.get<AuthUserProfile>("/auth/me");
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
      setAccessToken(null);
      await api.post("/auth/logout").catch(() => undefined);
      throw new ApiError(
        403,
        "FORBIDDEN",
        "Tài khoản này không có quyền quản trị viên (ADMIN)",
      );
    }

    setAccessToken(res.accessToken);
    setUser(res.user);
    setStatus("authenticated");
  }, []);

  const logout = useCallback(async () => {
    try {
      await api.post("/auth/logout");
    } catch {
      // Bỏ qua lỗi mạng khi đăng xuất cục bộ
    } finally {
      setAccessToken(null);
      setUser(null);
      setStatus("unauthenticated");
      router.replace("/admin/login");
    }
  }, [router]);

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
