import {
  pgTable,
  serial,
  text,
  timestamp,
  date,
  time,
  integer,
  real,
  boolean,
  jsonb,
  index,
  pgEnum,
  unique,
  type AnyPgColumn,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";

export const roleEnum = pgEnum("role", ["owner", "carpenter"]);
export const projectStatusEnum = pgEnum("project_status", ["planned", "active", "completed"]);
export const timeEntryTypeEnum = pgEnum("time_entry_type", ["work", "break"]);
export const timeEntryApprovalEnum = pgEnum("time_entry_approval", ["pending", "approved"]);
export const taskStatusEnum = pgEnum("task_status", ["not_started", "in_progress", "completed"]);
export const scheduleActivityActionEnum = pgEnum("schedule_activity_action", ["created", "moved", "deleted"]);
export const timeEntryActivityActionEnum = pgEnum("time_entry_activity_action", ["created", "updated", "approved", "deleted"]);
export const messageTypeEnum = pgEnum("message_type", ["broadcast", "direct"]);
export const materialRequestStatusEnum = pgEnum("material_request_status", ["pending", "approved", "rejected", "fulfilled"]);
export const materialRequestUrgencyEnum = pgEnum("material_request_urgency", ["normal", "urgent"]);
export const extraWorkStatusEnum = pgEnum("extra_work_status", ["open", "completed"]);
export const customerTypeEnum = pgEnum("customer_type", ["private", "business"]);
export const customerInquiryStatusEnum = pgEnum("customer_inquiry_status", [
  "new",
  "contacted",
  "quoted",
  "converted",
  "closed",
]);
export const inquiryPriorityEnum = pgEnum("inquiry_priority", ["low", "medium", "high"]);
export const communicationChannelEnum = pgEnum("communication_channel", ["email", "sms", "manual"]);
export const communicationStatusEnum = pgEnum("communication_status", ["sent", "delivered", "bounced", "failed", "logged"]);
export const quoteStatusEnum = pgEnum("quote_status", ["draft", "sent", "accepted", "rejected"]);
export const quoteTemplateEnum = pgEnum("quote_template", ["standard", "minimal", "detailed"]);
export const qaChecklistStatusEnum = pgEnum("qa_checklist_status", ["draft", "sent", "signed"]);
export const photoQaStatusEnum = pgEnum("photo_qa_status", ["ok", "deviation", "not_relevant"]);

// The tenant root - one row per firm using the platform. Every tenant-owned
// table below carries its own organizationId (denormalized, not derived via
// joins - see CLAUDE.md) pointing back here. Columns and defaults mirror the
// single-row company_settings table this replaces (see the migration that
// backfills from it).
export const organizations = pgTable(
  "organizations",
  {
    id: serial("id").primaryKey(),
    name: text("name").notNull(),
    slug: text("slug").notNull().unique().default(sql`gen_random_uuid()`),
    cvr: text("cvr"),
    address: text("address"),
    logoUrl: text("logo_url"),
    // 37 = the real work week (Mon-Thu 07:00-15:00 + Fri 07:00-12:00).
    weeklyHoursTarget: integer("weekly_hours_target").notNull().default(37),
    // Kroner paid per potential-bonus hour on the Project/Etape/Blok time-target
    // feature (see lib/time-balance.ts computeBonusAmount) - a real, not an
    // integer, since a per-hour rate is a normal place for a non-whole number.
    bonusRatePerHour: real("bonus_rate_per_hour").notNull().default(25),
    // Opaque token for the embeddable public contact-form endpoint (Phase C) -
    // same shape as quotes.accessToken: null until the owner first opens the
    // embed-code panel, regenerable to invalidate a previously embedded copy.
    publicFormKey: text("public_form_key").unique(),
    // Customer-facing billing rates for generateInvoiceFromProject (Phase H) -
    // null until the owner sets both in Indstillinger; generating an invoice
    // from a project (rather than from an already-priced quote) is refused
    // until then rather than inventing a rate. Distinct from userCostRates,
    // which is the firm's internal pay-the-carpenter cost, never shown to a
    // customer. See lib/data/invoices.ts.
    defaultHourlyBillingRate: real("default_hourly_billing_rate"),
    defaultMaterialMarkupPercent: real("default_material_markup_percent"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => ({
    cvrIdx: index("organizations_cvr_idx").on(t.cvr),
  })
);

export const users = pgTable(
  "users",
  {
    id: serial("id").primaryKey(),
    organizationId: integer("organization_id").notNull().references(() => organizations.id),
    name: text("name").notNull(),
    // Display handle, not the login identifier (that's email - see auth.ts).
    // Stored pre-normalized (trimmed, lowercased) so uniqueness and lookup
    // are both plain equality - see lib/username.ts. Unique per organization,
    // not globally - see the composite unique index below.
    username: text("username").notNull(),
    // The login identifier (see auth.ts's Credentials provider), globally
    // unique rather than scoped per organization like username. Every write
    // path (createCarpenter, updateOwnProfile, db/seed.ts) normalizes via
    // lib/username.ts's normalizeEmail before storing, so this plain unique
    // constraint is effectively case-insensitive in practice.
    email: text("email").notNull().unique(),
    passwordHash: text("password_hash").notNull(),
    role: roleEnum("role").notNull(),
    avatarUrl: text("avatar_url"),
    phone: text("phone"),
    // Everything with createdAt after this is "unread" in the notification bell.
    // A single cursor (not per-notification-id) - same simple pattern as
    // messageReadCursors, sized to what the bell actually needs.
    notificationsReadAt: timestamp("notifications_read_at"),
    // Null until the user dismisses the one-time welcome dialog shown on their
    // first login after it shipped - set once, never cleared.
    welcomeSeenAt: timestamp("welcome_seen_at"),
    // Null = the carpenter baseline, unchanged from today. Set = this person
    // additionally holds whatever lib/permissions.ts keys the referenced role
    // grants (see lib/data/permissions.ts's hasPermission) - purely additive,
    // never consulted for an owner (role === "owner" always short-circuits).
    customRoleId: integer("custom_role_id").references((): AnyPgColumn => roles.id),
    // Null = active. Set when the owner archives a carpenter who has left the
    // firm - excludes them from "all active employees" pickers (new-project
    // default assignment, the Kalender shift dialog's carpenter list) without
    // touching their login, history, or past time entries. Never set on an
    // owner account - there is only ever one.
    archivedAt: timestamp("archived_at"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => ({
    uniq: unique().on(t.organizationId, t.username),
    organizationIdRoleIdx: index("users_organization_id_role_idx").on(t.organizationId, t.role),
    customRoleIdIdx: index("users_custom_role_id_idx").on(t.customRoleId),
  })
);

// Customers (CRM). A customer is a private person or a business the firm works
// for; contacts, addresses, notes, inquiries and communications all hang off
// one customer. Defined before projects so projects can point at them.
export const customers = pgTable(
  "customers",
  {
    id: serial("id").primaryKey(),
    organizationId: integer("organization_id").notNull().references(() => organizations.id),
    type: customerTypeEnum("type").notNull(),
    name: text("name").notNull(),
    cvr: text("cvr"),
    email: text("email"),
    phone: text("phone"),
    // Customer-level discount. Null = no discount. Percent as a real (e.g. 10 = 10%).
    discountPercent: real("discount_percent"),
    discountNote: text("discount_note"),
    // Net payment days. Null = use the platform default (14, applied where an
    // invoice's due date is computed - see lib/data/invoices.ts's sendInvoice).
    paymentTermsDays: integer("payment_terms_days"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => ({
    organizationIdIdx: index("customers_organization_id_idx").on(t.organizationId),
  })
);

export const customerContacts = pgTable(
  "customer_contacts",
  {
    id: serial("id").primaryKey(),
    organizationId: integer("organization_id").notNull().references(() => organizations.id),
    customerId: integer("customer_id").notNull().references(() => customers.id),
    name: text("name").notNull(),
    title: text("title"),
    email: text("email"),
    phone: text("phone"),
    isPrimary: boolean("is_primary").notNull().default(false),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => ({
    customerIdIdx: index("customer_contacts_customer_id_idx").on(t.customerId),
    organizationIdIdx: index("customer_contacts_organization_id_idx").on(t.organizationId),
  })
);

export const customerAddresses = pgTable(
  "customer_addresses",
  {
    id: serial("id").primaryKey(),
    organizationId: integer("organization_id").notNull().references(() => organizations.id),
    customerId: integer("customer_id").notNull().references(() => customers.id),
    label: text("label"),
    address: text("address").notNull(),
    isBilling: boolean("is_billing").notNull().default(false),
    // Danish EAN (GLN) location number, when the customer has one.
    ean: text("ean"),
    // Owner-entered coordinates (e.g. pasted from Google Maps), used by the
    // GPS check-in feature to match a carpenter's location to this address.
    // Null until the owner fills them in.
    latitude: real("latitude"),
    longitude: real("longitude"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => ({
    customerIdIdx: index("customer_addresses_customer_id_idx").on(t.customerId),
    organizationIdIdx: index("customer_addresses_organization_id_idx").on(t.organizationId),
  })
);

export const customerNotes = pgTable(
  "customer_notes",
  {
    id: serial("id").primaryKey(),
    organizationId: integer("organization_id").notNull().references(() => organizations.id),
    customerId: integer("customer_id").notNull().references(() => customers.id),
    userId: integer("user_id").notNull().references(() => users.id),
    body: text("body").notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => ({
    customerIdIdx: index("customer_notes_customer_id_idx").on(t.customerId),
    organizationIdIdx: index("customer_notes_organization_id_idx").on(t.organizationId),
    userIdIdx: index("customer_notes_user_id_idx").on(t.userId),
  })
);

// An inbound enquiry. customerId is null until the enquiry is matched to (or
// converted into) a customer.
export const customerInquiries = pgTable(
  "customer_inquiries",
  {
    id: serial("id").primaryKey(),
    organizationId: integer("organization_id").notNull().references(() => organizations.id),
    customerId: integer("customer_id").references(() => customers.id),
    contactName: text("contact_name"),
    contactEmail: text("contact_email"),
    contactPhone: text("contact_phone"),
    subject: text("subject").notNull(),
    description: text("description"),
    status: customerInquiryStatusEnum("status").notNull().default("new"),
    followUpAt: timestamp("follow_up_at"),
    // Pipeline fields (percent as a plain integer, not customers.discountPercent's
    // real - a win probability has no fractional-percent use case here).
    winProbabilityPercent: integer("win_probability_percent"),
    expectedValueDkk: real("expected_value_dkk"),
    priority: inquiryPriorityEnum("priority"),
    expectedCloseDate: date("expected_close_date"),
    // Set once by convertInquiryToQuote; lets the UI link straight to the
    // quote a converted inquiry produced instead of a dead-end status badge.
    convertedQuoteId: integer("converted_quote_id").references((): AnyPgColumn => quotes.id),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => ({
    customerIdIdx: index("customer_inquiries_customer_id_idx").on(t.customerId),
    convertedQuoteIdIdx: index("customer_inquiries_converted_quote_id_idx").on(t.convertedQuoteId),
    organizationIdIdx: index("customer_inquiries_organization_id_idx").on(t.organizationId),
  })
);

// A message sent to (or logged for) a customer. providerMessageId is the id
// returned by the email/SMS provider, used to match delivery-status webhooks -
// unique, since a webhook updates whichever row carries it. Null for manual logs.
export const customerCommunications = pgTable(
  "customer_communications",
  {
    id: serial("id").primaryKey(),
    organizationId: integer("organization_id").notNull().references(() => organizations.id),
    customerId: integer("customer_id").notNull().references(() => customers.id),
    channel: communicationChannelEnum("channel").notNull(),
    subject: text("subject"),
    body: text("body").notNull(),
    sentByUserId: integer("sent_by_user_id").notNull().references(() => users.id),
    providerMessageId: text("provider_message_id").unique(),
    status: communicationStatusEnum("status").notNull().default("logged"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => ({
    customerIdIdx: index("customer_communications_customer_id_idx").on(t.customerId),
    organizationIdIdx: index("customer_communications_organization_id_idx").on(t.organizationId),
    sentByUserIdIdx: index("customer_communications_sent_by_user_id_idx").on(t.sentByUserId),
  })
);

export const projects = pgTable(
  "projects",
  {
    id: serial("id").primaryKey(),
    organizationId: integer("organization_id").notNull().references(() => organizations.id),
    name: text("name").notNull(),
    address: text("address").notNull(),
    description: text("description"),
    status: projectStatusEnum("status").notNull().default("planned"),
    startDate: date("start_date"),
    endDate: date("end_date"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    // The customer this project is for, and which of that customer's addresses
    // it is built at. Both nullable: existing projects predate the CRM.
    customerId: integer("customer_id").references(() => customers.id),
    customerAddressId: integer("customer_address_id").references(() => customerAddresses.id),
    // A phase of a bigger project (its own address/status/dates) points back at
    // the umbrella project via this column - "Etape". A project may itself have
    // an Etape as its parent too, giving a fixed two-level subdivision (Project
    // -> Etape -> Blok/Hustype/whatever the owner names it - it's just this same
    // free-text `name`, one level deeper). A third level is refused - enforced
    // in lib/data/projects.ts, not at the schema level.
    parentProjectId: integer("parent_project_id").references((): AnyPgColumn => projects.id),
    // The bonus/time-target budget for this node (a plain project, an Etape, or
    // a Blok - same "any level of the tree" convention as extraWorkCases.projectId).
    // Minutes, not decimal hours, to match productionMinutes/extraMinutes below -
    // target and actual are always compared in the same unit. Null = no target
    // set, the time-target feature simply doesn't render for this node.
    targetMinutes: integer("target_minutes"),
  },
  (t) => ({
    customerIdIdx: index("projects_customer_id_idx").on(t.customerId),
    customerAddressIdIdx: index("projects_customer_address_id_idx").on(t.customerAddressId),
    organizationIdStatusIdx: index("projects_organization_id_status_idx").on(t.organizationId, t.status),
    parentProjectIdIdx: index("projects_parent_project_id_idx").on(t.parentProjectId),
  })
);

export const projectAssignments = pgTable(
  "project_assignments",
  {
    id: serial("id").primaryKey(),
    organizationId: integer("organization_id").notNull().references(() => organizations.id),
    projectId: integer("project_id").notNull().references(() => projects.id),
    userId: integer("user_id").notNull().references(() => users.id),
    // Null = currently assigned. Set when the owner removes this carpenter from
    // the project going forward (via the team-management UI) - the row itself
    // is kept, never hard-deleted, so past access to this project's history
    // (getProjectDetail's non-owner check deliberately ignores this column) and
    // any time entries already logged stay intact. Forward-looking gates
    // (getProjectAssignees, listMyProjects, logging new time) filter it out.
    // ensureProjectAssignment (the scheduling side effect) never clears this -
    // only the explicit "Tilføj" action does, so a removed carpenter is never
    // silently re-added just by being scheduled again.
    removedAt: timestamp("removed_at"),
  },
  (t) => ({
    projectIdUserIdIdx: index("project_assignments_project_id_user_id_idx").on(t.projectId, t.userId),
    userIdRemovedAtIdx: index("project_assignments_user_id_removed_at_idx").on(t.userId, t.removedAt),
    organizationIdRemovedAtIdx: index("project_assignments_organization_id_removed_at_idx").on(t.organizationId, t.removedAt),
  })
);

export const scheduleEntries = pgTable(
  "schedule_entries",
  {
    id: serial("id").primaryKey(),
    organizationId: integer("organization_id").notNull().references(() => organizations.id),
    projectId: integer("project_id").notNull().references(() => projects.id),
    userId: integer("user_id").notNull().references(() => users.id),
    date: date("date").notNull(),
    startTime: time("start_time").notNull(),
    endTime: time("end_time").notNull(),
  },
  (t) => ({
    organizationIdDateIdx: index("schedule_entries_organization_id_date_idx").on(t.organizationId, t.date),
    userIdDateIdx: index("schedule_entries_user_id_date_idx").on(t.userId, t.date),
    projectIdIdx: index("schedule_entries_project_id_idx").on(t.projectId),
  })
);

export const scheduleActivity = pgTable(
  "schedule_activity",
  {
    id: serial("id").primaryKey(),
    organizationId: integer("organization_id").notNull().references(() => organizations.id),
    action: scheduleActivityActionEnum("action").notNull(),
    actorUserId: integer("actor_user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    targetUserId: integer("target_user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    projectId: integer("project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
    date: date("date").notNull(),
    startTime: time("start_time").notNull(),
    endTime: time("end_time").notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => ({
    organizationIdCreatedAtIdx: index("schedule_activity_organization_id_created_at_idx").on(t.organizationId, t.createdAt),
    targetUserIdCreatedAtIdx: index("schedule_activity_target_user_id_created_at_idx").on(t.targetUserId, t.createdAt),
    actorUserIdIdx: index("schedule_activity_actor_user_id_idx").on(t.actorUserId),
    projectIdIdx: index("schedule_activity_project_id_idx").on(t.projectId),
  })
);

// A separately tracked piece of work (e.g. "Flyt døråbning") that isn't part
// of the normal Project -> Etape -> Blok production plan. projectId can point
// at any level of that tree (a whole project, one Etape, or one Blok) - that
// alone is what "attach to the relevant stage/block where appropriate" means
// here, no separate stage/block column needed on the case itself.
export const extraWorkCases = pgTable(
  "extra_work_cases",
  {
    id: serial("id").primaryKey(),
    organizationId: integer("organization_id").notNull().references(() => organizations.id),
    projectId: integer("project_id").notNull().references(() => projects.id),
    title: text("title").notNull(),
    description: text("description"),
    status: extraWorkStatusEnum("status").notNull().default("open"),
    createdBy: integer("created_by").notNull().references(() => users.id),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => ({
    projectIdIdx: index("extra_work_cases_project_id_idx").on(t.projectId),
    organizationIdStatusIdx: index("extra_work_cases_organization_id_status_idx").on(t.organizationId, t.status),
    createdByIdx: index("extra_work_cases_created_by_idx").on(t.createdBy),
  })
);

/**
 * Secondary project-tree nodes a case is also relevant to, beyond its own
 * primary extraWorkCases.projectId - for work that genuinely spans more than
 * one Blok (e.g. "BLOK 2 & 3, Opretning af tagfod"). Purely a visibility
 * tag: it makes the case show up (with its real logged hours) in every
 * tagged node's Ekstraopgaver panel too. It never feeds the bonus/time-target
 * engine - that still reads only timeEntries.projectId, which still mirrors
 * the case's one primary projectId exactly as before, so a case tagged to
 * several Bloks can never double-count its hours in any Mål/Brugt/bonus figure.
 */
export const extraWorkCaseTags = pgTable(
  "extra_work_case_tags",
  {
    id: serial("id").primaryKey(),
    organizationId: integer("organization_id").notNull().references(() => organizations.id),
    extraWorkCaseId: integer("extra_work_case_id")
      .notNull()
      .references(() => extraWorkCases.id, { onDelete: "cascade" }),
    projectId: integer("project_id").notNull().references(() => projects.id),
  },
  (t) => ({
    uniq: unique().on(t.extraWorkCaseId, t.projectId),
    projectIdIdx: index("extra_work_case_tags_project_id_idx").on(t.projectId),
    organizationIdIdx: index("extra_work_case_tags_organization_id_idx").on(t.organizationId),
  })
);

export const timeEntries = pgTable(
  "time_entries",
  {
    id: serial("id").primaryKey(),
    organizationId: integer("organization_id").notNull().references(() => organizations.id),
    userId: integer("user_id").notNull().references(() => users.id),
    // For a normal entry, whichever project-tree level the work was logged
    // against (a plain project, an Etape, or a Blok). For an extra-work entry,
    // the same level the extra-work case itself targets - set server-side from
    // extraWorkCaseId, never trusted from the caller, so a time entry can never
    // reference a different project than its own extra-work case.
    projectId: integer("project_id").notNull().references(() => projects.id),
    type: timeEntryTypeEnum("type").notNull(),
    startedAt: timestamp("started_at").notNull(),
    endedAt: timestamp("ended_at"),
    activity: text("activity"),
    approvalStatus: timeEntryApprovalEnum("approval_status").notNull().default("pending"),
    // NULL = normal production work. Set = this hour was logged against that
    // extra-work case instead, and is therefore excluded from the future bonus
    // calculation - see bonusEligible.
    extraWorkCaseId: integer("extra_work_case_id").references(() => extraWorkCases.id),
    // Stored, not derived, so the eventual bonus calculation has one simple
    // reliable field to read - true for all pre-existing entries (extra work
    // didn't exist as a concept before this column), false whenever
    // extraWorkCaseId is set. The pairing is enforced together by a CHECK
    // constraint added by hand in the migration (see drizzle/ - a raw
    // sql`...` a `pgTable` third argument can express, but simpler to review
    // as migration SQL directly since drizzle-kit won't regenerate it anyway).
    bonusEligible: boolean("bonus_eligible").notNull().default(true),
  },
  (t) => ({
    organizationIdStartedAtIdx: index("time_entries_organization_id_started_at_idx").on(t.organizationId, t.startedAt),
    userIdStartedAtIdx: index("time_entries_user_id_started_at_idx").on(t.userId, t.startedAt),
    projectIdStartedAtIdx: index("time_entries_project_id_started_at_idx").on(t.projectId, t.startedAt),
    extraWorkCaseIdIdx: index("time_entries_extra_work_case_id_idx").on(t.extraWorkCaseId),
  })
);

export const timeEntryActivity = pgTable(
  "time_entry_activity",
  {
    id: serial("id").primaryKey(),
    organizationId: integer("organization_id").notNull().references(() => organizations.id),
    action: timeEntryActivityActionEnum("action").notNull(),
    actorUserId: integer("actor_user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    targetUserId: integer("target_user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    projectId: integer("project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
    date: date("date").notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => ({
    organizationIdCreatedAtIdx: index("time_entry_activity_organization_id_created_at_idx").on(t.organizationId, t.createdAt),
    actorUserIdIdx: index("time_entry_activity_actor_user_id_idx").on(t.actorUserId),
    targetUserIdIdx: index("time_entry_activity_target_user_id_idx").on(t.targetUserId),
    projectIdIdx: index("time_entry_activity_project_id_idx").on(t.projectId),
  })
);

export const tasks = pgTable(
  "tasks",
  {
    id: serial("id").primaryKey(),
    organizationId: integer("organization_id").notNull().references(() => organizations.id),
    projectId: integer("project_id").notNull().references(() => projects.id),
    title: text("title").notNull(),
    status: taskStatusEnum("status").notNull().default("not_started"),
    position: integer("position").notNull().default(0),
    assignedTo: integer("assigned_to").references(() => users.id),
  },
  (t) => ({
    projectIdIdx: index("tasks_project_id_idx").on(t.projectId),
    organizationIdIdx: index("tasks_organization_id_idx").on(t.organizationId),
    assignedToIdx: index("tasks_assigned_to_idx").on(t.assignedTo),
  })
);

// A versioned, sendable QA report for a project - same shape as quotes'
// own versioning + token-based customer response (accessToken/sentAt/
// signedAt+signedByName+signedByIp mirror quotes' respondedAt/
// respondedByName/respondedByIp), since a QA report is the same kind of
// document sent to a customer who responds via an opaque link.
export const qaChecklists = pgTable(
  "qa_checklists",
  {
    id: serial("id").primaryKey(),
    organizationId: integer("organization_id").notNull().references(() => organizations.id),
    projectId: integer("project_id").notNull().references(() => projects.id),
    version: integer("version").notNull().default(1),
    status: qaChecklistStatusEnum("status").notNull().default("draft"),
    accessToken: text("access_token").unique(),
    sentAt: timestamp("sent_at"),
    signedAt: timestamp("signed_at"),
    signedByName: text("signed_by_name"),
    signedByIp: text("signed_by_ip"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => ({
    projectIdIdx: index("qa_checklists_project_id_idx").on(t.projectId),
    organizationIdIdx: index("qa_checklists_organization_id_idx").on(t.organizationId),
  })
);

export const qaChecklistItems = pgTable(
  "qa_checklist_items",
  {
    id: serial("id").primaryKey(),
    organizationId: integer("organization_id").notNull().references(() => organizations.id),
    checklistId: integer("checklist_id").notNull().references(() => qaChecklists.id),
    description: text("description").notNull(),
    position: integer("position").notNull().default(0),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => ({
    checklistIdIdx: index("qa_checklist_items_checklist_id_idx").on(t.checklistId),
    organizationIdIdx: index("qa_checklist_items_organization_id_idx").on(t.organizationId),
  })
);

export const projectPhotos = pgTable(
  "project_photos",
  {
    id: serial("id").primaryKey(),
    organizationId: integer("organization_id").notNull().references(() => organizations.id),
    projectId: integer("project_id").notNull().references(() => projects.id),
    userId: integer("user_id").notNull().references(() => users.id),
    blobUrl: text("blob_url").notNull(),
    note: text("note"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    // At most one of these two is set - a photo may optionally be tagged to
    // the specific task or extra-work case it documents, within whichever
    // project-tree node (project/Etape/Blok) it's already scoped to via
    // projectId above. Enforced together by a hand-written CHECK constraint
    // (see drizzle/ - same convention as time_entries.bonusEligible). SET NULL
    // on delete: a photo must never be silently destroyed just because the
    // task or case it was tagged to was removed.
    taskId: integer("task_id").references(() => tasks.id, { onDelete: "set null" }),
    extraWorkCaseId: integer("extra_work_case_id").references(() => extraWorkCases.id, { onDelete: "set null" }),
    // QA review fields, independent of taskId/extraWorkCaseId above (those
    // answer "what does this photo document"; these answer "what did QA
    // review find") - a photo can carry both a task tag and a QA tag at
    // once, so these are deliberately left out of that pair's CHECK
    // constraint. All three default to null/untagged for every photo
    // uploaded before this phase.
    qaStatus: photoQaStatusEnum("qa_status"),
    checklistItemId: integer("checklist_item_id").references((): AnyPgColumn => qaChecklistItems.id, { onDelete: "set null" }),
    // Set only on the later "after" (repair) photo, pointing back at the
    // "before" (deviation) photo it resolves - one-directional by
    // convention, so "is this deviation fixed" is a simple reverse lookup.
    pairedPhotoId: integer("paired_photo_id").references((): AnyPgColumn => projectPhotos.id, { onDelete: "set null" }),
    // Client-generated (crypto.randomUUID()/lib/uuid.ts's fallback), set only
    // by the carpenter offline-queue path (components/carpenter/offline-photo-gallery.tsx) -
    // null for every other caller. A unique column doesn't conflict on null,
    // so ordinary uploads are unaffected. Lets a retry of a queued upload
    // whose response was lost after the server already committed (final-
    // review finding I3) return the original row instead of inserting a
    // second one - same pattern as projectNotes.idempotencyKey.
    idempotencyKey: text("idempotency_key").unique(),
  },
  (t) => ({
    projectIdCreatedAtIdx: index("project_photos_project_id_created_at_idx").on(t.projectId, t.createdAt),
    organizationIdIdx: index("project_photos_organization_id_idx").on(t.organizationId),
    checklistItemIdIdx: index("project_photos_checklist_item_id_idx").on(t.checklistItemId),
    userIdIdx: index("project_photos_user_id_idx").on(t.userId),
    taskIdIdx: index("project_photos_task_id_idx").on(t.taskId),
    extraWorkCaseIdIdx: index("project_photos_extra_work_case_id_idx").on(t.extraWorkCaseId),
    pairedPhotoIdIdx: index("project_photos_paired_photo_id_idx").on(t.pairedPhotoId),
  })
);

export const projectDocuments = pgTable(
  "project_documents",
  {
    id: serial("id").primaryKey(),
    organizationId: integer("organization_id").notNull().references(() => organizations.id),
    projectId: integer("project_id").notNull().references(() => projects.id),
    uploadedBy: integer("uploaded_by").notNull().references(() => users.id),
    blobUrl: text("blob_url").notNull(),
    filename: text("filename").notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => ({
    projectIdCreatedAtIdx: index("project_documents_project_id_created_at_idx").on(t.projectId, t.createdAt),
    organizationIdIdx: index("project_documents_organization_id_idx").on(t.organizationId),
    uploadedByIdx: index("project_documents_uploaded_by_idx").on(t.uploadedBy),
  })
);

export const projectNotes = pgTable(
  "project_notes",
  {
    id: serial("id").primaryKey(),
    organizationId: integer("organization_id").notNull().references(() => organizations.id),
    projectId: integer("project_id").notNull().references(() => projects.id),
    userId: integer("user_id").notNull().references(() => users.id),
    body: text("body").notNull(),
    // Client-generated (crypto.randomUUID()), set only by a carpenter's
    // offline-queued save (components/carpenter/offline-note-list.tsx) so a
    // retried/replayed queue entry can never create a second row for one
    // carpenter keystroke sequence. Null for every other caller (the owner
    // side never sets one) - a unique column doesn't conflict on null, so
    // ordinary non-idempotent inserts are unaffected.
    idempotencyKey: text("idempotency_key").unique(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => ({
    projectIdCreatedAtIdx: index("project_notes_project_id_created_at_idx").on(t.projectId, t.createdAt),
    organizationIdIdx: index("project_notes_organization_id_idx").on(t.organizationId),
    userIdIdx: index("project_notes_user_id_idx").on(t.userId),
  })
);

export const messages = pgTable(
  "messages",
  {
    id: serial("id").primaryKey(),
    organizationId: integer("organization_id").notNull().references(() => organizations.id),
    type: messageTypeEnum("type").notNull(),
    senderUserId: integer("sender_user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    // The other party of a direct message. Null for a broadcast — its recipient is everyone.
    recipientUserId: integer("recipient_user_id").references(() => users.id, { onDelete: "cascade" }),
    body: text("body"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => ({
    organizationIdTypeIdx: index("messages_organization_id_type_idx").on(t.organizationId, t.type),
    senderUserIdIdx: index("messages_sender_user_id_idx").on(t.senderUserId),
    recipientUserIdIdx: index("messages_recipient_user_id_idx").on(t.recipientUserId),
  })
);

export const messageAttachments = pgTable(
  "message_attachments",
  {
    id: serial("id").primaryKey(),
    messageId: integer("message_id").notNull().references(() => messages.id, { onDelete: "cascade" }),
    blobUrl: text("blob_url").notNull(),
    filename: text("filename").notNull(),
    contentType: text("content_type").notNull(),
  },
  (t) => ({
    messageIdIdx: index("message_attachments_message_id_idx").on(t.messageId),
  })
);

// Tracks, per viewer and per thread, the last time that thread was opened —
// used to compute unread counts. One row per (userId, otherUserId) pair;
// otherUserId null means "the broadcast feed". Upserted in application code
// (see markThreadRead) rather than a DB unique constraint — Postgres treats
// every NULL as distinct under a unique index, which would let broadcast
// rows duplicate.
export const messageReadCursors = pgTable(
  "message_read_cursors",
  {
    id: serial("id").primaryKey(),
    userId: integer("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    otherUserId: integer("other_user_id").references(() => users.id, { onDelete: "cascade" }),
    lastReadAt: timestamp("last_read_at").notNull().defaultNow(),
  },
  (t) => ({
    userIdOtherUserIdIdx: index("message_read_cursors_user_id_other_user_id_idx").on(t.userId, t.otherUserId),
    otherUserIdIdx: index("message_read_cursors_other_user_id_idx").on(t.otherUserId),
  })
);

export const materialRequests = pgTable(
  "material_requests",
  {
    id: serial("id").primaryKey(),
    organizationId: integer("organization_id").notNull().references(() => organizations.id),
    projectId: integer("project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
    requestedBy: integer("requested_by").notNull().references(() => users.id, { onDelete: "cascade" }),
    item: text("item").notNull(),
    quantity: text("quantity").notNull(),
    urgency: materialRequestUrgencyEnum("urgency").notNull().default("normal"),
    note: text("note"),
    status: materialRequestStatusEnum("status").notNull().default("pending"),
    decidedBy: integer("decided_by").references(() => users.id, { onDelete: "set null" }),
    decidedAt: timestamp("decided_at"),
    // Durable link to a matched catalog item (Phase F), set by the owner via
    // setMaterialRequestCatalogItem - null for the original free-text-only
    // request, which is still the normal case and unaffected by this column.
    catalogItemId: integer("catalog_item_id").references((): AnyPgColumn => supplierCatalogItems.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => ({
    organizationIdStatusIdx: index("material_requests_organization_id_status_idx").on(t.organizationId, t.status),
    projectIdIdx: index("material_requests_project_id_idx").on(t.projectId),
    requestedByIdx: index("material_requests_requested_by_idx").on(t.requestedBy),
    organizationIdDecidedAtIdx: index("material_requests_organization_id_decided_at_idx").on(t.organizationId, t.decidedAt),
    decidedByIdx: index("material_requests_decided_by_idx").on(t.decidedBy),
    catalogItemIdIdx: index("material_requests_catalog_item_id_idx").on(t.catalogItemId),
  })
);

// People carpenters may need to call (e.g. a building caretaker) who aren't
// app users - no login, no role, just a name/title/phone for the Kontakter
// page. Owner-managed from Indstillinger.
export const externalContacts = pgTable(
  "external_contacts",
  {
    id: serial("id").primaryKey(),
    organizationId: integer("organization_id").notNull().references(() => organizations.id),
    name: text("name").notNull(),
    title: text("title"),
    phone: text("phone"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => ({
    organizationIdIdx: index("external_contacts_organization_id_idx").on(t.organizationId),
  })
);

// A priced quote ("tilbud") for a customer, with its own versioned line
// items. Sent to the customer via a one-time accessToken link that lets them
// accept or reject without an account; acceptance converts the quote into a
// real project (projectId below, set once that happens).
export const quotes = pgTable(
  "quotes",
  {
    id: serial("id").primaryKey(),
    organizationId: integer("organization_id").notNull().references(() => organizations.id),
    customerId: integer("customer_id").notNull().references(() => customers.id),
    customerAddressId: integer("customer_address_id").references(() => customerAddresses.id),
    quoteNumber: text("quote_number").notNull(),
    version: integer("version").notNull().default(1),
    title: text("title").notNull(),
    status: quoteStatusEnum("status").notNull().default("draft"),
    // Quote-level discount, same convention as customers.discountPercent -
    // percent as a real (e.g. 10 = 10%), null = no discount.
    discountPercent: real("discount_percent"),
    // Null until the quote is sent (see sentAt). Unique so the customer-facing
    // link can look the quote up by token alone - Postgres allows any number
    // of NULLs under a unique constraint, which is exactly what a never-sent
    // draft quote needs.
    accessToken: text("access_token").unique(),
    sentAt: timestamp("sent_at"),
    respondedAt: timestamp("responded_at"),
    respondedByName: text("responded_by_name"),
    respondedByIp: text("responded_by_ip"),
    rejectionReason: text("rejection_reason"),
    followUpAt: timestamp("follow_up_at"),
    projectId: integer("project_id").references(() => projects.id),
    // Tracked send (Phase B): incremented by recordQuoteView on every
    // customer-facing page load via the token, never by the owner's own
    // quote-detail view - see lib/data/quotes.ts.
    viewCount: integer("view_count").notNull().default(0),
    lastViewedAt: timestamp("last_viewed_at"),
    // Visual style for the PDF/public page, chosen at send time. Defaults to
    // "standard" - today's one and only layout - so every quote sent before
    // this column existed renders exactly as it did before.
    template: quoteTemplateEnum("template").notNull().default("standard"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => ({
    customerIdIdx: index("quotes_customer_id_idx").on(t.customerId),
    // No standalone organization_id index: organizationIdStatusIdx below
    // (leading column organization_id) already covers every organization_id-
    // only lookup via the standard btree leftmost-prefix rule.
    organizationIdStatusIdx: index("quotes_organization_id_status_idx").on(t.organizationId, t.status),
    organizationIdQuoteNumberIdx: index("quotes_organization_id_quote_number_idx").on(t.organizationId, t.quoteNumber),
    projectIdIdx: index("quotes_project_id_idx").on(t.projectId),
    customerAddressIdIdx: index("quotes_customer_address_id_idx").on(t.customerAddressId),
  })
);

export const quoteLineItems = pgTable(
  "quote_line_items",
  {
    id: serial("id").primaryKey(),
    organizationId: integer("organization_id").notNull().references(() => organizations.id),
    quoteId: integer("quote_id").notNull().references(() => quotes.id),
    position: integer("position").notNull(),
    description: text("description").notNull(),
    category: text("category"),
    quantity: real("quantity").notNull().default(1),
    unit: text("unit"),
    costPricePerUnit: real("cost_price_per_unit").notNull(),
    sellPricePerUnit: real("sell_price_per_unit").notNull(),
    // Optional grouping heading (Phase B) - null renders ungrouped, exactly
    // as every line item did before this column existed.
    sectionName: text("section_name"),
    // Set only by AI drafting (lib/ai/quote-draft.ts) when it had no
    // grounded price to propose - never set by any other write path.
    needsPricing: boolean("needs_pricing").notNull().default(false),
    // Durable link to the catalog item this line was priced from (Phase F) -
    // null for a manually-typed line, same as before this column existed.
    // "set null" so deleting the source catalog item later never corrupts
    // this line's own already-stored description/price.
    catalogItemId: integer("catalog_item_id").references((): AnyPgColumn => supplierCatalogItems.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => ({
    quoteIdIdx: index("quote_line_items_quote_id_idx").on(t.quoteId),
    organizationIdIdx: index("quote_line_items_organization_id_idx").on(t.organizationId),
    catalogItemIdIdx: index("quote_line_items_catalog_item_id_idx").on(t.catalogItemId),
  })
);

// A per-organization custom role in the additive granular-permissions system
// (see lib/permissions.ts, lib/data/roles.ts) - sits alongside the existing
// binary users.role ("owner"/"carpenter") rather than replacing it. A
// carpenter with no role assigned (users.customRoleId null) keeps today's
// baseline exactly as before.
export const roles = pgTable(
  "roles",
  {
    id: serial("id").primaryKey(),
    organizationId: integer("organization_id").notNull().references(() => organizations.id),
    name: text("name").notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => ({
    uniq: unique().on(t.organizationId, t.name),
  })
);

// What a role grants. scope is informational metadata for a future
// "all my projects vs. only my own" distinction - no check in this phase
// reads it (hasPermission only tests key membership) - and is null for a
// permission that has no such distinction (e.g. economy.view, a flat
// boolean). Organization scope is inherited through roleId -> roles.organizationId,
// never duplicated onto this table directly.
export const rolePermissions = pgTable(
  "role_permissions",
  {
    id: serial("id").primaryKey(),
    roleId: integer("role_id").notNull().references(() => roles.id, { onDelete: "cascade" }),
    permissionKey: text("permission_key").notNull(),
    scope: text("scope"),
  },
  (t) => ({
    uniq: unique().on(t.roleId, t.permissionKey),
  })
);

// An hourly cost rate + overhead % for a person, append-only and
// effective-dated rather than a mutable column (same convention as this
// project's other history-preserving tables, e.g. schedule_entries' plain
// date/time strings) - a correction entered out of chronological order must
// never corrupt "the current rate", which is resolved by effectiveFrom <=
// today, not by insertion order (see lib/data/cost-rates.ts). Organization
// scope is inherited through userId -> users.organizationId.
export const userCostRates = pgTable(
  "user_cost_rates",
  {
    id: serial("id").primaryKey(),
    userId: integer("user_id").notNull().references(() => users.id),
    hourlyCostRate: real("hourly_cost_rate").notNull(),
    overheadPercent: real("overhead_percent").notNull(),
    effectiveFrom: date("effective_from").notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => ({
    userIdEffectiveFromIdx: index("user_cost_rates_user_id_effective_from_idx").on(t.userId, t.effectiveFrom),
  })
);

// A material supplier the owner buys from (Phase F). discountPercent is a
// relationship-level negotiated term applied to every one of this
// supplier's catalog items when computing an effective price (see
// lib/data/catalog.ts's effectivePrice) - not a per-item property.
export const suppliers = pgTable(
  "suppliers",
  {
    id: serial("id").primaryKey(),
    organizationId: integer("organization_id").notNull().references(() => organizations.id),
    name: text("name").notNull(),
    contactEmail: text("contact_email"),
    contactPhone: text("contact_phone"),
    discountPercent: real("discount_percent").notNull().default(0),
    notes: text("notes"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => ({
    organizationIdIdx: index("suppliers_organization_id_idx").on(t.organizationId),
  })
);

// One supplier's priced catalog, imported in bulk (lib/data/catalog-import.ts)
// or added one at a time. unitPrice is the supplier's raw listed price -
// lib/data/catalog.ts's effectivePrice applies the owning supplier's
// discountPercent on top when surfacing a price to the owner.
export const supplierCatalogItems = pgTable(
  "supplier_catalog_items",
  {
    id: serial("id").primaryKey(),
    organizationId: integer("organization_id").notNull().references(() => organizations.id),
    supplierId: integer("supplier_id").notNull().references(() => suppliers.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    sku: text("sku"),
    unit: text("unit"),
    unitPrice: real("unit_price").notNull(),
    importedAt: timestamp("imported_at").notNull().defaultNow(),
  },
  (t) => ({
    supplierIdIdx: index("supplier_catalog_items_supplier_id_idx").on(t.supplierId),
    organizationIdIdx: index("supplier_catalog_items_organization_id_idx").on(t.organizationId),
  })
);

export const purchaseOrderStatusEnum = pgEnum("purchase_order_status", ["draft", "sent", "confirmed", "received"]);

// supplierId has no onDelete (NO ACTION/restrict) by design - deleteSupplier
// in lib/data/suppliers.ts explicitly rejects deleting a supplier that still
// has purchase orders, rather than letting the DB throw a raw FK violation.
export const purchaseOrders = pgTable(
  "purchase_orders",
  {
    id: serial("id").primaryKey(),
    organizationId: integer("organization_id").notNull().references(() => organizations.id),
    projectId: integer("project_id").references(() => projects.id, { onDelete: "set null" }),
    supplierId: integer("supplier_id").notNull().references(() => suppliers.id),
    status: purchaseOrderStatusEnum("status").notNull().default("draft"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    sentAt: timestamp("sent_at"),
    confirmedAt: timestamp("confirmed_at"),
    receivedAt: timestamp("received_at"),
  },
  (t) => ({
    organizationIdProjectIdIdx: index("purchase_orders_organization_id_project_id_idx").on(t.organizationId, t.projectId),
    organizationIdSupplierIdIdx: index("purchase_orders_organization_id_supplier_id_idx").on(t.organizationId, t.supplierId),
    projectIdIdx: index("purchase_orders_project_id_idx").on(t.projectId),
  })
);

// unitPrice/lineTotal are snapshotted at creation time (copied from the
// catalog item or typed manually) - never recomputed from the live catalog
// price afterward, so a later supplier price change doesn't retroactively
// alter an already-placed order.
export const purchaseOrderLineItems = pgTable(
  "purchase_order_line_items",
  {
    id: serial("id").primaryKey(),
    organizationId: integer("organization_id").notNull().references(() => organizations.id),
    purchaseOrderId: integer("purchase_order_id").notNull().references(() => purchaseOrders.id, { onDelete: "cascade" }),
    catalogItemId: integer("catalog_item_id").references(() => supplierCatalogItems.id, { onDelete: "set null" }),
    // Set when this line was drafted by autoDraftPurchaseOrders from a
    // material request - lets a later autoDraft call recognize the request
    // as already ordered and skip re-drafting it, even across multiple
    // purchase orders. Set null (not cascaded) if the request is later
    // deleted, since the order itself is still valid.
    materialRequestId: integer("material_request_id").references(() => materialRequests.id, { onDelete: "set null" }),
    description: text("description").notNull(),
    quantity: real("quantity").notNull(),
    unitPrice: real("unit_price").notNull(),
    lineTotal: real("line_total").notNull(),
  },
  (t) => ({
    purchaseOrderIdIdx: index("purchase_order_line_items_purchase_order_id_idx").on(t.purchaseOrderId),
    materialRequestIdIdx: index("purchase_order_line_items_material_request_id_idx").on(t.materialRequestId),
    organizationIdIdx: index("purchase_order_line_items_organization_id_idx").on(t.organizationId),
    catalogItemIdIdx: index("purchase_order_line_items_catalog_item_id_idx").on(t.catalogItemId),
  })
);

export const supplierInvoiceStatusEnum = pgEnum("supplier_invoice_status", ["pending_review", "approved", "rejected"]);

// An uploaded supplier invoice PDF (Phase G), extracted by AI, matched to a
// project/purchase order, and reviewed before becoming a permanent record.
// supplierId/projectId/purchaseOrderId are all nullable - extraction/matching
// can leave any of them unresolved (see lib/data/supplier-invoices.ts's
// processUploadedInvoice), and that must never block creating the row or
// reviewing it. rejectSupplierInvoice is a status change only (see Global
// Constraints in the design doc) - never a delete, so blobUrl/filename and
// every extracted field stay intact on a rejected row.
export const supplierInvoices = pgTable(
  "supplier_invoices",
  {
    id: serial("id").primaryKey(),
    organizationId: integer("organization_id").notNull().references(() => organizations.id),
    supplierId: integer("supplier_id").references(() => suppliers.id),
    projectId: integer("project_id").references(() => projects.id, { onDelete: "set null" }),
    purchaseOrderId: integer("purchase_order_id").references(() => purchaseOrders.id, { onDelete: "set null" }),
    blobUrl: text("blob_url").notNull(),
    filename: text("filename").notNull(),
    invoiceNumber: text("invoice_number"),
    invoiceDate: date("invoice_date"),
    extractedTotal: real("extracted_total"),
    status: supplierInvoiceStatusEnum("status").notNull().default("pending_review"),
    mismatchFlag: boolean("mismatch_flag").notNull().default(false),
    duplicateOfId: integer("duplicate_of_id").references((): AnyPgColumn => supplierInvoices.id),
    extractionFailed: boolean("extraction_failed").notNull().default(false),
    reviewedBy: integer("reviewed_by").references(() => users.id, { onDelete: "set null" }),
    reviewedAt: timestamp("reviewed_at"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => ({
    organizationIdStatusIdx: index("supplier_invoices_organization_id_status_idx").on(t.organizationId, t.status),
    organizationIdSupplierIdIdx: index("supplier_invoices_organization_id_supplier_id_idx").on(t.organizationId, t.supplierId),
    projectIdIdx: index("supplier_invoices_project_id_idx").on(t.projectId),
    purchaseOrderIdIdx: index("supplier_invoices_purchase_order_id_idx").on(t.purchaseOrderId),
    duplicateOfIdIdx: index("supplier_invoices_duplicate_of_id_idx").on(t.duplicateOfId),
    reviewedByIdx: index("supplier_invoices_reviewed_by_idx").on(t.reviewedBy),
  })
);

// unitPrice/lineTotal here are extracted-or-manually-corrected values, never
// snapshotted from a catalog item - a supplier invoice line has no catalog
// link at all, unlike purchaseOrderLineItems.
export const supplierInvoiceLineItems = pgTable(
  "supplier_invoice_line_items",
  {
    id: serial("id").primaryKey(),
    organizationId: integer("organization_id").notNull().references(() => organizations.id),
    supplierInvoiceId: integer("supplier_invoice_id").notNull().references(() => supplierInvoices.id, { onDelete: "cascade" }),
    description: text("description").notNull(),
    quantity: real("quantity").notNull(),
    unitPrice: real("unit_price").notNull(),
    lineTotal: real("line_total").notNull(),
  },
  (t) => ({
    supplierInvoiceIdIdx: index("supplier_invoice_line_items_supplier_invoice_id_idx").on(t.supplierInvoiceId),
    organizationIdIdx: index("supplier_invoice_line_items_organization_id_idx").on(t.organizationId),
  })
);

export const invoiceStatusEnum = pgEnum("invoice_status", ["draft", "sent", "paid", "overdue", "void"]);

// A customer-facing invoice (Phase H), generated from an accepted quote
// (quoteId set) or directly from a project's logged hours/materials
// (quoteId null) - see lib/data/invoices.ts's generateInvoiceFromQuote/
// generateInvoiceFromProject. accessToken/sentAt-equivalent fields mirror
// quotes' own token-based customer-facing link pattern exactly.
// externalAccountingId is an unused placeholder today, reserved for a
// future real QuickBooks/Xero sync job to record "this is QBO/Xero invoice
// X" without a schema change (see the design doc's scope correction) - no
// write path in this phase ever sets it.
export const invoices = pgTable(
  "invoices",
  {
    id: serial("id").primaryKey(),
    organizationId: integer("organization_id").notNull().references(() => organizations.id),
    customerId: integer("customer_id").notNull().references(() => customers.id),
    projectId: integer("project_id").references(() => projects.id, { onDelete: "set null" }),
    quoteId: integer("quote_id").references(() => quotes.id, { onDelete: "set null" }),
    invoiceNumber: text("invoice_number").notNull(),
    status: invoiceStatusEnum("status").notNull().default("draft"),
    issuedAt: date("issued_at"),
    dueAt: date("due_at"),
    paidAt: timestamp("paid_at"),
    accessToken: text("access_token").unique(),
    // Tracked send (Task 4): incremented by recordInvoiceView on every
    // customer-facing page load via the token, never by the owner's own
    // invoice-detail view - same convention as quotes.viewCount/lastViewedAt.
    viewCount: integer("view_count").notNull().default(0),
    lastViewedAt: timestamp("last_viewed_at"),
    lastReminderAt: timestamp("last_reminder_at"),
    reminderCount: integer("reminder_count").notNull().default(0),
    externalAccountingId: text("external_accounting_id"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => ({
    // No standalone organization_id index: organizationIdStatusIdx below
    // (leading column organization_id) already covers every organization_id-
    // only lookup via the standard btree leftmost-prefix rule.
    organizationIdStatusIdx: index("invoices_organization_id_status_idx").on(t.organizationId, t.status),
    organizationIdInvoiceNumberIdx: index("invoices_organization_id_invoice_number_idx").on(t.organizationId, t.invoiceNumber),
    customerIdIdx: index("invoices_customer_id_idx").on(t.customerId),
    projectIdIdx: index("invoices_project_id_idx").on(t.projectId),
    quoteIdIdx: index("invoices_quote_id_idx").on(t.quoteId),
  })
);

// sourceHoursEntryId/sourceMaterialId are only ever set by
// generateInvoiceFromProject, to mark which timeEntries/materialRequests
// row a line was generated from - this is the entire "since last invoice"
// guard (see the design doc): a later generation call excludes anything
// already referenced here. Both null for a line copied from a quote
// (generateInvoiceFromQuote) or typed manually.
export const invoiceLineItems = pgTable(
  "invoice_line_items",
  {
    id: serial("id").primaryKey(),
    organizationId: integer("organization_id").notNull().references(() => organizations.id),
    invoiceId: integer("invoice_id").notNull().references(() => invoices.id, { onDelete: "cascade" }),
    position: integer("position").notNull(),
    description: text("description").notNull(),
    quantity: real("quantity").notNull(),
    costPricePerUnit: real("cost_price_per_unit").notNull(),
    sellPricePerUnit: real("sell_price_per_unit").notNull(),
    sourceHoursEntryId: integer("source_hours_entry_id").references(() => timeEntries.id, { onDelete: "set null" }),
    sourceMaterialId: integer("source_material_id").references(() => materialRequests.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => ({
    invoiceIdIdx: index("invoice_line_items_invoice_id_idx").on(t.invoiceId),
    organizationIdSourceHoursEntryIdIdx: index("invoice_line_items_organization_id_source_hours_entry_id_idx").on(t.organizationId, t.sourceHoursEntryId),
    organizationIdSourceMaterialIdIdx: index("invoice_line_items_organization_id_source_material_id_idx").on(t.organizationId, t.sourceMaterialId),
    sourceHoursEntryIdIdx: index("invoice_line_items_source_hours_entry_id_idx").on(t.sourceHoursEntryId),
    sourceMaterialIdIdx: index("invoice_line_items_source_material_id_idx").on(t.sourceMaterialId),
  })
);

// A payroll export run for a date range - one row per "Markér som
// udbetalt" action, not per person (see payrollExportEntries for the
// per-entry join this drives the alreadyPaid/partiallyPaid check off of).
// Downloading the CSV never writes a row here - only marking a period paid
// does.
// organizationId/exportedBy have no onDelete (restrict) - deliberately,
// same as purchaseOrders.supplierId above - so this record of what was
// exported can't be silently destroyed by deleting the org or the owner
// who ran it.
export const payrollExports = pgTable(
  "payroll_exports",
  {
    id: serial("id").primaryKey(),
    organizationId: integer("organization_id").notNull().references(() => organizations.id),
    periodStart: date("period_start").notNull(),
    periodEnd: date("period_end").notNull(),
    exportedAt: timestamp("exported_at").notNull().defaultNow(),
    exportedBy: integer("exported_by").notNull().references(() => users.id),
  },
  (t) => ({
    organizationIdIdx: index("payroll_exports_organization_id_idx").on(t.organizationId),
    exportedByIdx: index("payroll_exports_exported_by_idx").on(t.exportedBy),
  })
);

// One row per time entry included in a payroll export - what "Markér som
// udbetalt" writes to, and what a later export run checks against to warn
// (not block) on overlap. Both FKs cascade: deleting the export itself, or
// the underlying time entry it refers to, should take this join row with
// it rather than leaving it dangling.
export const payrollExportEntries = pgTable(
  "payroll_export_entries",
  {
    id: serial("id").primaryKey(),
    payrollExportId: integer("payroll_export_id").notNull().references(() => payrollExports.id, { onDelete: "cascade" }),
    timeEntryId: integer("time_entry_id").notNull().references(() => timeEntries.id, { onDelete: "cascade" }),
  },
  (t) => ({
    timeEntryIdIdx: index("payroll_export_entries_time_entry_id_idx").on(t.timeEntryId),
    payrollExportIdIdx: index("payroll_export_entries_payroll_export_id_idx").on(t.payrollExportId),
  })
);

// A revocable, owner-generated credential for the public REST API (Phase K).
// The raw key is shown to the owner once at creation and never stored -
// only its bcrypt hash (same convention as users.passwordHash) plus an
// 8-char plaintext prefix for display/identification (see lib/data/api-keys.ts).
export const apiKeys = pgTable(
  "api_keys",
  {
    id: serial("id").primaryKey(),
    organizationId: integer("organization_id").notNull().references(() => organizations.id),
    name: text("name").notNull(),
    keyHash: text("key_hash").notNull(),
    keyPrefix: text("key_prefix").notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    revokedAt: timestamp("revoked_at"),
  },
  (t) => ({
    organizationIdIdx: index("api_keys_organization_id_idx").on(t.organizationId),
    keyPrefixIdx: index("api_keys_key_prefix_idx").on(t.keyPrefix),
  })
);

export const webhookDeliveryStatusEnum = pgEnum("webhook_delivery_status", ["pending", "delivered", "failed"]);

// An owner-registered subscription to outbound event notifications (Phase K).
// Unlike apiKeys.keyHash, the secret is encrypted (AES-256-GCM, see
// lib/webhook-delivery.ts), not hashed one-way - it must be decryptable to
// sign each outbound delivery's HMAC. Still shown to the owner only once, at
// creation (lib/data/webhooks.ts never selects secretEncrypted back out for
// listing).
export const webhookSubscriptions = pgTable(
  "webhook_subscriptions",
  {
    id: serial("id").primaryKey(),
    organizationId: integer("organization_id").notNull().references(() => organizations.id),
    url: text("url").notNull(),
    secretEncrypted: text("secret_encrypted").notNull(),
    eventTypes: text("event_types").array().notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    disabledAt: timestamp("disabled_at"),
  },
  (t) => ({
    organizationIdDisabledAtIdx: index("webhook_subscriptions_organization_id_disabled_at_idx").on(t.organizationId, t.disabledAt),
  })
);

// Join-table convention (see purchaseOrderLineItems): scoped through
// webhookSubscriptionId only, no denormalized organizationId of its own.
export const webhookDeliveries = pgTable(
  "webhook_deliveries",
  {
    id: serial("id").primaryKey(),
    webhookSubscriptionId: integer("webhook_subscription_id")
      .notNull()
      .references(() => webhookSubscriptions.id, { onDelete: "cascade" }),
    eventType: text("event_type").notNull(),
    payload: jsonb("payload").notNull(),
    status: webhookDeliveryStatusEnum("status").notNull().default("pending"),
    attempts: integer("attempts").notNull().default(0),
    lastAttemptAt: timestamp("last_attempt_at"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => ({
    webhookSubscriptionIdIdx: index("webhook_deliveries_webhook_subscription_id_idx").on(t.webhookSubscriptionId),
  })
);
