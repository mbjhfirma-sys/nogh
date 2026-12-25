"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";

export interface ContactListItem {
  id: number;
  name: string;
  title: string | null;
  email: string | null;
  phone: string | null;
  isPrimary: boolean;
}

export function ContactList({
  customerId,
  contacts,
  onAdd,
  onEdit,
}: {
  customerId: number;
  contacts: ContactListItem[];
  onAdd: (customerId: number, formData: FormData) => Promise<{ error?: string }>;
  onEdit: (customerId: number, contactId: number, formData: FormData) => Promise<{ error?: string }>;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  // The contact the dialog is editing, or null when it is adding a new one.
  const [editing, setEditing] = useState<ContactListItem | null>(null);
  const [error, setError] = useState<string | null>(null);

  function openDialog(contact: ContactListItem | null) {
    setEditing(contact);
    setError(null);
    setOpen(true);
  }

  return (
    <div className="space-y-gutter">
      <div className="flex justify-end">
        <Button onClick={() => openDialog(null)}>Tilføj kontakt</Button>
      </div>

      {contacts.length === 0 ? (
        <p className="font-body-md text-body-md text-on-surface-variant">Ingen kontakter endnu.</p>
      ) : (
        <div className="space-y-3">
          {contacts.map((contact) => (
            <Card key={contact.id} className="p-4 flex items-start justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <span className="font-title-md text-title-md text-on-surface">{contact.name}</span>
                  {contact.isPrimary && <Badge variant="primary">Primær</Badge>}
                </div>
                {contact.title && (
                  <p className="font-body-md text-body-md text-on-surface-variant">{contact.title}</p>
                )}
                <div className="font-body-md text-[12px] text-on-surface-variant mt-1 space-y-0.5">
                  {contact.email && <p>{contact.email}</p>}
                  {contact.phone && <p>{contact.phone}</p>}
                </div>
              </div>
              <Button type="button" variant="secondary" onClick={() => openDialog(contact)}>
                Rediger
              </Button>
            </Card>
          ))}
        </div>
      )}

      {open && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4">
          <div className="bg-surface-container-lowest rounded-xl p-container-padding w-full max-w-md space-y-4">
            <h3 className="font-headline-md text-headline-md text-on-surface">
              {editing ? "Rediger kontakt" : "Tilføj kontakt"}
            </h3>
            <form
              className="space-y-4"
              action={async (formData) => {
                const result = editing
                  ? await onEdit(customerId, editing.id, formData)
                  : await onAdd(customerId, formData);
                if (result.error) {
                  setError(result.error);
                } else {
                  setError(null);
                  setOpen(false);
                  router.refresh();
                }
              }}
            >
              <div>
                <label className="block font-label-md text-label-md text-on-surface-variant mb-1">Navn</label>
                <Input name="name" defaultValue={editing?.name ?? ""} required />
              </div>
              <div>
                <label className="block font-label-md text-label-md text-on-surface-variant mb-1">Titel</label>
                <Input name="title" defaultValue={editing?.title ?? ""} />
              </div>
              <div>
                <label className="block font-label-md text-label-md text-on-surface-variant mb-1">E-mail</label>
                <Input name="email" defaultValue={editing?.email ?? ""} type="email" autoCapitalize="none" autoCorrect="off" />
              </div>
              <div>
                <label className="block font-label-md text-label-md text-on-surface-variant mb-1">Telefon</label>
                <Input name="phone" defaultValue={editing?.phone ?? ""} type="tel" />
              </div>
              <label className="flex items-center gap-2 font-body-md text-body-md text-on-surface">
                <input type="checkbox" name="isPrimary" defaultChecked={editing?.isPrimary ?? false} />
                Primær kontakt
              </label>
              {error && <p className="font-body-md text-body-md text-error">{error}</p>}
              <div className="flex justify-end gap-2 pt-2">
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => {
                    setError(null);
                    setOpen(false);
                  }}
                >
                  Annuller
                </Button>
                <Button type="submit">{editing ? "Gem" : "Tilføj"}</Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
