import { requireOwnerSession } from "@/lib/data/session";
import {
  getCompanySettings,
  getWeeklyHoursTarget,
  getBonusRatePerHour,
  getOwnProfile,
  getPublicFormKey,
} from "@/lib/data/settings";
import { listExternalContacts } from "@/lib/data/external-contacts";
import { listRoles } from "@/lib/data/roles";
import { SettingsNavigator } from "@/components/settings/settings-navigator";

// Same env var sendQuote already reads for its own customer-facing link
// (lib/data/quotes.ts's APP_URL).
const APP_URL = process.env.APP_URL ?? "http://localhost:3000";

export default async function SettingsPage() {
  const session = await requireOwnerSession();
  const [settings, weeklyHoursTarget, bonusRatePerHour, profile, externalContacts, roles, publicFormKey] = await Promise.all([
    getCompanySettings(session),
    getWeeklyHoursTarget(session),
    getBonusRatePerHour(session),
    getOwnProfile(session),
    listExternalContacts(session),
    listRoles(session),
    getPublicFormKey(session),
  ]);

  return (
    <div className="space-y-section-gap">
      <h2 className="font-headline-lg text-headline-lg text-on-surface">Indstillinger</h2>
      <SettingsNavigator
        companySettings={settings}
        weeklyHoursTarget={weeklyHoursTarget}
        bonusRatePerHour={bonusRatePerHour}
        profile={profile}
        externalContacts={externalContacts}
        roles={roles}
        publicFormKey={publicFormKey}
        appUrl={APP_URL}
      />
    </div>
  );
}
