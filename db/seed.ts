import { db } from "./index";
import {
  organizations,
  users,
  projects,
  projectAssignments,
  scheduleEntries,
  timeEntries,
  tasks,
  projectPhotos,
  projectDocuments,
  projectNotes,
  extraWorkCaseTags,
  extraWorkCases,
  externalContacts,
  customers,
  customerContacts,
  customerAddresses,
  customerNotes,
  customerInquiries,
  customerCommunications,
  quotes,
  quoteLineItems,
} from "./schema";
import { hashPassword } from "@/lib/password";
import { normalizeEmail } from "@/lib/username";
import { seedDefaultRoles } from "@/lib/data/roles";
import { roles, userCostRates } from "./schema";

async function main() {
  console.log("Seeding database...");

  await db.delete(timeEntries);
  await db.delete(scheduleEntries);
  await db.delete(tasks);
  await db.delete(projectAssignments);
  // customerInquiries.convertedQuoteId references quotes with no cascade, so
  // it must be deleted before quotes - before quoteLineItems too, just to
  // keep the two quote-related deletes adjacent.
  await db.delete(customerInquiries);
  // Quotes reference customers, customerAddresses and projects, so they must
  // be deleted before all three - including the projects delete right below
  // (quotes is the referencing/child side of that FK, so it goes first even
  // though it also references projects).
  await db.delete(quoteLineItems);
  await db.delete(quotes);
  // Before projects (and, for extraWorkCaseTags/extraWorkCases, also before
  // each other where that matters) - none of these six have an onDelete
  // cascade/set-null on their projectId (or, for extraWorkCaseTags, their
  // extraWorkCaseId) FK, so leaving any row behind would make the
  // `db.delete(projects)` below fail with a foreign-key violation the
  // moment the dev database has real photos/documents/notes/extra-work
  // data in it. scheduleActivity, timeEntryActivity, materialRequests and
  // messages are NOT listed here on purpose - their project/user FKs are
  // all `onDelete: "cascade"` already, so deleting projects/users below
  // removes them automatically.
  await db.delete(projectPhotos);
  await db.delete(projectDocuments);
  await db.delete(projectNotes);
  await db.delete(extraWorkCaseTags);
  await db.delete(extraWorkCases);
  await db.delete(projects);
  // After projects (which reference customers and their addresses), before users
  // (who authored the notes and communications). customerInquiries is already
  // deleted above, before quotes.
  await db.delete(customerCommunications);
  await db.delete(customerNotes);
  await db.delete(customerContacts);
  await db.delete(customerAddresses);
  await db.delete(customers);
  await db.delete(externalContacts);
  // user_cost_rates before users (user_cost_rates.user_id references
  // users.id, no cascade - see db/schema.ts). users before roles - users
  // is the referencing side of custom_role_id, so it must go first, or
  // deleting a still-referenced role violates that FK.
  await db.delete(userCostRates);
  await db.delete(users);
  await db.delete(roles);
  await db.delete(organizations);

  const [organization] = await db
    .insert(organizations)
    .values({ name: "Normann & Hansen (dev)", slug: "normann-hansen" })
    .returning();
  await seedDefaultRoles(organization.id);

  const ownerPasswordHash = await hashPassword("Micheal123");
  const carpenterPasswordHash = await hashPassword("carpenter123");

  const [martin] = await db
    .insert(users)
    .values({
      organizationId: organization.id,
      name: "Micheal",
      username: "micheal",
      email: normalizeEmail("martin@normann-hansen.dk"),
      passwordHash: ownerPasswordHash,
      role: "owner",
    })
    .returning();

  const carpentersData = [
    { name: "Mads Jensen", username: "mads", email: "mads.jensen@normann-hansen.dk" },
    { name: "Peter Hansen", username: "peter", email: "peter.hansen@normann-hansen.dk" },
    { name: "Jonas Nielsen", username: "jonas", email: "jonas.nielsen@normann-hansen.dk" },
    { name: "Anders Larsen", username: "anders", email: "anders.larsen@normann-hansen.dk" },
    { name: "Thomas Berg", username: "thomas", email: "thomas.berg@normann-hansen.dk" },
    { name: "Lars Moller", username: "lars", email: "lars.moller@normann-hansen.dk" },
  ];

  const carpenters = [];
  for (const c of carpentersData) {
    const [row] = await db
      .insert(users)
      .values({
        organizationId: organization.id,
        name: c.name,
        username: c.username,
        email: normalizeEmail(c.email),
        passwordHash: carpenterPasswordHash,
        role: "carpenter",
      })
      .returning();
    carpenters.push(row);
  }
  const [mads, peter, jonas, anders, thomas, lars] = carpenters;

  const [strandvej] = await db
    .insert(projects)
    .values({
      organizationId: organization.id,
      name: "Nyt tag",
      address: "Strandvej 42, 2100 København",
      status: "active",
      startDate: "2026-08-24",
      endDate: "2026-09-04",
    })
    .returning();
  const [koegevej] = await db
    .insert(projects)
    .values({
      organizationId: organization.id,
      name: "Ny terrasse",
      address: "Køgevej 18, 2100 København",
      status: "active",
      startDate: "2026-08-20",
      endDate: "2026-08-29",
    })
    .returning();
  const [industrivej] = await db
    .insert(projects)
    .values({
      organizationId: organization.id,
      name: "Service",
      address: "Industrivej 7, 2100 København",
      status: "planned",
      startDate: "2026-09-01",
    })
    .returning();

  await db.insert(projectAssignments).values([
    { organizationId: organization.id, projectId: strandvej.id, userId: mads.id },
    { organizationId: organization.id, projectId: strandvej.id, userId: jonas.id },
    { organizationId: organization.id, projectId: koegevej.id, userId: peter.id },
    { organizationId: organization.id, projectId: koegevej.id, userId: anders.id },
    { organizationId: organization.id, projectId: industrivej.id, userId: thomas.id },
    { organizationId: organization.id, projectId: industrivej.id, userId: lars.id },
  ]);

  const today = new Date().toISOString().slice(0, 10);
  await db.insert(scheduleEntries).values([
    { organizationId: organization.id, projectId: strandvej.id, userId: mads.id, date: today, startTime: "07:00", endTime: "15:00" },
    { organizationId: organization.id, projectId: strandvej.id, userId: jonas.id, date: today, startTime: "07:00", endTime: "15:00" },
    { organizationId: organization.id, projectId: koegevej.id, userId: peter.id, date: today, startTime: "07:00", endTime: "15:00" },
    { organizationId: organization.id, projectId: koegevej.id, userId: anders.id, date: today, startTime: "07:00", endTime: "15:00" },
  ]);

  const now = new Date();
  const sevenOhTwo = new Date(now);
  sevenOhTwo.setHours(7, 2, 0, 0);
  const sixFiftyEight = new Date(now);
  sixFiftyEight.setHours(6, 58, 0, 0);
  await db.insert(timeEntries).values([
    { organizationId: organization.id, userId: mads.id, projectId: strandvej.id, type: "work", startedAt: sevenOhTwo },
    { organizationId: organization.id, userId: peter.id, projectId: koegevej.id, type: "work", startedAt: sixFiftyEight },
  ]);

  const jonasStart = new Date(now);
  jonasStart.setHours(7, 1, 0, 0);
  const jonasBreakStart = new Date(now);
  jonasBreakStart.setHours(10, 0, 0, 0);
  await db.insert(timeEntries).values([
    { organizationId: organization.id, userId: jonas.id, projectId: strandvej.id, type: "work", startedAt: jonasStart, endedAt: jonasBreakStart },
    { organizationId: organization.id, userId: jonas.id, projectId: strandvej.id, type: "break", startedAt: jonasBreakStart },
  ]);

  await db.insert(tasks).values([
    { organizationId: organization.id, projectId: strandvej.id, title: "Demonter eksisterende tag", status: "completed", position: 0 },
    { organizationId: organization.id, projectId: strandvej.id, title: "Monter undertag", status: "in_progress", position: 1 },
    { organizationId: organization.id, projectId: strandvej.id, title: "Monter afstandslister", status: "not_started", position: 2 },
    { organizationId: organization.id, projectId: strandvej.id, title: "Lægt tag", status: "not_started", position: 3 },
    { organizationId: organization.id, projectId: strandvej.id, title: "Monter tagsten", status: "not_started", position: 4 },
  ]);

  console.log("Seed complete.");
  console.log("  Owner login:     micheal / Micheal123");
  console.log("  Carpenter login: mads / carpenter123");
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
