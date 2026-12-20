"use client";

import { useQueryClient } from "@tanstack/react-query";
import {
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

/** `GET /auth/me` trả `{ user }` (doc 05 mục 3). */
async function fetchProfile(): Promise<AuthUserProfile> {
  return (await api.get<{ user: AuthUserProfile }>("/auth/me")).user;
}

/** Khôi phục phiên bằng cookie refresh khi mở lại website. */
async function restoreSession(): Promise<AuthUserProfile | null> {
  try {
    if (
      !getAccessToken() &&
      !(mayHaveSession() && (await refreshAccessToken()))
    ) {
      return null;
    }
    return await fetchProfile();
  } catch {
    setAccessToken(null);
    return null;
  }
}

/** Phiên đăng nhập dùng chung cho trang mua hàng, Seller Center và trang Admin. */
export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  /** `undefined`: chưa biết, đang khôi phục phiên. */
  const [user, setUser] = useState<AuthUserProfile | null | undefined>();
  /** Đã có người đăng nhập hoặc đăng xuất: kết quả khôi phục phiên đến sau thì bỏ. */
  const decidedRef = useRef(false);

  /**
   * Đổi người dùng. Xóa toàn bộ dữ liệu đã cache: cache giữ cả địa chỉ, đơn hàng, Seller
   * Center, nên người đăng nhập sau trên cùng tab không được thấy dữ liệu của người trước.
   */
  const changeUser = useCallback(
    (next: AuthUserProfile | null) => {
      decidedRef.current = true;
      queryClient.clear();
      setUser(next);
    },
    [queryClient],
  );

  useEffect(() => onSessionExpire(() => changeUser(null)), [changeUser]);

  useEffect(() => {
    void restoreSession().then((profile) => {
      if (!decidedRef.current) {
        setUser(profile);
      }
    });
  }, []);

  const startSession = useCallback(
    async (path: string, body: Record<string, string>) => {
      const res = await api.post<LoginResponse>(path, body);
      setAccessToken(res.accessToken);
      changeUser(res.user);
      return res.user;
    },
    [changeUser],
  );

  const login = useCallback<AuthContextValue["login"]>(
    (email, password) =>
      startSession("/auth/login", { email: email.trim(), password }),
    [startSession],
  );

  const register = useCallback<AuthContextValue["register"]>(
    ({ email, password, fullName }) =>
      startSession("/auth/register", {
        email: email.trim(),
        password,
        fullName: fullName.trim(),
      }),
    [startSession],
  );

  const logout = useCallback(async () => {
    // Lỗi mạng thì vẫn đăng xuất trên trình duyệt này.
    await api.post("/auth/logout").catch(() => undefined);
    endSession();
    changeUser(null);
  }, [changeUser]);

  const refreshUser = useCallback(async () => {
    try {
      const profile = await fetchProfile();
      setUser(profile);
      return profile;
    } catch {
      return null;
    }
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      user: user ?? null,
      status:
        user === undefined
          ? "loading"
          : user
            ? "authenticated"
            : "unauthenticated",
      isAuthenticated: Boolean(user),
      hasRole: (role) => Boolean(user?.roles.includes(role)),
      login,
      register,
      logout,
      refreshUser,
    }),
    [user, login, register, logout, refreshUser],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth phải được dùng bên trong AuthProvider");
  }
  return ctx;
}
