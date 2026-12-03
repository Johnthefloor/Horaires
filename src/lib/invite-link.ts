/** Témoin qui garde le dernier lien d'invitation quelques minutes, pour le copier. */
export const INVITE_LINK_COOKIE = "brigade-lien-invitation";

export function readInviteLink(raw: string | undefined): { name: string; url: string } | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as { name?: unknown; url?: unknown };
    return typeof v.name === "string" && typeof v.url === "string" && v.url.includes("/invitation/") ? { name: v.name, url: v.url } : null;
  } catch {
    return null;
  }
}
