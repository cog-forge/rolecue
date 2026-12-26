import type { ReactNode } from "react";
import Image from "next/image";

/** One picture of the app on the turning drum, with what is said in front of it. */
export function DiveCard({
  src,
  alt,
  children,
}: {
  src: string;
  alt: string;
  children: ReactNode;
}) {
  return (
    <div className="absolute aspect-3/2 w-(--card) opacity-0 [margin:calc(var(--card)/-3)_0_0_calc(var(--card)/-2.6)] rounded-[26px] bg-white shadow-[0_40px_90px_rgb(3_14_38/45%)] will-change-[transform,opacity] max-[860px]:[margin-left:calc(var(--card)/-2)]">
      <Image
        src={src}
        alt={alt}
        fill
        quality={90}
        sizes="(max-width: 860px) 80vw, 820px"
        className="rounded-[26px] object-cover object-top"
        draggable={false}
      />
      {children}
    </div>
  );
}
