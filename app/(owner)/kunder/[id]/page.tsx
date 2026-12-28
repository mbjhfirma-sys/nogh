import { notFound } from "next/navigation";
import Link from "next/link";
import { requireOwnerSession } from "@/lib/data/session";
import { getCustomerDetail } from "@/lib/data/customers";
import { listCustomerNotes } from "@/lib/data/customer-notes";
import { listCommunicationsForCustomer } from "@/lib/data/customer-communications";
import { Badge } from "@/components/ui/badge";
import { CustomerTabs } from "@/components/customers/customer-tabs";
import { EditCustomerDialog } from "@/components/customers/edit-customer-dialog";
import { ContactList } from "@/components/customers/contact-list";
import { AddressList } from "@/components/customers/address-list";
import { CustomerNoteList } from "@/components/customers/customer-note-list";
import { CommunicationLog } from "@/components/customers/communication-log";
import {
  createContactAction,
  updateContactAction,
  createAddressAction,
  updateAddressAction,
  addCustomerNoteAction,
  logCommunicationAction,
  sendEmailCustomerAction,
  sendSmsCustomerAction,
} from "../actions";

const CUSTOMER_TYPE_LABELS: Record<"private" | "business", string> = {
  private: "Privat",
  business: "Erhverv",
};

const PROJECT_STATUS_LABELS: Record<string, string> = {
  planned: "Planlagt",
  active: "I gang",
  completed: "Afsluttet",
};

export default async function CustomerDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const customerId = Number(id);
  if (Number.isNaN(customerId)) notFound();

  const session = await requireOwnerSession();
  let detail;
  try {
    detail = await getCustomerDetail(session, customerId);
  } catch {
    notFound();
  }

  const [notes, communications] = await Promise.all([
    listCustomerNotes(session, customerId),
    listCommunicationsForCustomer(session, customerId),
  ]);

  return (
    <div className="space-y-section-gap">
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <h2 className="font-headline-lg text-headline-lg text-on-surface">{detail.name}</h2>
          <Badge variant={detail.type === "business" ? "primary" : "neutral"} className="mt-2">
            {CUSTOMER_TYPE_LABELS[detail.type]}
          </Badge>
        </div>
        <EditCustomerDialog
          customerId={customerId}
          type={detail.type}
          name={detail.name}
          cvr={detail.cvr}
          email={detail.email}
          phone={detail.phone}
          discountPercent={detail.discountPercent}
          discountNote={detail.discountNote}
          paymentTermsDays={detail.paymentTermsDays}
        />
      </div>

      <CustomerTabs
        info={
          <div className="space-y-3 font-body-md text-body-md text-on-surface">
            <div>
              <span className="text-on-surface-variant">CVR: </span>
              {detail.cvr ?? "Intet CVR-nummer"}
            </div>
            <div>
              <span className="text-on-surface-variant">E-mail: </span>
              {detail.email ?? "Ingen e-mail"}
            </div>
            <div>
              <span className="text-on-surface-variant">Telefon: </span>
              {detail.phone ?? "Intet telefonnummer"}
            </div>
            <div>
              <span className="text-on-surface-variant">Rabat: </span>
              {detail.discountPercent != null ? `${detail.discountPercent}%` : "Ingen rabat"}
            </div>
            <div>
              <span className="text-on-surface-variant">Betalingsbetingelser: </span>
              {detail.paymentTermsDays ?? 14} dage
            </div>
            {detail.discountNote && (
              <div>
                <span className="text-on-surface-variant">Rabatnote: </span>
                {detail.discountNote}
              </div>
            )}
          </div>
        }
        kontakter={
          <ContactList
            customerId={customerId}
            contacts={detail.contacts}
            onAdd={createContactAction}
            onEdit={updateContactAction}
          />
        }
        adresser={
          <AddressList
            customerId={customerId}
            addresses={detail.addresses}
            onAdd={createAddressAction}
            onEdit={updateAddressAction}
          />
        }
        noter={<CustomerNoteList customerId={customerId} initialNotes={notes} onAdd={addCustomerNoteAction} />}
        kommunikation={
          <CommunicationLog
            customerId={customerId}
            initialCommunications={communications}
            customerEmail={detail.email}
            customerPhone={detail.phone}
            onLogManual={logCommunicationAction}
            onSendEmail={sendEmailCustomerAction}
            onSendSms={sendSmsCustomerAction}
          />
        }
        projekter={
          detail.projects.length === 0 ? (
            <p className="font-body-md text-body-md text-on-surface-variant">Ingen projekter endnu.</p>
          ) : (
            <div className="space-y-3">
              {detail.projects.map((project) => (
                <Link key={project.id} href={`/projekter/${project.id}`}>
                  <div className="bg-surface-container-lowest rounded-xl border border-surface-variant p-4 hover:shadow-md transition-shadow flex items-center justify-between gap-3">
                    <div>
                      <p className="font-title-md text-title-md text-on-surface">{project.name}</p>
                      <p className="font-body-md text-body-md text-on-surface-variant">{project.address}</p>
                    </div>
                    <Badge variant={project.status === "active" ? "primary" : "neutral"}>
                      {PROJECT_STATUS_LABELS[project.status] ?? project.status}
                    </Badge>
                  </div>
                </Link>
              ))}
            </div>
          )
        }
      />
    </div>
  );
}
