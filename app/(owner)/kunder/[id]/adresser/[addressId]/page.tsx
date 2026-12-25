import { notFound } from "next/navigation";
import Link from "next/link";
import { requireOwnerSession } from "@/lib/data/session";
import { getCustomerDetail, getAddressHistory } from "@/lib/data/customers";
import { Badge } from "@/components/ui/badge";

const PROJECT_STATUS_LABELS: Record<string, string> = {
  planned: "Planlagt",
  active: "I gang",
  completed: "Afsluttet",
};

export default async function AddressHistoryPage({
  params,
}: {
  params: Promise<{ id: string; addressId: string }>;
}) {
  const { id, addressId: addressIdParam } = await params;
  const customerId = Number(id);
  const addressId = Number(addressIdParam);
  if (Number.isNaN(customerId) || Number.isNaN(addressId)) notFound();

  const session = await requireOwnerSession();

  let customer;
  let history;
  try {
    [customer, history] = await Promise.all([
      getCustomerDetail(session, customerId),
      getAddressHistory(session, addressId),
    ]);
  } catch {
    notFound();
  }

  const address = customer.addresses.find((a) => a.id === addressId);
  if (!address) notFound();

  return (
    <div className="space-y-section-gap">
      <div>
        <Link
          href={`/kunder/${customerId}`}
          className="font-label-md text-label-md text-on-surface-variant hover:text-primary inline-flex items-center gap-1 mb-1"
        >
          <span className="material-symbols-outlined text-[16px]">arrow_back</span>
          {customer.name}
        </Link>
        <h2 className="font-headline-lg text-headline-lg text-on-surface">{address.address}</h2>
        {address.label && <p className="font-body-lg text-body-lg text-on-surface-variant mt-1">{address.label}</p>}
      </div>

      {history.length === 0 ? (
        <p className="font-body-md text-body-md text-on-surface-variant">Ingen projekter på denne adresse endnu.</p>
      ) : (
        <div className="space-y-4">
          {history.map((entry) => (
            <div
              key={entry.projectId}
              className="bg-surface-container-lowest rounded-xl border border-surface-variant p-4 space-y-3"
            >
              <div className="flex items-center justify-between gap-3">
                <Link
                  href={`/projekter/${entry.projectId}`}
                  className="font-title-md text-title-md text-on-surface hover:text-primary"
                >
                  {entry.projectName}
                </Link>
                <Badge variant={entry.projectStatus === "active" ? "primary" : "neutral"}>
                  {PROJECT_STATUS_LABELS[entry.projectStatus] ?? entry.projectStatus}
                </Badge>
              </div>

              {entry.photoUrls.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {entry.photoUrls.map((url) => (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img key={url} src={url} alt="" className="h-20 w-20 rounded-lg object-cover" />
                  ))}
                </div>
              )}

              {entry.documents.length > 0 && (
                <ul className="space-y-1">
                  {entry.documents.map((doc) => (
                    <li key={doc.url}>
                      <a
                        href={doc.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="font-body-md text-body-md text-primary hover:underline inline-flex items-center gap-1"
                      >
                        <span className="material-symbols-outlined text-[16px]">description</span>
                        {doc.filename}
                      </a>
                    </li>
                  ))}
                </ul>
              )}

              {entry.photoUrls.length === 0 && entry.documents.length === 0 && (
                <p className="font-body-md text-body-md text-on-surface-variant">Ingen billeder eller dokumenter.</p>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
