import { beforeEach } from "vitest";

process.env.DATABASE_URL = process.env.TEST_DATABASE_URL ?? "postgresql://postgres@127.0.0.1:5432/horaires_test";
process.env.APP_URL = "https://horaires.test";

beforeEach(async () => {
  const { db } = await import("@/lib/db");
  const { outbox } = await import("@/lib/messaging");
  outbox.emails.length = 0;
  outbox.sms.length = 0;
  const { pushOutbox } = await import("@/lib/push");
  pushOutbox.length = 0;
  await db.$executeRawUnsafe(
    'TRUNCATE "RestaurantSnapshot", "AuditLog", "Message", "ConversationMember", "Conversation", "PushSubscription", "NotificationPref", "Notification", "Request", "TemplateShift", "WeekTemplate", "DayNote", "Shift", "AvailabilityException", "WeeklyAvailability", "Invitation", "EmployeePosition", "ManagedSection", "RestaurantAccess", "Position", "Section", "Restaurant", "Membership", "Organization", "Session", "LoginCode", "User" CASCADE',
  );
});
