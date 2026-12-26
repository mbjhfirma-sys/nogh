"use client";

export function LoginLoader({ orgName, onFinished }: { orgName: string | null; onFinished: () => void }) {
  return (
    <div
      className="flex min-h-screen items-center justify-center"
      style={{
        background: "linear-gradient(160deg, #FFF3DC 0%, #FDE0C8 45%, #FBCDBE 100%)",
        animation: "loginLoaderFadeOut 0.25s ease-in 0.5s forwards",
      }}
      onAnimationEnd={(e) => {
        if (e.animationName === "loginLoaderFadeOut") onFinished();
      }}
    >
      <style>{`
        @keyframes loginLoaderIconIn {
          from { opacity: 0; transform: scale(0.85); }
          to { opacity: 1; transform: scale(1); }
        }
        @keyframes loginLoaderWordmarkReveal {
          from { clip-path: inset(0 100% 0 0); }
          to { clip-path: inset(0 0% 0 0); }
        }
        @keyframes loginLoaderFadeOut {
          from { opacity: 1; }
          to { opacity: 0; }
        }
      `}</style>
      <div className="flex items-center gap-4">
        <svg
          viewBox="0 0 32 32"
          width="64"
          height="64"
          role="img"
          aria-label={orgName ?? "Simpledesk"}
          style={{ animation: "loginLoaderIconIn 0.3s cubic-bezier(0.16,1,0.3,1) both" }}
        >
          <path
            d="M23 6 L11 6 Q7 6 7 10 Q7 14 11 14 L21 14 Q25 14 25 18 Q25 22 21 22 L9 22"
            fill="none"
            stroke="#221813"
            strokeWidth={5}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <circle cx="11" cy="14" r="2" fill="#b23a0e" />
          <circle cx="21" cy="22" r="2" fill="#b23a0e" />
        </svg>
        <span
          role="img"
          aria-label={orgName ?? "Simpledesk"}
          className="font-semibold text-[28px] tracking-tight text-[#3B3E44]"
          style={{ animation: "loginLoaderWordmarkReveal 0.3s cubic-bezier(0.65,0,0.35,1) 0.15s both" }}
        >
          {orgName ?? "Simpledesk"}
        </span>
      </div>
    </div>
  );
}
