import { headers } from "next/headers";
import { LoginForm } from "@/components/login-form";
import { getOrganizationNameBySlug } from "@/lib/data/organizations";

export default async function LoginPage() {
  const slug = (await headers()).get("x-org-slug");
  const orgName = slug ? await getOrganizationNameBySlug(slug) : null;
  return <LoginForm orgName={orgName} />;
}
