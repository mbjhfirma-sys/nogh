export function FaqList({ items }: { items: { question: string; answer: string }[] }) {
  return (
    <div className="border-b border-mk-line">
      {items.map((item, index) => (
        <details key={item.question} open={index === 0} className="group border-t border-mk-line">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-6 py-6 text-[19px] font-semibold transition-colors hover:text-mk-rust focus-visible:outline focus-visible:outline-2 focus-visible:outline-mk-rust [&::-webkit-details-marker]:hidden">
            {item.question}
            <svg viewBox="0 0 20 20" className="h-5 w-5 shrink-0 text-mk-rust transition-transform duration-200 group-open:rotate-45" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <path d="M10 2v16M2 10h16" />
            </svg>
          </summary>
          <p className="max-w-[62ch] pb-7 text-mk-copy text-mk-body">{item.answer}</p>
        </details>
      ))}
    </div>
  );
}
