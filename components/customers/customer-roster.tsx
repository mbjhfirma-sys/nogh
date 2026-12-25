"use client";

import { useMemo, useState } from "react";
import { CustomerCard, type CustomerListItem } from "./customer-card";
import { NewCustomerDialog } from "./new-customer-dialog";

export function CustomerRoster({ customers }: { customers: CustomerListItem[] }) {
  const [search, setSearch] = useState("");

  const filtered = useMemo(() => {
    const searchLower = search.trim().toLowerCase();
    if (!searchLower) return customers;
    return customers.filter((c) => c.name.toLowerCase().includes(searchLower));
  }, [customers, search]);

  return (
    <div className="space-y-gutter">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="font-headline-lg text-headline-lg text-on-surface">Kunder</h2>
          <p className="font-body-md text-body-md text-on-surface-variant mt-1">
            {customers.length} kunde{customers.length === 1 ? "" : "r"}
          </p>
        </div>
        <div className="flex items-center gap-3 min-w-0 flex-wrap sm:flex-nowrap">
          <div className="flex items-center gap-2 px-3.5 py-2 rounded-[10px] bg-surface-container-lowest border border-outline-variant w-full sm:w-56 min-w-0">
            <span className="material-symbols-outlined text-[16px] text-on-surface-variant">search</span>
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Søg kunde"
              className="flex-1 min-w-0 bg-transparent outline-none font-body-md text-body-md text-on-surface placeholder:text-on-surface-variant"
            />
          </div>
          <NewCustomerDialog />
        </div>
      </div>

      {filtered.length === 0 ? (
        <p className="font-body-md text-body-md text-on-surface-variant">Ingen kunder fundet.</p>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-gutter">
          {filtered.map((customer) => (
            <CustomerCard key={customer.id} customer={customer} />
          ))}
        </div>
      )}
    </div>
  );
}
