// Icons exactly as drawn in the workspace design (Pikaicons-style 24px grid, 2px stroke, currentColor).
import type { SVGProps } from "react";

type P = SVGProps<SVGSVGElement> & { size?: number };
const stroke = (size: number, rest: SVGProps<SVGSVGElement>) => ({
  width: size, height: size, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 2,
  strokeLinecap: "round" as const, strokeLinejoin: "round" as const, "aria-hidden": true, ...rest,
});

export function Logo({ size = 22 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 150 150" role="img" aria-label="Oryxa" style={{ flexShrink: 0 }}>
      <mask id="oxA" maskUnits="userSpaceOnUse" x="-20" y="-20" width="200" height="200">
        <rect x="-20" y="-20" width="200" height="200" fill="#fff" />
        <circle cx="103.56" cy="103.81" r="31" fill="#000" />
      </mask>
      <circle cx="66.6" cy="72.8" r="48.25" fill="none" stroke="#ededed" strokeWidth="28.5" mask="url(#oxA)" />
      <rect x="87.31" y="87.56" width="32.5" height="32.5" fill="#d98e62" />
    </svg>
  );
}

export const SidebarIcon = ({ size = 17, ...r }: P) => (
  <svg {...stroke(size, r)}><rect x="3" y="4" width="18" height="16" rx="3" /><path d="M9 4v16" /></svg>
);
export const ChatIcon = ({ size = 16, ...r }: P) => (
  <svg {...stroke(size, r)}>
    <path d="M10 4H14C15.86 4 16.79 4 17.55 4.24C19.07 4.74 20.26 5.93 20.76 7.45C21 8.21 21 9.14 21 11C21 12.86 21 13.79 20.76 14.55C20.26 16.07 19.07 17.26 17.55 17.76C16.79 18 15.86 18 14 18H12.5L8.2 20.6C7.66 20.93 7 20.54 7 19.91V17.9C5.07 17.62 3.68 16.37 3.24 14.55C3 13.79 3 12.86 3 11C3 9.14 3 8.21 3.24 7.45C3.74 5.93 4.93 4.74 6.45 4.24C7.21 4 8.14 4 10 4Z" />
    <path d="M8 9.5H16M8 13H13" />
  </svg>
);
export const SearchIcon = ({ size = 16, ...r }: P) => (
  <svg {...stroke(size, r)}><path d="M21 21L14.95 14.95M14.95 14.95C16.22 13.68 17 11.93 17 10C17 6.13 13.87 3 10 3C6.13 3 3 6.13 3 10C3 13.87 6.13 17 10 17C11.93 17 13.68 16.22 14.95 14.95Z" /></svg>
);
export const ChevronDown = ({ size = 16, ...r }: P) => (
  <svg {...stroke(size, r)}><path d="M8 10.14C9.06 11.6 10.31 12.91 11.7 14.03C11.88 14.17 12.12 14.17 12.3 14.03C13.69 12.91 14.94 11.6 16 10.14" /></svg>
);
export const ChevronRight = ({ size = 13, ...r }: P) => (
  <svg {...stroke(size, { strokeWidth: 2.2, ...r })}><path d="m9 6 6 6-6 6" /></svg>
);
export const CloseIcon = ({ size = 16, ...r }: P) => (
  <svg {...stroke(size, r)}><path d="M6 6l12 12M18 6 6 18" /></svg>
);
export const MoreIcon = ({ size = 18 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <circle cx="5" cy="12" r="1.5" /><circle cx="12" cy="12" r="1.5" /><circle cx="19" cy="12" r="1.5" />
  </svg>
);
export const MenuIcon = ({ size = 20, ...r }: P) => (
  <svg {...stroke(size, r)}><path d="M4 7h16M4 12h16M4 17h10" /></svg>
);
export const PulseIcon = ({ size = 20, ...r }: P) => (
  <svg {...stroke(size, r)}><path d="M3 12h4l3-8 4 16 3-8h4" /></svg>
);
export const CheckIcon = ({ size = 14, ...r }: P) => (
  <svg {...stroke(size, r)}><path d="M5 12.67L9.68 17.35C11.93 13.41 15.05 10.04 18.8 7.48L19 7.34" /></svg>
);
export const MailIcon = ({ size = 17, ...r }: P) => (
  <svg {...stroke(size, r)}><rect x="3" y="5" width="18" height="14" rx="2.5" /><path d="m3.5 7.5 8.5 6 8.5-6" /></svg>
);
export const ArrowRight = ({ size = 15, ...r }: P) => (
  <svg {...stroke(size, r)}><path d="M15.17 6C17.27 7.56 19.16 9.37 20.79 11.41C20.93 11.58 21 11.79 21 12M15.17 18C17.27 16.44 19.16 14.63 20.79 12.59C20.93 12.42 21 12.21 21 12M21 12H3" /></svg>
);
export const ArrowUp = ({ size = 16, ...r }: P) => (
  <svg {...stroke(size, r)}><path d="m5 12 7-7 7 7" /><path d="M12 19V5" /></svg>
);
export const StopIcon = ({ size = 12 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="4" width="16" height="16" rx="3.5" fill="currentColor" /></svg>
);
export const PaperclipIcon = ({ size = 17, ...r }: P) => (
  <svg {...stroke(size, r)}><path d="m16 6-8.4 8.6a2 2 0 0 0 2.8 2.8l8.4-8.6a4 4 0 1 0-5.7-5.7l-8.4 8.6a6 6 0 1 0 8.5 8.5L21 12" /></svg>
);
export const SlidersIcon = ({ size = 14, ...r }: P) => (
  <svg {...stroke(size, r)}><path d="M4 7h10M18 7h2M4 17h4M12 17h8" /><circle cx="16" cy="7" r="2" /><circle cx="10" cy="17" r="2" /></svg>
);
export const SpinnerIcon = ({ size = 15, ...r }: P) => (
  <svg {...stroke(size, { strokeWidth: 2.4, ...r })}><path d="M12 3a9 9 0 1 0 9 9" /></svg>
);
export const TickSmall = ({ size = 9, strokeWidth = 3.4 }: { size?: number; strokeWidth?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12.5 9.5 17 19 7" /></svg>
);
export const CrossSmall = ({ size = 9 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={3.4} strokeLinecap="round" aria-hidden="true"><path d="M7 7l10 10M17 7 7 17" /></svg>
);
// Chat options menu and search (1.9 stroke in the design).
export const PencilIcon = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16z" /><path d="m13.5 6.5 4 4" /></svg>
);
export const ArchiveIcon = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="5" rx="1.5" /><path d="M5 9v9a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V9M10 13h4" /></svg>
);
export const TrashIcon = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3" /></svg>
);
export const SearchThin = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="6.5" /><path d="m20 20-4.2-4.2" /></svg>
);
export const BubbleIcon = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z" /></svg>
);
export const DocIcon = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M6 3h8l5 5v11a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z" /><path d="M14 3v5h5" /></svg>
);
export const ClearIcon = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M8 8l8 8M16 8l-8 8" /></svg>
);

/** Two-path row icons used in the activity panel (Main.dc.html `icon` table). */
const ROW: Record<string, [string, string]> = {
  memory: ["M21 12C20.88 12.25 20.51 12.44 19.77 12.82L13.44 16.01C12.91 16.28 12.65 16.41 12.37 16.47C12.13 16.51 11.87 16.51 11.63 16.47C11.35 16.41 11.09 16.28 10.56 16.01L4.23 12.82C3.49 12.44 3.12 12.25 3 12M21 16.5C20.88 16.75 20.51 16.94 19.77 17.32L13.44 20.51C12.91 20.78 12.65 20.91 12.37 20.97C12.13 21.01 11.87 21.01 11.63 20.97C11.35 20.91 11.09 20.78 10.56 20.51L4.23 17.32C3.49 16.94 3.12 16.75 3 16.5", "M13.43 11.55L19.7 8.58C20.44 8.23 20.8 8.06 20.92 7.82C21.03 7.62 21.03 7.38 20.92 7.18C20.8 6.94 20.44 6.77 19.7 6.42L13.43 3.45C12.91 3.21 12.64 3.08 12.37 3.03C12.12 2.99 11.88 2.99 11.63 3.03C11.36 3.08 11.09 3.21 10.57 3.45L4.3 6.42C3.56 6.77 3.2 6.94 3.08 7.18C2.97 7.38 2.97 7.62 3.08 7.82C3.2 8.06 3.56 8.23 4.3 8.58L10.57 11.55C11.09 11.79 11.36 11.92 11.63 11.97C11.88 12.01 12.12 12.01 12.37 11.97C12.64 11.92 12.91 11.79 13.43 11.55Z"],
  file: ["M20 11C20 9.34 18.66 8 17 8L16.4 8C16.03 8 15.84 8 15.69 7.98C14.83 7.84 14.16 7.17 14.02 6.31C14 6.16 14 5.97 14 5.6V5C14 3.34 12.66 2 11 2", "M20 10V18C20 20.21 18.21 22 16 22H8C5.79 22 4 20.21 4 18V6C4 3.79 5.79 2 8 2H12C16.42 2 20 5.58 20 10Z"],
  mail: ["M3 7a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z", "m3.5 7.5 8.5 6 8.5-6"],
  term: ["M12 21C9.2 21 7.81 21 6.7 20.54C5.23 19.93 4.07 18.77 3.46 17.3C3 16.19 3 14.8 3 12C3 9.2 3 7.81 3.46 6.7C4.07 5.23 5.23 4.07 6.7 3.46C7.81 3 9.2 3 12 3C14.8 3 16.19 3 17.3 3.46C18.77 4.07 19.93 5.23 20.54 6.7C21 7.81 21 9.2 21 12C21 14.8 21 16.19 20.54 17.3C19.93 18.77 18.77 19.93 17.3 20.54C16.19 21 14.8 21 12 21Z", "M8 9.5L10.5 12L8 14.5M13 14.5H16"],
  search: ["M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h4M14 3v5h5", "M16.5 13.5a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM21 21l-2.4-2.4"],
  web: ["M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z", "M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"],
};
export function RowIcon({ name }: { name: keyof typeof ROW }) {
  const [d1, d2] = ROW[name];
  return <svg {...stroke(15, {})}><path d={d1} /><path d={d2} /></svg>;
}

/** Brand marks used in the design (Gmail, Google Drive, Slack). */
export const GmailMark = ({ size = 13 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true"><path fill="#EA4335" d="M24 5.457v13.909c0 .904-.732 1.636-1.636 1.636h-3.819V11.73L12 16.64l-6.545-4.91v9.273H1.636A1.636 1.636 0 0 1 0 19.366V5.457c0-2.023 2.309-3.178 3.927-1.964L5.455 4.64 12 9.548l6.545-4.91 1.528-1.145C21.69 2.28 24 3.434 24 5.457z" /></svg>
);
export const GmailColor = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 8v9.5c0 .8.7 1.5 1.5 1.5H7v-8.5z" fill="#4285F4" /><path d="M17 10.5V19h2.5c.8 0 1.5-.7 1.5-1.5V8z" fill="#34A853" /><path d="M3 8l9 6.75L21 8V6.8c0-1.6-1.8-2.5-3.1-1.6L12 9.6 6.1 5.2C4.8 4.3 3 5.2 3 6.8z" fill="#EA4335" /></svg>
);
export const DriveColor = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><path d="M8.2 3.5h7.6l6.2 10.8h-7.6z" fill="#FBBC04" /><path d="M8.2 3.5 2 14.3l3.8 6.6 6.2-10.8z" fill="#0F9D58" /><path d="M5.8 20.9h12.4l3.8-6.6H9.6z" fill="#4285F4" /></svg>
);
export const SlackColor = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><rect x="2" y="7" width="9" height="3.6" rx="1.8" fill="#36C5F0" /><rect x="13.4" y="2" width="3.6" height="9" rx="1.8" fill="#2EB67D" /><rect x="13" y="13.4" width="9" height="3.6" rx="1.8" fill="#ECB22E" /><rect x="7" y="13" width="3.6" height="9" rx="1.8" fill="#E01E5A" /></svg>
);
/** Step glyphs inside the tool-call orbs (Chat.dc.html). */
export const StepGlyph = ({ icon }: { icon: "memory" | "gmail" | "terminal" }) =>
  icon === "gmail" ? <GmailMark /> : (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <g fill="none" stroke="#d4d4d8" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        {icon === "memory"
          ? <><path d="M12 3a6 6 0 0 0-6 6c0 2.2 1.2 3.4 2.2 4.4.6.6.8 1.2.8 2.1V17h6v-1.5c0-.9.2-1.5.8-2.1C16.8 12.4 18 11.2 18 9a6 6 0 0 0-6-6z" /><path d="M10 21h4" /></>
          : <><path d="m5 8 4 4-4 4" /><path d="M12 17h7" /></>}
      </g>
    </svg>
  );
