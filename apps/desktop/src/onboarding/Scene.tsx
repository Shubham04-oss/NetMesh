// The onboarding sky from Onboarding.dc.html: your planet, and the agent as a moon in its avatar colour.
// The camera starts close on the moon and pulls out to the whole orbit by the last step.
import type { CSSProperties } from "react";
import type { Avatar } from "../lib/settings";

/** The moon's colour and the glow around it, per avatar (the design's AV table). */
const MOON: Record<Avatar, [color: string, glow: string]> = {
  silver: ["#bdbdc4", "#ecedf3"],
  ember: ["#e8a27a", "#ffcfae"],
  violet: ["#9d8fe0", "#cbc2ff"],
  ice: ["#8fb3ee", "#c4d9ff"],
  rose: ["#e49ab2", "#ffc6d6"],
};

// Stage coordinates (980×900): the planet, the orbit radius, and the moon 38° above the planet's right.
const PLANET = [400, 560] as const;
const ORBIT = 245;
const TH = (-38 * Math.PI) / 180;
const M = [PLANET[0] + ORBIT * Math.cos(TH), PLANET[1] + ORBIT * Math.sin(TH)] as const;
/** Per step: zoom, the stage point to look at, and where it lands in the 980×900 box. */
const CAM: [number, readonly [number, number], readonly [number, number]][] = [
  [7.5, M, [540, 430]],
  [3.4, M, [560, 450]],
  [0.8, [520, 470], [500, 450]],
];

export function Scene({ step, name, avatar }: { step: number; name: string; avatar: Avatar }) {
  const [s, at, to] = CAM[step] ?? CAM[0];
  const tx = to[0] - s * at[0], ty = to[1] - s * at[1];
  // Labels stay outside the scaled stage so their text keeps its size.
  const label = (x: number, y: number, r: number): CSSProperties => ({ left: tx + s * x, top: ty + s * (y + r) + 12 });
  const [color, glow] = MOON[avatar];
  return (
    <div className="ob-scene" data-step={step} role="img" aria-label={`${name}, your agent, as a moon orbiting your planet`}
      style={{ "--mc": color, "--glow": glow } as CSSProperties}>
      <div className="ob-sky" />
      <div className="ob-os1" /><div className="ob-os2" /><div className="ob-os3" />
      <div className="ob-stage" style={{ transform: `translate(${tx}px, ${ty}px) scale(${s})` }}>
        <svg className="ob-lines" width="980" height="900" aria-hidden="true">
          <circle className="ob-orbit" cx={PLANET[0]} cy={PLANET[1]} r={ORBIT} />
        </svg>
        <div className="ob-planet">
          <div className="ob-ring ob-ring-b" />
          <div className="ob-ball"><div className="ob-bands" /><div className="ob-lit" /></div>
          <div className="ob-ring ob-ring-f" />
        </div>
        <div className="ob-moon" style={{ left: M[0] - 20, top: M[1] - 20 }}>
          <div className="ob-mball"><div className="ob-mtex" /><div className="ob-mlit" /></div>
        </div>
      </div>
      <div className="ob-labels" aria-hidden="true">
        <span className="ob-nm ob-you" style={label(PLANET[0], PLANET[1], 120)}>You</span>
        <span className="ob-nm ob-moon-l" style={label(M[0], M[1], 20)}>{name}</span>
      </div>
    </div>
  );
}
