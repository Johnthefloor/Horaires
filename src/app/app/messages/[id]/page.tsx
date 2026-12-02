import Link from "next/link";
import { notFound } from "next/navigation";
import { AutoRefresh, Composer, ScrollToEnd } from "@/components/Chat";
import { readConversation } from "@/lib/conversations";
import { ForbiddenError } from "@/lib/permissions";
import { requireUser } from "@/lib/session";

const fmt = new Intl.DateTimeFormat("fr-CA", { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "America/Toronto" });

export default async function ConversationPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await requireUser();
  const conv = await readConversation(user.id, id).catch((e) => {
    if (e instanceof ForbiddenError) notFound();
    throw e;
  });

  return (
    <div className="stack" style={{ maxWidth: 720 }}>
      <AutoRefresh />
      <Link href="/app/messages">← Messages</Link>
      <div>
        <h1 style={{ marginBottom: 2 }}>{conv.title}</h1>
        <span className="hint">
          {conv.restaurantName}
          {conv.participants !== null ? ` · groupe de ${conv.participants} personnes` : " · conversation privée"}
        </span>
      </div>
      <div className="chat" aria-live="polite">
        {conv.messages.length === 0 && <p className="muted">Aucun message. Écrivez le premier.</p>}
        {conv.messages.map((m) => (
          <div key={m.id} className={`bubble ${m.mine ? "mine" : ""}`}>
            {!m.mine && conv.kind !== "DIRECT" && <strong className="bubble-author">{m.author}</strong>}
            <span className="bubble-body">{m.body}</span>
            <span className="bubble-time">{fmt.format(m.at)}</span>
          </div>
        ))}
        <ScrollToEnd count={conv.messages.length} />
      </div>
      <Composer conversationId={conv.id} />
    </div>
  );
}
