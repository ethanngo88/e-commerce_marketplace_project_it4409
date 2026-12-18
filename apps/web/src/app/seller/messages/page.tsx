"use client";

import { Suspense } from "react";
import { ChatWorkspace } from "@/components/chat/chat-workspace";

export default function SellerMessagesPage() {
  return (
    <Suspense
      fallback={<div className="h-[480px] animate-pulse rounded-xl bg-muted" />}
    >
      <ChatWorkspace scope="seller" className="h-[calc(100dvh-9rem)]" />
    </Suspense>
  );
}
