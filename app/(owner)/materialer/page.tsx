import { requireOwnerSession } from "@/lib/data/session";
import { listMaterialRequests, getMaterialRequestStats } from "@/lib/data/materials";
import { listSuppliers } from "@/lib/data/suppliers";
import { listPurchaseOrders } from "@/lib/data/purchase-orders";
import { listProjects } from "@/lib/data/projects";
import { listSupplierInvoices } from "@/lib/data/supplier-invoices";
import { StatCard } from "@/components/projects/stat-card";
import { MaterialRequestsTable } from "@/components/materials/material-requests-table";
import { MaterialsNavigator } from "@/components/materials/materials-navigator";

function formatHours(hours: number): string {
  return `${hours.toFixed(1).replace(".", ",")} timer`;
}

export default async function MaterialsPage() {
  const session = await requireOwnerSession();
  const [requests, stats, suppliers, purchaseOrders, projects, invoices] = await Promise.all([
    listMaterialRequests(session),
    getMaterialRequestStats(session),
    listSuppliers(session),
    listPurchaseOrders(session),
    listProjects(session),
    listSupplierInvoices(session),
  ]);

  return (
    <div className="space-y-section-gap">
      <div>
        <h2 className="font-headline-lg text-headline-lg text-on-surface">Materialer</h2>
        <p className="font-body-md text-body-md text-on-surface-variant mt-1">
          {requests.length} anmodning{requests.length === 1 ? "" : "er"} i alt &middot; på tværs af alle projekter
        </p>
      </div>

      <MaterialsNavigator
        suppliers={suppliers}
        purchaseOrders={purchaseOrders}
        projects={projects}
        invoices={invoices}
        anmodninger={
          <div className="space-y-section-gap">
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              <StatCard icon="inventory_2" label="Afventer" value={stats.pendingCount} />
              <StatCard icon="priority_high" label="Haster" value={stats.urgentCount} tone={stats.urgentCount > 0 ? "error" : "default"} />
              <StatCard icon="check_circle" label="Godkendt denne uge" value={stats.decidedThisWeek} />
              <StatCard
                icon="bolt"
                label="Gennemsnitlig svartid"
                value={stats.avgResponseHours != null ? formatHours(stats.avgResponseHours) : "–"}
              />
            </div>

            <MaterialRequestsTable requests={requests} />
          </div>
        }
      />
    </div>
  );
}
