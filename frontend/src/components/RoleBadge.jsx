import React from "react";

const BADGE_STYLES = {
  host: {
    label: "Host",
    className: "bg-emerald-500/20 text-emerald-300 border-emerald-500/40",
  },
  cohost: {
    label: "Co-host",
    className: "bg-sky-500/20 text-sky-300 border-sky-500/40",
  },
  guest: {
    label: "Guest",
    className: "bg-slate-700/80 text-slate-200 border-slate-600",
  },
};

export const getRoleChangeNotice = (nextRole, prevRole) => {
  if (nextRole === "host") return "You are now the host.";
  if (nextRole === "cohost") return "You are now a co-host.";
  if (prevRole === "cohost") return "You are no longer a co-host.";
  if (prevRole === "host") return "You are no longer the host.";
  return null;
};

export default function RoleBadge({ role, isGuest = false }) {
  const badges = [];
  if (role && BADGE_STYLES[role]) {
    badges.push(BADGE_STYLES[role]);
  }
  if (isGuest && role !== "guest") {
    badges.push(BADGE_STYLES.guest);
  }
  if (badges.length === 0) return null;

  return (
    <span className="inline-flex items-center gap-1">
      {badges.map((badge) => (
        <span
          key={badge.label}
          className={`inline-flex items-center px-1.5 py-0.5 rounded-full border text-[10px] font-semibold tracking-wide uppercase leading-none ${badge.className}`}
        >
          {badge.label}
        </span>
      ))}
    </span>
  );
}
