import { requireUser } from "@/lib/auth";
import ContributionForm from "@/components/ContributionForm";
import SupportShell from "./SupportShell";

export default async function SupportPage(props: { searchParams: Promise<{ status?: string }> }) {
  const user = await requireUser();
  const params = await props.searchParams;
  return (
    <SupportShell owner={user.user_id}>
      <ContributionForm returned={params.status === "retorno"} />
    </SupportShell>
  );
}
