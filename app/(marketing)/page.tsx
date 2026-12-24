import { redirect } from "next/navigation";
import { auth } from "@/auth";

/**
 * TODO(design agent): this hero/feature-section placeholder is what gets
 * replaced with the real landing page design. Keep the session check above
 * it untouched - an unauthenticated visitor is the only one who ever sees
 * this file's returned JSX.
 */
export default async function Home() {
  const session = await auth();
  if (session?.user) {
    redirect(session.user.role === "owner" ? "/dashboard" : "/hjem");
  }

  return (
    <div className="mx-auto max-w-6xl px-container-padding py-section-gap">
      <h1 className="text-display">Nogh</h1>
      <p className="mt-4 text-body-lg text-on-surface-variant">Landing page placeholder - replace with the real design.</p>
    </div>
  );
}
