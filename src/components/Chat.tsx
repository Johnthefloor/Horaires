"use client";

import { useRouter } from "next/navigation";
import { useActionState, useEffect, useRef } from "react";
import { sendMessageAction } from "@/app/app/messages/actions";

/** Recharge la conversation régulièrement, pour voir les nouveaux messages sans rafraîchir la page. */
export function AutoRefresh({ seconds = 8 }: { seconds?: number }) {
  const router = useRouter();
  useEffect(() => {
    const t = setInterval(() => {
      if (document.visibilityState === "visible") router.refresh();
    }, seconds * 1000);
    return () => clearInterval(t);
  }, [router, seconds]);
  return null;
}

export function ScrollToEnd({ count }: { count: number }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.scrollIntoView({ block: "end" });
  }, [count]);
  return <div ref={ref} />;
}

export function Composer({ conversationId }: { conversationId: string }) {
  const [state, action, pending] = useActionState(sendMessageAction, {});
  const formRef = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state.sentAt) formRef.current?.reset();
  }, [state.sentAt]);
  return (
    <form ref={formRef} action={action} className="composer">
      <input type="hidden" name="conversationId" value={conversationId} />
      {state.error && <p role="alert" className="flash error">{state.error}</p>}
      <div className="row" style={{ flexWrap: "nowrap", alignItems: "flex-end" }}>
        <label style={{ flex: 1 }}>
          <span className="sr-only">Message</span>
          <textarea
            name="body"
            rows={2}
            maxLength={2000}
            required
            placeholder="Écrire un message…"
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                e.currentTarget.form?.requestSubmit();
              }
            }}
          />
        </label>
        <button className="btn" type="submit" disabled={pending}>{pending ? "Envoi…" : "Envoyer"}</button>
      </div>
    </form>
  );
}
