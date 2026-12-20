"use client";

import { useMutation } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { AccountShell } from "@/components/shop/account-shell";
import { AvatarUploader } from "@/components/user/avatar-uploader";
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
import { api, ApiError } from "@/lib/api";
import type { AuthUserProfile } from "@/types/shop";

function ProfileForms() {
  const { user, refreshUser } = useAuth();

  const [fullNameDraft, setFullNameDraft] = useState<string | null>(null);
  const [phoneDraft, setPhoneDraft] = useState<string | null>(null);
  const fullName = fullNameDraft ?? user?.fullName ?? "";
  const phone = phoneDraft ?? user?.phone ?? "";
  const [profileMsg, setProfileMsg] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmNewPassword, setConfirmNewPassword] = useState("");
  const [pwMsg, setPwMsg] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  const updateProfileMutation = useMutation({
    mutationFn: (payload: { fullName: string; phone: string | null }) =>
      api.patch<AuthUserProfile>("/users/me", payload),
    onSuccess: async () => {
      await refreshUser();
      setFullNameDraft(null);
      setPhoneDraft(null);
      setProfileMsg({
        type: "success",
        text: "Đã cập nhật thông tin cá nhân",
      });
    },
    onError: (err) => {
      setProfileMsg({
        type: "error",
        text:
          err instanceof ApiError
            ? err.message
            : "Không thể cập nhật thông tin",
      });
    },
  });

  const changePasswordMutation = useMutation({
    mutationFn: (payload: { currentPassword: string; newPassword: string }) =>
      api.patch("/users/me/password", payload),
    onSuccess: () => {
      setCurrentPassword("");
      setNewPassword("");
      setConfirmNewPassword("");
      setPwMsg({ type: "success", text: "Đổi mật khẩu thành công" });
    },
    onError: (err) => {
      setPwMsg({
        type: "error",
        text:
          err instanceof ApiError ? err.message : "Không thể đổi mật khẩu",
      });
    },
  });

  function handleProfileSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setProfileMsg(null);

    const trimmedName = fullName.trim();
    const trimmedPhone = phone.trim();

    if (trimmedName.length < 2 || trimmedName.length > 100) {
      setProfileMsg({
        type: "error",
        text: "Họ tên phải dài 2–100 ký tự",
      });
      return;
    }
    if (trimmedPhone && !/^0\d{9}$/.test(trimmedPhone)) {
      setProfileMsg({
        type: "error",
        text: "Số điện thoại phải gồm 10 chữ số và bắt đầu bằng 0",
      });
      return;
    }

    updateProfileMutation.mutate({
      fullName: trimmedName,
      phone: trimmedPhone ? trimmedPhone : null,
    });
  }

  function handlePasswordSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPwMsg(null);

    if (!currentPassword) {
      setPwMsg({ type: "error", text: "Vui lòng nhập mật khẩu hiện tại" });
      return;
    }
    if (newPassword.length < 8 || newPassword.length > 72) {
      setPwMsg({
        type: "error",
        text: "Mật khẩu mới phải dài 8–72 ký tự",
      });
      return;
    }
    if (new TextEncoder().encode(newPassword).length > 72) {
      setPwMsg({
        type: "error",
        text: "Mật khẩu mới không được vượt quá 72 byte UTF-8",
      });
      return;
    }
    if (!/[A-Za-z]/.test(newPassword) || !/\d/.test(newPassword)) {
      setPwMsg({
        type: "error",
        text: "Mật khẩu mới phải có ít nhất một chữ cái và một chữ số",
      });
      return;
    }
    if (confirmNewPassword !== newPassword) {
      setPwMsg({ type: "error", text: "Mật khẩu xác nhận không khớp" });
      return;
    }

    changePasswordMutation.mutate({ currentPassword, newPassword });
  }

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle>Hồ sơ cá nhân</CardTitle>
          <CardDescription>
            Quản lý ảnh đại diện, tên hiển thị và số điện thoại liên hệ của bạn.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-6">
          <AvatarUploader />
          <form onSubmit={handleProfileSubmit} className="max-w-md space-y-4">
            {profileMsg ? (
              <div
                className={
                  profileMsg.type === "success"
                    ? "rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-800"
                    : "rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive"
                }
              >
                {profileMsg.text}
              </div>
            ) : null}

            <div className="space-y-1.5">
              <label htmlFor="account-email" className="text-sm font-medium">
                Email
              </label>
              <Input
                id="account-email"
                type="email"
                value={user?.email ?? ""}
                disabled
                className="h-9"
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="profile-fullname"
                className="text-sm font-medium"
              >
                Họ và tên
              </label>
              <Input
                id="profile-fullname"
                value={fullName}
                onChange={(e) => setFullNameDraft(e.target.value)}
                className="h-9"
                data-testid="account-fullname-input"
                required
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="profile-phone" className="text-sm font-medium">
                Số điện thoại
              </label>
              <Input
                id="profile-phone"
                value={phone}
                onChange={(e) => setPhoneDraft(e.target.value)}
                placeholder="0901234567"
                className="h-9"
                data-testid="account-phone-input"
              />
            </div>

            <Button
              type="submit"
              disabled={updateProfileMutation.isPending}
              data-testid="account-profile-submit"
            >
              {updateProfileMutation.isPending
                ? "Đang lưu..."
                : "Lưu thay đổi"}
            </Button>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Đổi mật khẩu</CardTitle>
          <CardDescription>
            Thay đổi mật khẩu đăng nhập và thu hồi các phiên ở thiết bị khác.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handlePasswordSubmit} className="max-w-md space-y-4">
            {pwMsg ? (
              <div
                className={
                  pwMsg.type === "success"
                    ? "rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-800"
                    : "rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive"
                }
              >
                {pwMsg.text}
              </div>
            ) : null}

            <div className="space-y-1.5">
              <label htmlFor="pw-current" className="text-sm font-medium">
                Mật khẩu hiện tại
              </label>
              <Input
                id="pw-current"
                type="password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                className="h-9"
                required
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="pw-new" className="text-sm font-medium">
                Mật khẩu mới
              </label>
              <Input
                id="pw-new"
                type="password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="8–72 ký tự, gồm chữ và số"
                className="h-9"
                required
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="pw-confirm" className="text-sm font-medium">
                Xác nhận mật khẩu mới
              </label>
              <Input
                id="pw-confirm"
                type="password"
                value={confirmNewPassword}
                onChange={(e) => setConfirmNewPassword(e.target.value)}
                className="h-9"
                required
              />
            </div>

            <Button
              type="submit"
              variant="outline"
              disabled={changePasswordMutation.isPending}
            >
              {changePasswordMutation.isPending
                ? "Đang cập nhật..."
                : "Đổi mật khẩu"}
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}

export default function AccountPage() {
  return (
    <AccountShell>
      <ProfileForms />
    </AccountShell>
  );
}
