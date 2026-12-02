export function Flash({ ok, erreur }: { ok?: string; erreur?: string }) {
  if (erreur) return <p role="alert" className="flash error">{erreur}</p>;
  if (ok) return <p role="status" className="flash ok">{ok}</p>;
  return null;
}

export type SearchParams = Promise<{ [key: string]: string | string[] | undefined }>;

export function one(v: string | string[] | undefined): string | undefined {
  return Array.isArray(v) ? v[0] : v;
}
