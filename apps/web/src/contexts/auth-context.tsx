"use client";

import { type QueryClient, useQueryClient } from "@tanstack/react-query";
import { usePathname } from "next/navigation";
import {
  Suspense,
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  api,
  endSession,
  getAccessToken,
  mayHaveSession,
  onSessionExpire,
  refreshAccessToken,
  setAccessToken,
} from "@/lib/api";
import type { AuthUserProfile, LoginResponse, Role } from "@/types/admin";

export interface AuthContextValue {
  user: AuthUserProfile | null;
  status: "loading" | "authenticated" | "unauthenticated";
  isAuthenticated: boolean;
  hasRole: (role: Role) => boolean;
  login: (email: string, password: string) => Promise<AuthUserProfile>;
  register: (input: {
    email: string;
    password: string;
    fullName: string;
  }) => Promise<AuthUserProfile>;
  logout: () => Promise<void>;
  refreshUser: () => Promise<AuthUserProfile | null>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

/**
 * Xóa toàn bộ dữ liệu đã cache khi đổi người dùng (đăng nhập, đăng ký, đăng xuất,
 * hết phiên). Cache giữ dữ liệu riêng như địa chỉ, đơn hàng, Seller Center; chỉ xóa
 * giỏ hàng và thông báo thì người đăng nhập sau trên cùng tab vẫn thấy phần còn lại
 * của người trước trong 30 giây (staleTime).
 */
function clearUserData(queryClient: QueryClient): void {
  queryClient.clear();
}

interface RestoreResult {
  user: AuthUserProfile | null;
  status: "authenticated" | "unauthenticated";
}

/**
 * Đọc `usePathname()` bên trong `<Suspense fallback={null}>` để không vi phạm
 * Next.js 16 `cacheComponents` trên các route động khi bọc toàn bộ `{children}`.
 */
function AuthRouteObserver({
  onAdminRouteChange,
}: {
  onAdminRouteChange: (isAdmin: boolean) => void;
}) {
  const pathname = usePathname();

  useEffect(() => {
    onAdminRouteChange(pathname.startsWith("/admin"));
  }, [pathname, onAdminRouteChange]);

  return null;
}

/**
 * Quản lý phiên đăng nhập dùng chung cho Customer UI (T-23..T-26) và Seller Center (T-27).
 * Khu vực `/admin/*` sử dụng AdminAuthProvider riêng nên provider này bỏ qua
 * việc khôi phục phiên khi đang ở `/admin/*` để tránh xung đột xoay vòng refresh token.
 */
export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();

  // `null` nghĩa là chưa xác định route ở client; chờ AuthRouteObserver báo lại.
  const [isAdminRoute, setIsAdminRoute] = useState<boolean | null>(null);
  const [user, setUser] = useState<AuthUserProfile | null>(null);
  const [status, setStatus] = useState<
    "loading" | "authenticated" | "unauthenticated"
  >("loading");

  const restoredRef = useRef(false);
  const restorePromiseRef = useRef<Promise<RestoreResult> | null>(null);

  useEffect(() => {
    if (isAdminRoute !== false) return;
    const unsubscribe = onSessionExpire(() => {
      setUser(null);
      setStatus("unauthenticated");
      clearUserData(queryClient);
    });
    return unsubscribe;
  }, [isAdminRoute, queryClient]);

  useEffect(() => {
    if (isAdminRoute !== false || restoredRef.current) return;

    let active = true;

    restorePromiseRef.current ??= (async (): Promise<RestoreResult> => {
      try {
        if (!getAccessToken()) {
          const refreshed = mayHaveSession() && (await refreshAccessToken());
          if (!refreshed) {
            return { user: null, status: "unauthenticated" };
          }
        }
        const { user: profile } = await api.get<{ user: AuthUserProfile }>(
          "/auth/me",
        );
        return { user: profile, status: "authenticated" };
      } catch {
        setAccessToken(null);
        return { user: null, status: "unauthenticated" };
      }
    })();

    void restorePromiseRef.current.then((result) => {
      restoredRef.current = true;
      restorePromiseRef.current = null;
      if (!active) return;
      setUser(result.user);
      setStatus(result.status);
    });

    return () => {
      active = false;
    };
  }, [isAdminRoute]);

  const login = useCallback(
    async (email: string, password: string): Promise<AuthUserProfile> => {
      const res = await api.post<LoginResponse>("/auth/login", {
        email: email.trim(),
        password,
      });
      restoredRef.current = true;
      clearUserData(queryClient);
      setAccessToken(res.accessToken);
      setUser(res.user);
      setStatus("authenticated");
      return res.user;
    },
    [queryClient],
  );

  const register = useCallback(
    async (input: {
      email: string;
      password: string;
      fullName: string;
    }): Promise<AuthUserProfile> => {
      const res = await api.post<LoginResponse>("/auth/register", {
        email: input.email.trim(),
        password: input.password,
        fullName: input.fullName.trim(),
      });
      restoredRef.current = true;
      clearUserData(queryClient);
      setAccessToken(res.accessToken);
      setUser(res.user);
      setStatus("authenticated");
      return res.user;
    },
    [queryClient],
  );

  const logout = useCallback(async () => {
    try {
      await api.post("/auth/logout");
    } catch {
      // Bỏ qua lỗi mạng khi đăng xuất cục bộ
    } finally {
      restoredRef.current = true;
      endSession();
      setUser(null);
      setStatus("unauthenticated");
      clearUserData(queryClient);
    }
  }, [queryClient]);

  const refreshUser = useCallback(async (): Promise<AuthUserProfile | null> => {
    try {
      const { user: profile } = await api.get<{ user: AuthUserProfile }>(
        "/auth/me",
      );
      restoredRef.current = true;
      setUser(profile);
      setStatus("authenticated");
      return profile;
    } catch {
      return null;
    }
  }, []);

  const hasRole = useCallback(
    (role: Role) => Boolean(user?.roles.includes(role)),
    [user],
  );

  const effectiveStatus = isAdminRoute === true ? "unauthenticated" : status;

  const value = useMemo<AuthContextValue>(
    () => ({
      user: isAdminRoute === true ? null : user,
      status: effectiveStatus,
      isAuthenticated: effectiveStatus === "authenticated" && user !== null,
      hasRole,
      login,
      register,
      logout,
      refreshUser,
    }),
    [
      isAdminRoute,
      user,
      effectiveStatus,
      hasRole,
      login,
      register,
      logout,
      refreshUser,
    ],
  );

  return (
    <AuthContext.Provider value={value}>
      <Suspense fallback={null}>
        <AuthRouteObserver onAdminRouteChange={setIsAdminRoute} />
      </Suspense>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth phải được dùng bên trong AuthProvider");
  }
  return ctx;
}
