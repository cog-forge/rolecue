import { useId, type ReactNode, type SVGProps } from "react";
import { cn } from "@/lib/utils";

/** Cue, the whale of RoleCue. What comes out of the spout is the voice, so the spout carries the mood. */
export const cueMoods = [
  "hello",
  "happy",
  "cheer",
  "proud",
  "think",
  "wow",
  "sad",
  "sleep",
  "listen",
  "note",
] as const;
export type CueMood = (typeof cueMoods)[number];

const INK = "#182846";
const SKIN = "#a8d2fb";
const DEEP = "#5d9fe6";
const BLUE = "#3671c5";
const PALE = "#eef7ff";
const RIBS = "#c3def8";
const BLUSH = "#f6a6bd";
const SUN = "#fbd060";
const WHITE = "#fff";

const BODY =
  "M38 166C38 112 78 92 132 92s94 20 94 74c0 50-38 72-94 72s-94-22-94-72Z";
const outline = {
  stroke: INK,
  strokeWidth: 9,
  strokeLinejoin: "round",
} as const;
const line = {
  fill: "none",
  strokeLinecap: "round",
  strokeLinejoin: "round",
} as const;

function Star({
  x,
  y,
  r,
  fill = SUN,
}: Record<"x" | "y" | "r", number> & { fill?: string }) {
  const k = r * 0.18;
  return (
    <path
      fill={fill}
      d={`M${x} ${y - r}Q${x + k} ${y - k} ${x + r} ${y}Q${x + k} ${y + k} ${x} ${y + r}Q${x - k} ${y + k} ${x - r} ${y}Q${x - k} ${y - k} ${x} ${y - r}Z`}
    />
  );
}

function Confetti({
  x,
  y,
  turn,
  fill,
}: Record<"x" | "y" | "turn", number> & { fill: string }) {
  return (
    <rect
      x={x - 4}
      y={y - 9}
      width={8}
      height={18}
      rx={4}
      fill={fill}
      transform={`rotate(${turn} ${x} ${y})`}
    />
  );
}

/** The speech bubble of the logo, standing on the blowhole. */
function Bubble({ children }: { children: ReactNode }) {
  return (
    <g transform="translate(-14 0)">
      <path d="M121 72 134 94 145 70Z" fill={BLUE} {...outline} />
      <rect
        x={84}
        y={14}
        width={98}
        height={60}
        rx={28}
        fill={BLUE}
        {...outline}
      />
      <path d="M125 68 134 88 143 68Z" fill={BLUE} />
      {children}
    </g>
  );
}

function Dots() {
  return (
    <g className="cue-dots" fill={WHITE}>
      <circle cx={110} cy={44} r={7} />
      <circle cx={133} cy={44} r={7} />
      <circle cx={156} cy={44} r={7} />
    </g>
  );
}

function Fountain({ rise = 0 }: { rise?: number }) {
  const y = (value: number) => value - rise;
  const jet = `M130 ${y(58)}Q124 ${y(26)} 96 ${y(34)}M134 ${y(58)}Q140 ${y(26)} 168 ${y(34)}`;
  return (
    <g {...line}>
      <path d={`M132 94V${y(52)}`} stroke={INK} strokeWidth={25} />
      <path d={jet} stroke={INK} strokeWidth={25} />
      <path d={`M132 98V${y(52)}`} stroke={DEEP} strokeWidth={9} />
      <path d={jet} stroke={DEEP} strokeWidth={9} />
    </g>
  );
}

const spouts: Record<CueMood, ReactNode> = {
  hello: (
    <Bubble>
      <Dots />
    </Bubble>
  ),
  happy: <Fountain />,
  cheer: (
    <>
      <Fountain rise={6} />
      <Star x={52} y={60} r={15} />
      <Star x={222} y={40} r={11} />
      <Star x={212} y={92} r={8} fill={BLUSH} />
      <Confetti x={70} y={24} turn={-28} fill={BLUSH} />
      <Confetti x={190} y={14} turn={24} fill={SUN} />
      <Confetti x={38} y={100} turn={20} fill={DEEP} />
    </>
  ),
  proud: (
    <Bubble>
      <Star x={133} y={44} r={21} />
    </Bubble>
  ),
  think: (
    <Bubble>
      <Dots />
    </Bubble>
  ),
  wow: (
    <Bubble>
      <rect x={128.5} y={25} width={9} height={23} rx={4.5} fill={WHITE} />
      <circle cx={133} cy={58} r={5.2} fill={WHITE} />
    </Bubble>
  ),
  sad: (
    <path
      d="M132 58Q146 78 132 84 118 78 132 58Z"
      fill={DEEP}
      stroke={INK}
      strokeWidth={7}
      strokeLinejoin="round"
    />
  ),
  sleep: (
    <g className="cue-dots" stroke={BLUE} {...line}>
      <path d="M134 72h16l-16 17h16" strokeWidth={7} />
      <path d="M162 44h13l-13 14h13" strokeWidth={6} />
      <path d="M186 22h10l-10 11h10" strokeWidth={5} />
    </g>
  ),
  listen: null,
  note: (
    <Bubble>
      <path d="M106 36h54M106 52h34" stroke={WHITE} strokeWidth={8} {...line} />
    </Bubble>
  ),
};

type Eyes = "open" | "big" | "joy" | "shut";
type Mouth = "smile" | "open" | "oh" | "hmm" | "sad";
const faces: Record<
  CueMood,
  { eyes: Eyes; mouth: Mouth; look?: [number, number] }
> = {
  hello: { eyes: "open", mouth: "smile" },
  happy: { eyes: "joy", mouth: "open" },
  cheer: { eyes: "joy", mouth: "open" },
  proud: { eyes: "shut", mouth: "smile" },
  think: { eyes: "open", mouth: "hmm", look: [4, -7] },
  wow: { eyes: "big", mouth: "oh" },
  sad: { eyes: "open", mouth: "sad" },
  sleep: { eyes: "shut", mouth: "smile" },
  listen: { eyes: "open", mouth: "smile" },
  note: { eyes: "open", mouth: "smile", look: [2, 4] },
};

function Eye({
  x,
  eyes,
  look = [3, -5],
}: {
  x: number;
  eyes: Eyes;
  look?: [number, number];
}) {
  const y = 156;
  if (eyes === "joy" || eyes === "shut")
    return (
      <path
        d={
          eyes === "joy"
            ? `M${x - 12} ${y + 5}Q${x} ${y - 12} ${x + 12} ${y + 5}`
            : `M${x - 12} ${y - 2}Q${x} ${y + 9} ${x + 12} ${y - 2}`
        }
        stroke={INK}
        strokeWidth={7}
        {...line}
      />
    );
  const big = eyes === "big";
  return (
    <g className="cue-eye">
      <ellipse
        cx={x}
        cy={y}
        rx={big ? 11.5 : 9}
        ry={big ? 14.5 : 12}
        fill={INK}
      />
      <circle
        cx={x + (big ? 4 : look[0])}
        cy={y + (big ? -6 : look[1])}
        r={big ? 4.6 : 3.6}
        fill={WHITE}
      />
    </g>
  );
}

const mouths: Record<Mouth, ReactNode> = {
  smile: (
    <path
      d="M120 182Q132 194 144 182"
      stroke={INK}
      strokeWidth={6.5}
      {...line}
    />
  ),
  hmm: (
    <path
      d="M120 188Q128 180 134 186T145 183"
      stroke={INK}
      strokeWidth={6.5}
      {...line}
    />
  ),
  sad: (
    <path
      d="M120 193Q132 181 144 193"
      stroke={INK}
      strokeWidth={6.5}
      {...line}
    />
  ),
  oh: <ellipse cx={132} cy={188} rx={7.5} ry={10} fill={INK} />,
  open: (
    <>
      <path
        d="M117 179H147Q145 200 132 200T117 179Z"
        fill={INK}
        stroke={INK}
        strokeWidth={5}
        strokeLinejoin="round"
      />
      <path d="M124 196Q132 188 140 196 132 201 124 196Z" fill={BLUSH} />
    </>
  ),
};

function Fin({
  side,
  up,
  wave,
}: {
  side: -1 | 1;
  up?: boolean;
  wave?: boolean;
}) {
  const x = side < 0 ? 40 : 224;
  return (
    <g
      className={wave ? "cue-wave" : undefined}
      style={{ transformOrigin: `${x}px 176px` }}
    >
      <ellipse
        cx={x + side * 14}
        cy={178}
        rx={25}
        ry={15}
        fill={DEEP}
        transform={`rotate(${side * (up ? -62 : 26)} ${x} 176)`}
        {...outline}
      />
    </g>
  );
}

export function Cue({
  mood = "hello",
  eyesShut = false,
  className,
  ...props
}: {
  mood?: CueMood;
  /** For the moment a password is typed: Cue does not look. */
  eyesShut?: boolean;
} & SVGProps<SVGSVGElement>) {
  const belly = useId();
  const face = eyesShut
    ? { ...faces[mood], eyes: "shut" as const }
    : faces[mood];
  const cheer = mood === "cheer";
  return (
    <svg
      viewBox="0 0 264 256"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      data-cue={mood}
      className={cn("overflow-visible", className)}
      {...props}
    >
      <clipPath id={belly}>
        <path d={BODY} />
      </clipPath>
      <g className="cue-body">
        {!cheer && mood !== "sleep" && (
          <g className="cue-tail">
            <path
              d="M198 134Q218 122 218 98 194 94 190 72 216 66 226 84 234 64 260 68 258 92 238 98 240 128 218 148Z"
              fill={DEEP}
              {...outline}
            />
          </g>
        )}
        {spouts[mood]}
        <Fin side={-1} up={cheer} />
        <Fin side={1} up={cheer || mood === "hello"} wave={mood === "hello"} />
        <path d={BODY} fill={SKIN} />
        <g clipPath={`url(#${belly})`}>
          <ellipse cx={132} cy={250} rx={92} ry={48} fill={PALE} />
          <path
            d="M96 214v26M120 208v32M144 208v32M168 214v26"
            stroke={RIBS}
            strokeWidth={5}
            {...line}
          />
        </g>
        <path d={BODY} fill="none" {...outline} />
        {mood === "listen" && (
          <>
            <path
              d="M46 150Q46 76 132 76T218 150"
              stroke={INK}
              strokeWidth={22}
              {...line}
            />
            <path
              d="M46 150Q46 76 132 76T218 150"
              stroke={BLUE}
              strokeWidth={8}
              {...line}
            />
            <rect
              x={22}
              y={138}
              width={34}
              height={56}
              rx={17}
              fill={BLUE}
              {...outline}
            />
            <rect
              x={208}
              y={138}
              width={34}
              height={56}
              rx={17}
              fill={BLUE}
              {...outline}
            />
            <path
              d="M40 194Q44 214 88 208"
              stroke={INK}
              strokeWidth={8}
              {...line}
            />
            <circle cx={92} cy={208} r={8} fill={INK} />
          </>
        )}
        <ellipse cx={74} cy={180} rx={13} ry={8} fill={BLUSH} />
        <ellipse cx={190} cy={180} rx={13} ry={8} fill={BLUSH} />
        <Eye x={104} eyes={face.eyes} look={face.look} />
        <Eye x={160} eyes={face.eyes} look={face.look} />
        {mood === "sad" && (
          <>
            <path
              d="M88 136 108 129M176 136 156 129"
              stroke={INK}
              strokeWidth={6}
              {...line}
            />
            <path
              d="M178 164Q188 180 178 184 168 180 178 164Z"
              fill={WHITE}
              stroke={INK}
              strokeWidth={5}
            />
          </>
        )}
        {mouths[face.mouth]}
        {mood === "note" && (
          <>
            <g
              transform="rotate(38 206 190)"
              stroke={INK}
              strokeLinejoin="round"
            >
              <rect
                x={196}
                y={140}
                width={20}
                height={62}
                rx={4}
                fill={SUN}
                strokeWidth={8}
              />
              <path
                d="M197 202 206 220 215 202Z"
                fill={WHITE}
                strokeWidth={7}
              />
            </g>
            <ellipse
              cx={206}
              cy={206}
              rx={17}
              ry={14}
              fill={DEEP}
              stroke={INK}
              strokeWidth={8}
            />
          </>
        )}
      </g>
    </svg>
  );
}
