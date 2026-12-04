export default function CarbEventMarker({ x, y, trueX, displaced, isRescue, onSelect }) {
  return (
    <>
      {displaced && (
        <div
          className="pointer-events-none absolute z-[21]"
          style={{ left: Math.min(x, trueX), top: y, width: Math.abs(x - trueX), borderTop: "1px dotted #3f3830", opacity: 0.3 }}
        />
      )}
      <button
        type="button"
        aria-label={isRescue ? "Open rescue carb log" : "Open meal log"}
        className="group absolute z-[22] h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full"
        style={{ left: x, top: y }}
        onClick={(event) => { event.stopPropagation(); onSelect(); }}
      >
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 rounded-full border-2 border-paper transition group-hover:scale-110"
          style={{ backgroundColor: isRescue ? "#8a6db8" : "#3f3830" }}
        />
      </button>
    </>
  );
}