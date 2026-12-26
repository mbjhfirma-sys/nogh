import type { QaChecklist, QaChecklistItem } from "@/lib/data/qa-checklists";
import type { ProjectPhoto } from "@/lib/data/photos";

const QA_STATUS_LABEL: Record<string, string> = {
  ok: "OK",
  deviation: "Afvigelse",
  not_relevant: "Ikke relevant",
};

export type PublicQaChecklistData = QaChecklist & {
  items: (QaChecklistItem & { photos: ProjectPhoto[] })[];
  projectName: string;
  organizationName: string;
};

export function PublicQaView({ checklist }: { checklist: PublicQaChecklistData }) {
  return (
    <div className="space-y-6">
      <div>
        <p className="font-title-lg text-title-lg text-on-surface mb-4">{checklist.organizationName}</p>
        <p className="font-label-md text-label-md text-on-surface-variant">
          Kvalitetssikringsrapport &middot; version {checklist.version}
        </p>
        <h1 className="font-headline-lg text-headline-lg text-on-surface">{checklist.projectName}</h1>
      </div>

      <ul className="space-y-4">
        {checklist.items.map((item) => (
          <li key={item.id} className="space-y-2 border-b border-outline-variant pb-4">
            <p className="font-body-md text-body-md text-on-surface">{item.description}</p>
            {item.photos.length > 0 ? (
              <div className="flex flex-wrap gap-3">
                {item.photos.map((photo) => (
                  <div key={photo.id} className="space-y-1">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={photo.blobUrl} alt="" className="w-32 h-32 object-cover rounded-lg" />
                    {photo.qaStatus && (
                      <p className="font-label-md text-label-md text-on-surface-variant">{QA_STATUS_LABEL[photo.qaStatus]}</p>
                    )}
                  </div>
                ))}
              </div>
            ) : (
              <p className="font-body-md text-body-md text-on-surface-variant">Ingen billeder</p>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
