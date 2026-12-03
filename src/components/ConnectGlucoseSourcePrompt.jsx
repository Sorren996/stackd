import { Link } from "react-router-dom";
import { motion } from "framer-motion";
import { Radio, ChevronRight, AlertCircle, Pause } from "lucide-react";

// Warm, non-blocking invitation to connect a glucose source. Shows on the
// Dashboard when no Dexcom connection is active — whether the user has never
// connected, or a previous connection needs a little attention. Stale readings
// never disconnect the account; this only appears when there's genuinely no
// active connection.
export default function ConnectGlucoseSourcePrompt({ connection }) {
  const needsAttention =
    connection?.status === "error" || connection?.status === "disconnected";
  // Paused is a choice, not a fault: never invite someone to "connect" a source
  // they already have and deliberately switched off.
  const paused = connection?.status === "paused";

  const title = paused
    ? "Your glucose source is paused"
    : needsAttention
      ? "Your glucose source needs a little attention"
      : "Bring your glucose story to life";
  const body = paused
    ? "Everything is saved. Resume syncing whenever you're ready and your readings will flow in again."
    : needsAttention
      ? "Let's reconnect your Dexcom account so your readings can flow in gently again."
      : "Connect your Dexcom account and your readings will flow in gently and automatically, no manual logging needed.";
  const cta = paused
    ? "Resume syncing"
    : needsAttention
      ? "Reconnect your glucose source"
      : "Connect your glucose source";

  const accent = needsAttention || paused
    ? {
        border: "#eadccf",
        bg: "#fdf9f2",
        glow: "0 2px 12px rgba(63, 56, 48, 0.06)",
        text: "#af751b",
        ctaBorder: "#eadccf",
      }
    : {
        border: "#eadccf",
        bg: "#fdf9f2",
        glow: "0 2px 12px rgba(63, 56, 48, 0.06)",
        text: "#5b6550",
        ctaBorder: "#eadccf",
      };

  return (
    <motion.div
      initial={{ opacity: 0, y: -6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.4, ease: "easeOut" }}
      className="overflow-hidden rounded-2xl border px-4 py-3.5"
      style={{
        borderColor: accent.border,
        background: accent.bg,
        boxShadow: accent.glow,
      }}
    >
      <div className="flex items-start gap-3">
        <div className="mt-0.5 shrink-0">
          {paused ? (
            <Pause className="h-4 w-4" style={{ color: accent.text }} />
          ) : needsAttention ? (
            <AlertCircle className="h-4 w-4" style={{ color: accent.text }} />
          ) : (
            <Radio className="h-4 w-4" style={{ color: accent.text }} />
          )}
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-xs font-semibold" style={{ color: accent.text }}>
            {title}
          </p>
          <p className="mt-0.5 text-[11px] leading-relaxed text-white/55">{body}</p>
        </div>
      </div>
      <Link
        to="/settings/dexcom"
        className="mt-3 flex w-full items-center justify-center gap-1.5 rounded-xl border py-2.5 text-xs font-semibold transition hover:bg-white/5"
        style={{
          borderColor: accent.ctaBorder,
          color: accent.text,
        }}
      >
        {cta}
        <ChevronRight className="h-3.5 w-3.5" />
      </Link>
    </motion.div>
  );
}