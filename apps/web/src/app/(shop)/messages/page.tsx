"use client";

import { Suspense } from "react";
import { ChatWorkspace } from "@/components/chat/chat-workspace";
import { AccountShell } from "@/components/shop/account-shell";

export default function MessagesPage() {
  return (
    <AccountShell>
      <Suspense
        fallback={<div className="h-[480px] animate-pulse rounded-xl bg-muted" />}
      >
        <ChatWorkspace scope="customer" />
      </Suspense>
    </AccountShell>
  );
}
