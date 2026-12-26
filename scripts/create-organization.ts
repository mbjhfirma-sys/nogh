/**
 * One-off operator script to provision a new organization and its owner
 * user directly against whatever database DATABASE_URL points at.
 *
 * Usage:
 *   npx tsx scripts/create-organization.ts <company-name> <owner-name> <owner-email>
 *
 * Prints the resolved DATABASE_URL host and requires a typed "yes" before
 * writing anything, since this runs against a real (often shared dev)
 * database and has no delete/undo mode.
 */
import { createInterface } from "node:readline/promises";
import { randomInt } from "node:crypto";
import { createOrganizationWithOwner } from "@/lib/data/organizations";

const TEMP_PASSWORD_LENGTH = 16;
// Alphanumeric, with visually ambiguous characters (0/O, 1/l/I) removed so
// the one-time password is easy for an operator to read back and retype.
const TEMP_PASSWORD_CHARSET = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789";

function generateTempPassword(length: number): string {
  let password = "";
  for (let i = 0; i < length; i++) {
    password += TEMP_PASSWORD_CHARSET[randomInt(TEMP_PASSWORD_CHARSET.length)];
  }
  return password;
}

async function confirm(host: string): Promise<boolean> {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    console.log(`This will write to the database at: ${host}`);
    const answer = await rl.question('Type "yes" to continue: ');
    return answer.trim() === "yes";
  } finally {
    rl.close();
  }
}

async function main() {
  const [companyName, ownerName, ownerEmail] = process.argv.slice(2);
  if (!companyName || !ownerName || !ownerEmail) {
    throw new Error("Usage: npx tsx scripts/create-organization.ts <company-name> <owner-name> <owner-email>");
  }

  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error("DATABASE_URL is not set in the environment.");
  }

  const host = new URL(databaseUrl).host;

  const confirmed = await confirm(host);
  if (!confirmed) {
    throw new Error("Aborted - no changes made.");
  }

  const tempPassword = generateTempPassword(TEMP_PASSWORD_LENGTH);

  const { organization } = await createOrganizationWithOwner({
    companyName,
    ownerName,
    ownerEmail,
    ownerPassword: tempPassword,
  });

  console.log("");
  console.log("Organization created:");
  console.log(`  Slug:          ${organization.slug}`);
  console.log(`  Owner e-mail:  ${ownerEmail}`);
  console.log(`  Temp password: ${tempPassword}`);
  console.log("");
  console.log("This password is shown once and is not stored anywhere - save it now.");
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
