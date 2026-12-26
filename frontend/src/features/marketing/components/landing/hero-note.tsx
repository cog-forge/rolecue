/** One promise beside the headline: a title and a line. */
export function HeroNote({ title, text }: { title: string; text: string }) {
  return (
    <>
      <p className="m-0 font-bold text-(--rolecue-ink)">{title}</p>
      <p className="m-0 mt-1 text-base leading-normal text-(--landing-on-sea)">
        {text}
      </p>
    </>
  );
}
