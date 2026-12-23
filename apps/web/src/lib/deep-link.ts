export type DeepLink =
  | { kind: 'chat'; id: string }
  | { kind: 'rx'; id: string }
  | { kind: 'case'; id: string }
  | null;

export function resolveDeepLink(payload: unknown): DeepLink {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return null;
  const rec = payload as Record<string, unknown>;
  const consultationId = rec.consultationId;
  if (typeof consultationId === 'string' && consultationId.trim()) {
    return { kind: 'chat', id: consultationId.trim() };
  }
  const prescriptionId = rec.prescriptionId;
  if (typeof prescriptionId === 'string' && prescriptionId.trim()) {
    return { kind: 'rx', id: prescriptionId.trim() };
  }
  const appointmentId = rec.appointmentId;
  if (typeof appointmentId === 'string' && appointmentId.trim()) {
    return { kind: 'case', id: appointmentId.trim() };
  }
  return null;
}

export function deepLinkHref(link: Exclude<DeepLink, null>): string {
  if (link.kind === 'chat') return `/chat?c=${encodeURIComponent(link.id)}`;
  if (link.kind === 'rx') return `/rx?p=${encodeURIComponent(link.id)}`;
  return `/case?a=${encodeURIComponent(link.id)}`;
}

export function deepLinkLabel(link: Exclude<DeepLink, null>): string {
  if (link.kind === 'chat') return '💬 Open chat →';
  if (link.kind === 'rx') return '📝 View prescription →';
  return '🩺 Open case →';
}
